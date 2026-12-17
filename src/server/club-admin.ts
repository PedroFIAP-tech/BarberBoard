// Clube e assinantes (/b/clube): planos, assinantes com a situação da mensalidade, novo assinante,
// registrar mensalidade e cancelar. A mensalidade (SubscriptionPayment) é Recorrência nos números e
// fica FORA do caixa do dia. Cortes usados no ciclo são contados (subscriptions.cutsUsedInCycle).
// Cada assinatura tem um barbeiro responsável (obrigatório nas novas): ao registrar a mensalidade, ele
// recebe a comissão de serviços dele sobre ela (commissions.freezeClubCommission), se tiver regra.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { PaymentMethodValue } from "@/domain/payments";
import { calcFee } from "@/domain/pricing";
import { nextCycle, paymentDayLimits, situationLabel, subscriptionSituation, type SubscriptionSituationKind } from "@/domain/subscription";
import { dayBoundsBR, dayKeyFromDbDate, instantFromDayAndTime, monthKeyOf, shiftMonthKey, toDayKeyBR, toDbDate } from "@/lib/dates";
import { freezeClubCommission } from "./commissions";
import { findOrCreateCustomer, type NewCustomer } from "./customers";
import { feeFor } from "./payments";
import { cutsUsedInCycle } from "./subscriptions";

type Db = PrismaClient | Prisma.TransactionClient;

export class ClubError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ClubError";
  }
}

const isUniqueViolation = (error: unknown) => (error as { code?: unknown } | null)?.code === "P2002";

export const ALREADY_SUBSCRIBED = "Este cliente já tem uma assinatura ativa.";

// ─── Planos ──────────────────────────────────────────────────────────────────

export type PlanRow = { id: string; name: string; priceCents: number; cutsPerCycle: number; description: string | null; active: boolean; activeSubscribers: number };
export type PlanData = { name: string; priceCents: number; cutsPerCycle: number; description: string | null };

export async function listPlans(db: Db): Promise<PlanRow[]> {
  const plans = await db.plan.findMany({
    orderBy: [{ active: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    select: { id: true, name: true, priceCents: true, cutsPerCycle: true, description: true, active: true, _count: { select: { subscriptions: { where: { status: "ACTIVE" } } } } },
  });
  return plans.map(({ _count, ...p }) => ({ ...p, activeSubscribers: _count.subscriptions }));
}

/** Mudar o preço do plano vale para as próximas mensalidades; as já pagas não mudam. */
export async function savePlan(db: Db, id: string | null, data: PlanData): Promise<string> {
  if (!Number.isInteger(data.priceCents) || data.priceCents <= 0) throw new ClubError("Informe o preço do plano.");
  if (!Number.isInteger(data.cutsPerCycle) || data.cutsPerCycle < 1 || data.cutsPerCycle > 31) throw new ClubError("Cortes por mês: de 1 a 31.");
  const fields = { ...data, name: data.name.trim() };
  if (id) {
    const { count } = await db.plan.updateMany({ where: { id }, data: fields });
    if (count === 0) throw new ClubError("Plano não encontrado.");
    return id;
  }
  const last = await db.plan.aggregate({ _max: { sortOrder: true } });
  return (await db.plan.create({ data: { ...fields, sortOrder: (last._max.sortOrder ?? -1) + 1 }, select: { id: true } })).id;
}

/** Desativar o plano só tira ele das assinaturas NOVAS; quem já assina continua. */
export async function setPlanActive(db: Db, id: string, active: boolean) {
  await db.plan.update({ where: { id }, data: { active } });
}

// ─── Assinantes ──────────────────────────────────────────────────────────────

export type SubscriberRow = {
  id: string;
  customerId: string;
  customerName: string;
  whatsapp: string | null;
  planName: string;
  priceCents: number;
  cutsIncluded: number;
  cutsUsed: number;
  cycleStartKey: string;
  dueKey: string;
  lastPaidKey: string | null;
  situation: SubscriptionSituationKind;
  daysLeft: number;
  label: string;
  /** Barbeiro responsável (recebe a comissão da mensalidade); null nas assinaturas antigas. */
  responsibleBarberId: string | null;
  responsibleName: string | null;
};

const SITUATION_ORDER: Record<SubscriptionSituationKind, number> = { OVERDUE: 0, DUE_SOON: 1, OK: 2 };

export async function listSubscribers(db: Db, todayKey: string): Promise<SubscriberRow[]> {
  const subs = await db.subscription.findMany({
    where: { status: "ACTIVE" },
    select: {
      id: true,
      customerId: true,
      cycleStart: true,
      dueDate: true,
      customer: { select: { name: true, whatsapp: true } },
      plan: { select: { name: true, priceCents: true, cutsPerCycle: true } },
      payments: { orderBy: { paidAt: "desc" }, take: 1, select: { paidAt: true } },
      responsibleBarber: { select: { id: true, name: true } },
    },
  });
  const rows = await Promise.all(
    subs.map(async (s) => {
      const cycleStartKey = dayKeyFromDbDate(s.cycleStart);
      const dueKey = dayKeyFromDbDate(s.dueDate);
      const situation = subscriptionSituation(dueKey, todayKey);
      return {
        id: s.id,
        customerId: s.customerId,
        customerName: s.customer.name,
        whatsapp: s.customer.whatsapp,
        planName: s.plan.name,
        priceCents: s.plan.priceCents,
        cutsIncluded: s.plan.cutsPerCycle,
        cutsUsed: await cutsUsedInCycle(db, s.id, cycleStartKey, dueKey),
        cycleStartKey,
        dueKey,
        lastPaidKey: s.payments[0] ? toDayKeyBR(s.payments[0].paidAt) : null,
        situation: situation.kind,
        daysLeft: situation.daysLeft,
        label: situationLabel(situation, dueKey),
        responsibleBarberId: s.responsibleBarber?.id ?? null,
        responsibleName: s.responsibleBarber?.name ?? null,
      };
    }),
  );
  return rows.sort((a, b) => SITUATION_ORDER[a.situation] - SITUATION_ORDER[b.situation] || a.dueKey.localeCompare(b.dueKey) || a.customerName.localeCompare(b.customerName));
}

/** Topo da tela: assinantes ativos, mensalidades recebidas no mês e quantos em cada plano. */
export async function clubStats(db: Db, todayKey: string) {
  const month = monthKeyOf(todayKey);
  const start = dayBoundsBR(`${month}-01`).start;
  const nextMonth = dayBoundsBR(`${shiftMonthKey(month, 1)}-01`).start;
  const [active, payments, byPlan] = await Promise.all([
    db.subscription.count({ where: { status: "ACTIVE" } }),
    db.subscriptionPayment.aggregate({ where: { paidAt: { gte: start, lt: nextMonth } }, _sum: { amountCents: true } }),
    db.subscription.groupBy({ by: ["planId"], where: { status: "ACTIVE" }, _count: { _all: true } }),
  ]);
  return { activeCount: active, paymentsMonthCents: payments._sum.amountCents ?? 0, byPlan: byPlan.map((p) => ({ planId: p.planId, count: p._count._all })) };
}

/** `paidDayKey`: dia em que pagou (sem ele, hoje). */
export type PaymentInput = { method: PaymentMethodValue; requestId: string; now: Date; paidDayKey?: string };

/** Dia e instante do pagamento: hoje = agora; dia passado = meio-dia dele. */
function paidWhen({ now, paidDayKey }: PaymentInput, cycleStartKey: string | null): { dayKey: string; at: Date } {
  const today = toDayKeyBR(now);
  if (!paidDayKey || paidDayKey === today) return { dayKey: today, at: now };
  const { min, max } = paymentDayLimits(cycleStartKey, today);
  const at = instantFromDayAndTime(paidDayKey, "12:00");
  if (!at) throw new ClubError("Dia do pagamento inválido.");
  if (paidDayKey > max) throw new ClubError("O dia do pagamento não pode ser no futuro.");
  if (paidDayKey < min) throw new ClubError(cycleStartKey ? "O dia do pagamento é de antes do ciclo atual." : "O dia do pagamento pode ser de até 1 mês atrás.");
  return { dayKey: paidDayKey, at };
}

async function paymentRow(tx: Prisma.TransactionClient, priceCents: number, method: PaymentMethodValue) {
  const feeBps = await feeFor(tx, method, 1);
  return { method, installments: 1, amountCents: priceCents, feeBps, ...calcFee(priceCents, feeBps) };
}

/**
 * Novo assinante: escolhe um cliente (ou cria pelo nome + WhatsApp; WhatsApp que já existe reaproveita
 * o cliente) e já registra a primeira mensalidade (o ciclo começa no dia do pagamento). Um ACTIVE por cliente (índice
 * no banco). Toque duplo: o mesmo requestId devolve a assinatura já criada.
 */
export async function createSubscriber(
  db: PrismaClient,
  input: { customer: { id: string } | NewCustomer; planId: string; responsibleBarberId: string } & PaymentInput,
): Promise<{ subscriptionId: string; repeated: boolean }> {
  const repeated = await db.subscriptionPayment.findUnique({ where: { requestId: input.requestId }, select: { subscriptionId: true } });
  if (repeated) return { subscriptionId: repeated.subscriptionId, repeated: true };
  try {
    return await db.$transaction(async (tx) => {
      const plan = await tx.plan.findUnique({ where: { id: input.planId }, select: { active: true, priceCents: true } });
      if (!plan?.active) throw new ClubError("Escolha um plano ativo.");
      const responsible = await tx.barber.findUnique({ where: { id: input.responsibleBarberId }, select: { active: true } });
      if (!responsible?.active) throw new ClubError("Escolha o barbeiro responsável pelo assinante.");
      const customerId = "id" in input.customer ? input.customer.id : await findOrCreateCustomer(tx, input.customer);
      if (!(await tx.customer.findUnique({ where: { id: customerId }, select: { id: true } }))) throw new ClubError("Cliente não encontrado.");
      if (await tx.subscription.findFirst({ where: { customerId, status: "ACTIVE" }, select: { id: true } })) throw new ClubError(ALREADY_SUBSCRIBED);
      const paid = paidWhen(input, null);
      const cycle = nextCycle({ currentDueDayKey: null, paidDayKey: paid.dayKey });
      const sub = await tx.subscription.create({
        data: { customerId, planId: input.planId, responsibleBarberId: input.responsibleBarberId, cycleStart: toDbDate(cycle.cycleStart), dueDate: toDbDate(cycle.dueDate) },
        select: { id: true },
      });
      const payment = await tx.subscriptionPayment.create({
        select: { id: true },
        data: {
          subscriptionId: sub.id,
          paidAt: paid.at,
          ...(await paymentRow(tx, plan.priceCents, input.method)),
          cycleStart: toDbDate(cycle.cycleStart),
          cycleEnd: toDbDate(cycle.dueDate),
          requestId: input.requestId,
        },
      });
      await freezeClubCommission(tx, payment.id);
      return { subscriptionId: sub.id, repeated: false };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const again = await db.subscriptionPayment.findUnique({ where: { requestId: input.requestId }, select: { subscriptionId: true } });
      if (again) return { subscriptionId: again.subscriptionId, repeated: true };
      throw new ClubError(ALREADY_SUBSCRIBED);
    }
    throw error;
  }
}

/**
 * Registrar mensalidade: valor do plano, taxa da forma congelada, ciclo novo (domain nextCycle: paga
 * em dia continua do vencimento; atrasada começa no dia do pagamento). A assinatura fica travada (FOR UPDATE) e o
 * requestId impede dois registros num toque duplo.
 */
export async function registerPayment(db: PrismaClient, subscriptionId: string, input: PaymentInput): Promise<{ dueKey: string; repeated: boolean }> {
  try {
    return await db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM subscriptions WHERE id = ${subscriptionId} FOR UPDATE`;
      const repeated = await tx.subscriptionPayment.findUnique({ where: { requestId: input.requestId }, select: { subscription: { select: { dueDate: true } } } });
      if (repeated) return { dueKey: dayKeyFromDbDate(repeated.subscription.dueDate), repeated: true };
      const sub = await tx.subscription.findUnique({ where: { id: subscriptionId }, select: { status: true, cycleStart: true, dueDate: true, plan: { select: { priceCents: true } } } });
      if (!sub) throw new ClubError("Assinatura não encontrada.");
      if (sub.status !== "ACTIVE") throw new ClubError("Assinatura cancelada: faça uma nova.");
      const paid = paidWhen(input, dayKeyFromDbDate(sub.cycleStart));
      const cycle = nextCycle({ currentDueDayKey: dayKeyFromDbDate(sub.dueDate), paidDayKey: paid.dayKey });
      const payment = await tx.subscriptionPayment.create({
        select: { id: true },
        data: {
          subscriptionId,
          paidAt: paid.at,
          ...(await paymentRow(tx, sub.plan.priceCents, input.method)),
          cycleStart: toDbDate(cycle.cycleStart),
          cycleEnd: toDbDate(cycle.dueDate),
          requestId: input.requestId,
        },
      });
      await tx.subscription.update({ where: { id: subscriptionId }, data: { cycleStart: toDbDate(cycle.cycleStart), dueDate: toDbDate(cycle.dueDate) } });
      await freezeClubCommission(tx, payment.id);
      return { dueKey: cycle.dueDate, repeated: false };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const again = await db.subscriptionPayment.findUnique({ where: { requestId: input.requestId }, select: { cycleEnd: true } });
      if (again) return { dueKey: dayKeyFromDbDate(again.cycleEnd), repeated: true };
    }
    throw error;
  }
}

/** Troca o barbeiro responsável (vale para as próximas mensalidades; as já registradas não mudam). */
export async function setResponsibleBarber(db: Db, subscriptionId: string, barberId: string): Promise<void> {
  const barber = await db.barber.findUnique({ where: { id: barberId }, select: { active: true } });
  if (!barber?.active) throw new ClubError("Escolha um barbeiro ativo.");
  const { count } = await db.subscription.updateMany({ where: { id: subscriptionId, status: "ACTIVE" }, data: { responsibleBarberId: barberId } });
  if (count === 0) throw new ClubError("Assinatura não encontrada ou cancelada.");
}

/** Cancelar: a assinatura sai do clube (as mensalidades pagas continuam nos números). */
export async function cancelSubscription(db: Db, subscriptionId: string, now: Date): Promise<void> {
  const { count } = await db.subscription.updateMany({ where: { id: subscriptionId, status: "ACTIVE" }, data: { status: "CANCELLED", cancelledAt: now } });
  if (count === 0) throw new ClubError("Assinatura não encontrada ou já cancelada.");
}

/** Clientes que podem virar assinantes (sem assinatura ativa), pela busca. */
export async function customersWithoutSubscription(db: Db, query: string, limit = 20) {
  const q = query.trim();
  const digits = q.replace(/\D/g, "");
  return db.customer.findMany({
    where: {
      subscriptions: { none: { status: "ACTIVE" } },
      ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, ...(digits.length >= 4 ? [{ whatsapp: { contains: digits } }] : [])] } : {}),
    },
    orderBy: { name: "asc" },
    take: limit,
    select: { id: true, name: true, whatsapp: true },
  });
}
