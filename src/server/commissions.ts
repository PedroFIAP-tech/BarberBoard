// Comissão (servidor): regras com vigência, comissão congelada na comanda finalizada e na mensalidade do
// clube, telas "Minha comissão" e "Comissões", e o "Registrar pagamento" (despesa Comissão). As contas
// ficam no domain (commission.ts).
//
// - freezeComandaCommission / freezeClubCommission rodam DENTRO da transação que finaliza a comanda ou
//   registra a mensalidade: a comissão nasce junto, PENDENTE, ou não nasce.
// - Quem nunca recebe: barbeiro sem regra (Paulo), conta OWNER ou ADMIN (domain effectiveRule).
// - Pagamento: trava as pendentes do barbeiro no mês (FOR UPDATE), cria a despesa da categoria Comissão e
//   o CommissionPayout ligado a ela, e marca todas PAGAS. A despesa fica fora do lucro (a comissão já
//   entra pelo mês dela em numbers.loadPeriodDataset), então nada conta duas vezes.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import {
  clubCommission,
  comandaCommission,
  effectiveRule,
  paceRange,
  roleNeverEarnsCommission,
  summarizeCommissions,
  type CommissionAmounts,
  type CommissionLine,
  type CommissionRuleValue,
  type CommissionSummary,
} from "@/domain/commission";
import { changePercent } from "@/domain/indicators";
import type { PaymentMethodValue } from "@/domain/payments";
import { lastDayOfMonth } from "@/domain/periods";
import { dayKeyFromDbDate, formatMonthLongBR, isValidMonthKey, monthKeyOf, shiftMonthKey, toDayKeyBR, toDbDate } from "@/lib/dates";
import { itemsLabel } from "./closing";

type Db = PrismaClient | Prisma.TransactionClient;
type Tx = Prisma.TransactionClient;

export class CommissionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CommissionError";
  }
}

const isUniqueViolation = (error: unknown) => (error as { code?: unknown } | null)?.code === "P2002";

export type RuleRow = CommissionRuleValue & { id: string };

const toRule = (r: { id: string; validFrom: Date; serviceBps: number; productBps: number; deductProductCost: boolean }): RuleRow => ({
  id: r.id,
  validFromMonth: dayKeyFromDbDate(r.validFrom).slice(0, 7),
  serviceBps: r.serviceBps,
  productBps: r.productBps,
  deductProductCost: r.deductProductCost,
});

/** Regras e papel da conta ligada ao barbeiro (null = ninguém entrou com ela ainda). */
async function barberCommissionSetup(db: Db, barberId: string) {
  const barber = await db.barber.findUnique({
    where: { id: barberId },
    select: { id: true, name: true, active: true, profile: { select: { role: true } }, commissionRules: { orderBy: { validFrom: "asc" } } },
  });
  if (!barber) return null;
  return { id: barber.id, name: barber.name, active: barber.active, role: barber.profile?.role ?? null, rules: barber.commissionRules.map(toRule) };
}

/** A regra que vale para o barbeiro no dia (já sem dono/admin), ou null. */
export async function ruleOnDay(db: Db, barberId: string, dayKey: string): Promise<RuleRow | null> {
  const setup = await barberCommissionSetup(db, barberId);
  if (!setup) return null;
  return effectiveRule({ role: setup.role, rules: setup.rules, monthKey: monthKeyOf(dayKey) });
}

const frozenFields = (a: CommissionAmounts) => ({
  serviceBps: a.serviceBps,
  productBps: a.productBps,
  serviceGrossCents: a.serviceGrossCents,
  serviceNetCents: a.serviceNetCents,
  productGrossCents: a.productGrossCents,
  productNetCents: a.productNetCents,
  serviceCommissionCents: a.serviceCommissionCents,
  productCommissionCents: a.productCommissionCents,
  amountCents: a.amountCents,
});

/**
 * Congela a comissão da comanda que acabou de ser FECHADA (chamar na mesma transação). Sem regra, clube
 * ou total 0: não cria nada. Devolve o valor (0 sem comissão).
 */
export async function freezeComandaCommission(tx: Tx, appointmentId: string): Promise<number> {
  const comanda = await tx.appointment.findUniqueOrThrow({
    where: { id: appointmentId },
    select: {
      barberId: true,
      performedAt: true,
      status: true,
      subscriptionVisit: true,
      payments: { select: { feeCents: true } },
      items: { select: { productId: true, quantity: true, totalCents: true, unitCostCents: true } },
    },
  });
  if (comanda.status !== "CLOSED" || comanda.subscriptionVisit) return 0;
  const dayKey = toDayKeyBR(comanda.performedAt);
  const rule = await ruleOnDay(tx, comanda.barberId, dayKey);
  const lines: CommissionLine[] = comanda.items.map((i) => ({
    group: i.productId ? "PRODUCT" : "SERVICE",
    totalCents: i.totalCents,
    quantity: i.quantity,
    unitCostCents: i.productId ? i.unitCostCents : null,
  }));
  const amounts = comandaCommission({ lines, feeCents: comanda.payments.reduce((sum, p) => sum + p.feeCents, 0), rule });
  await tx.commission.deleteMany({ where: { appointmentId, status: "PENDING" } });
  if (!amounts) return 0;
  await tx.commission.create({
    data: { barberId: comanda.barberId, kind: "COMANDA", appointmentId, date: toDbDate(dayKey), ...frozenFields(amounts) },
  });
  return amounts.amountCents;
}

/** Antes de desfazer a finalização: recusa se a comissão já foi paga; senão apaga a pendente. */
export async function releaseComandaCommission(tx: Tx, appointmentId: string): Promise<void> {
  const current = await tx.commission.findUnique({ where: { appointmentId }, select: { status: true } });
  if (current?.status === "PAID") throw new CommissionError("A comissão desta comanda já foi paga: não dá para desfazer a finalização.");
  if (current) await tx.commission.delete({ where: { appointmentId } });
}

/** Congela a comissão do responsável pela assinatura sobre a mensalidade registrada (mesma transação). */
export async function freezeClubCommission(tx: Tx, subscriptionPaymentId: string): Promise<number> {
  const payment = await tx.subscriptionPayment.findUniqueOrThrow({
    where: { id: subscriptionPaymentId },
    select: { paidAt: true, amountCents: true, feeCents: true, subscription: { select: { responsibleBarberId: true } } },
  });
  const barberId = payment.subscription.responsibleBarberId;
  if (!barberId) return 0;
  const dayKey = toDayKeyBR(payment.paidAt);
  const amounts = clubCommission({ amountCents: payment.amountCents, feeCents: payment.feeCents, rule: await ruleOnDay(tx, barberId, dayKey) });
  if (!amounts) return 0;
  await tx.commission.create({ data: { barberId, kind: "CLUB", subscriptionPaymentId, date: toDbDate(dayKey), ...frozenFields(amounts) } });
  return amounts.amountCents;
}

// ─── Regras ─────────────────────────────────────────────────────────────────

export type BarberRules = { id: string; name: string; role: string | null; neverEarns: boolean; rules: RuleRow[] };

/** Barbeiros ativos com as regras (para a tela Comissões). */
export async function listBarberRules(db: Db): Promise<BarberRules[]> {
  const barbers = await db.barber.findMany({
    where: { active: true },
    orderBy: [{ createdAt: "asc" }, { name: "asc" }],
    select: { id: true, name: true, profile: { select: { role: true } }, commissionRules: { orderBy: { validFrom: "asc" } } },
  });
  return barbers.map((b) => ({
    id: b.id,
    name: b.name,
    role: b.profile?.role ?? null,
    neverEarns: roleNeverEarnsCommission(b.profile?.role ?? null),
    rules: b.commissionRules.map(toRule),
  }));
}

export type SaveRuleInput = { barberId: string; monthKey: string; serviceBps: number; productBps: number; deductProductCost: boolean };

/**
 * Grava a regra que vale a partir do mês (uma por barbeiro e mês: gravar de novo no mesmo mês troca a %).
 * O que já foi congelado não muda. Dono e administrador nunca têm comissão.
 */
export async function saveCommissionRule(db: Db, input: SaveRuleInput) {
  if (!isValidMonthKey(input.monthKey)) throw new CommissionError("Mês inválido.");
  for (const bps of [input.serviceBps, input.productBps]) {
    if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new CommissionError("Use uma % de 0 a 100.");
  }
  const setup = await barberCommissionSetup(db, input.barberId);
  if (!setup?.active) throw new CommissionError("Barbeiro não encontrado.");
  if (roleNeverEarnsCommission(setup.role)) throw new CommissionError(`${setup.name} é dono da barbearia: dono não tem comissão.`);
  const validFrom = toDbDate(`${input.monthKey}-01`);
  const data = { serviceBps: input.serviceBps, productBps: input.productBps, deductProductCost: input.deductProductCost };
  return db.commissionRule.upsert({
    where: { barberId_validFrom: { barberId: input.barberId, validFrom } },
    create: { barberId: input.barberId, validFrom, ...data },
    update: data,
  });
}

/** Apaga uma regra (as comissões já congeladas continuam como estão). */
export async function deleteCommissionRule(db: Db, id: string) {
  const { count } = await db.commissionRule.deleteMany({ where: { id } });
  if (count === 0) throw new CommissionError("Regra não encontrada.");
}

/** O barbeiro tem regra de comissão (algum mês)? Para mostrar "Minha comissão". */
export async function hasCommission(db: Db, barberId: string | null, role: string | null): Promise<boolean> {
  if (!barberId || roleNeverEarnsCommission(role as never)) return false;
  return (await db.commissionRule.count({ where: { barberId } })) > 0;
}

// ─── Telas ──────────────────────────────────────────────────────────────────

export type CommissionDetail = {
  id: string;
  kind: "COMANDA" | "CLUB";
  dayKey: string;
  /** Hora (comanda) ou null (mensalidade). */
  at: Date | null;
  /** Cliente (comanda) ou assinante (clube). */
  who: string;
  /** "Corte + Pomada" ou "Mensalidade do clube". */
  what: string;
  appointmentId: string | null;
  status: "PENDING" | "PAID";
} & CommissionAmounts;

export type CommissionMonthView = {
  barberId: string;
  barberName: string;
  monthKey: string;
  /** A regra que vale no mês (null = sem comissão neste mês). */
  rule: RuleRow | null;
  neverEarns: boolean;
  summary: CommissionSummary;
  details: CommissionDetail[];
  /** Comissão no mesmo trecho do mês passado e a variação (null = sem base). */
  pace: { previousCents: number; changePercent: number | null; previousMonthKey: string; partial: boolean };
  payouts: { id: string; amountCents: number; paidAt: Date }[];
};

const detailSelect = {
  id: true,
  kind: true,
  date: true,
  status: true,
  appointmentId: true,
  serviceBps: true,
  productBps: true,
  serviceGrossCents: true,
  serviceNetCents: true,
  productGrossCents: true,
  productNetCents: true,
  serviceCommissionCents: true,
  productCommissionCents: true,
  amountCents: true,
  appointment: {
    select: {
      performedAt: true,
      customer: { select: { name: true } },
      items: { select: { quantity: true, service: { select: { name: true } }, product: { select: { name: true } } } },
    },
  },
  subscriptionPayment: { select: { paidAt: true, subscription: { select: { customer: { select: { name: true } } } } } },
} as const;

export async function getCommissionMonthView(db: Db, input: { barberId: string; monthKey: string; today: string }): Promise<CommissionMonthView | null> {
  const { barberId, monthKey, today } = input;
  if (!isValidMonthKey(monthKey)) throw new CommissionError("Mês inválido.");
  const setup = await barberCommissionSetup(db, barberId);
  if (!setup) return null;
  const previousMonthKey = shiftMonthKey(monthKey, -1);
  const pace = paceRange({ monthKey, todayKey: today, previousMonthKey, previousLastDay: lastDayOfMonth(previousMonthKey) });
  const monthStart = toDbDate(`${monthKey}-01`);
  const monthEnd = toDbDate(lastDayOfMonth(monthKey));
  const [rows, previous, payouts] = await Promise.all([
    db.commission.findMany({ where: { barberId, date: { gte: monthStart, lte: monthEnd } }, orderBy: [{ date: "asc" }, { createdAt: "asc" }], select: detailSelect }),
    db.commission.aggregate({ where: { barberId, date: { gte: toDbDate(pace.start), lte: toDbDate(pace.end) } }, _sum: { amountCents: true } }),
    db.commissionPayout.findMany({ where: { barberId, month: monthStart }, orderBy: { paidAt: "asc" }, select: { id: true, amountCents: true, paidAt: true } }),
  ]);

  const details: CommissionDetail[] = rows.map((r) => {
    const amounts: CommissionAmounts = {
      serviceBps: r.serviceBps,
      productBps: r.productBps,
      serviceGrossCents: r.serviceGrossCents,
      serviceNetCents: r.serviceNetCents,
      productGrossCents: r.productGrossCents,
      productNetCents: r.productNetCents,
      serviceCommissionCents: r.serviceCommissionCents,
      productCommissionCents: r.productCommissionCents,
      amountCents: r.amountCents,
    };
    const base = { id: r.id, kind: r.kind, dayKey: dayKeyFromDbDate(r.date), appointmentId: r.appointmentId, status: r.status, ...amounts };
    if (r.kind === "CLUB") {
      return { ...base, at: null, who: r.subscriptionPayment?.subscription.customer.name ?? "Assinante", what: "Mensalidade do clube" };
    }
    const items = r.appointment?.items.map((i) => ({ quantity: i.quantity, name: i.service?.name ?? i.product?.name ?? "?" })) ?? [];
    return { ...base, at: r.appointment?.performedAt ?? null, who: r.appointment?.customer?.name ?? "Sem cliente", what: itemsLabel(items) ?? "Comanda" };
  });
  const summary = summarizeCommissions(details.map((d) => ({ ...d })));
  const previousCents = previous._sum.amountCents ?? 0;
  // Ritmo: no mês corrente, compara com o mesmo trecho do mês passado; o de agora vai só até hoje.
  const currentToDate = details.filter((d) => d.dayKey <= today).reduce((sum, d) => sum + d.amountCents, 0);
  return {
    barberId,
    barberName: setup.name,
    monthKey,
    rule: effectiveRule({ role: setup.role, rules: setup.rules, monthKey }),
    neverEarns: roleNeverEarnsCommission(setup.role),
    summary,
    details,
    pace: { previousCents, changePercent: changePercent(currentToDate, previousCents), previousMonthKey, partial: today.slice(0, 7) === monthKey },
    payouts,
  };
}

export type CommissionsOverviewRow = { barberId: string; name: string; rule: RuleRow | null; neverEarns: boolean; totalCents: number; pendingCents: number; paidCents: number; count: number };

/** Comissões do mês por barbeiro (dono e administrador). Barbeiro sem regra e sem comissão aparece com "sem comissão". */
export async function getCommissionsOverview(db: Db, input: { monthKey: string }): Promise<CommissionsOverviewRow[]> {
  if (!isValidMonthKey(input.monthKey)) throw new CommissionError("Mês inválido.");
  const [barbers, sums] = await Promise.all([
    listBarberRules(db),
    db.commission.groupBy({
      by: ["barberId", "status"],
      where: { date: { gte: toDbDate(`${input.monthKey}-01`), lte: toDbDate(lastDayOfMonth(input.monthKey)) } },
      _sum: { amountCents: true },
      _count: { _all: true },
    }),
  ]);
  return barbers.map((b) => {
    const mine = sums.filter((s) => s.barberId === b.id);
    const pendingCents = mine.filter((s) => s.status === "PENDING").reduce((sum, s) => sum + (s._sum.amountCents ?? 0), 0);
    const paidCents = mine.filter((s) => s.status === "PAID").reduce((sum, s) => sum + (s._sum.amountCents ?? 0), 0);
    return {
      barberId: b.id,
      name: b.name,
      rule: effectiveRule({ role: b.role as never, rules: b.rules, monthKey: input.monthKey }),
      neverEarns: b.neverEarns,
      totalCents: pendingCents + paidCents,
      pendingCents,
      paidCents,
      count: mine.reduce((sum, s) => sum + s._count._all, 0),
    };
  });
}

// ─── Pagamento ──────────────────────────────────────────────────────────────

export type PayoutInput = { barberId: string; monthKey: string; method: PaymentMethodValue; requestId: string; now: Date };

/**
 * Registrar pagamento: paga TODAS as comissões pendentes do barbeiro no mês, cria a despesa Comissão (hoje,
 * com o barbeiro e a forma) e o pagamento ligado a ela. Toque duplo (mesmo requestId) devolve o mesmo.
 */
export async function registerCommissionPayout(db: PrismaClient, input: PayoutInput): Promise<{ payoutId: string; amountCents: number; count: number; repeated: boolean }> {
  if (!isValidMonthKey(input.monthKey)) throw new CommissionError("Mês inválido.");
  const again = async () => {
    const found = await db.commissionPayout.findUnique({ where: { requestId: input.requestId }, select: { id: true, amountCents: true, _count: { select: { commissions: true } } } });
    return found && { payoutId: found.id, amountCents: found.amountCents, count: found._count.commissions, repeated: true };
  };
  const repeated = await again();
  if (repeated) return repeated;
  try {
    return await db.$transaction(async (tx) => {
      const monthStart = toDbDate(`${input.monthKey}-01`);
      const monthEnd = toDbDate(lastDayOfMonth(input.monthKey));
      const pending = await tx.$queryRaw<{ id: string; amount_cents: number }[]>`
        SELECT id, amount_cents FROM commissions
        WHERE barber_id = ${input.barberId} AND status = 'PENDING' AND date >= ${monthStart} AND date <= ${monthEnd}
        ORDER BY id FOR UPDATE`;
      const amountCents = pending.reduce((sum, c) => sum + c.amount_cents, 0);
      if (pending.length === 0 || amountCents === 0) throw new CommissionError("Nada pendente para pagar neste mês.");
      const category = await tx.expenseCategory.findFirst({ where: { kind: "COMMISSION", active: true }, orderBy: { sortOrder: "asc" }, select: { id: true } });
      if (!category) throw new CommissionError("Falta a categoria de despesa Comissão: crie ou reative em Despesas.");
      const barber = await tx.barber.findUnique({ where: { id: input.barberId }, select: { name: true } });
      if (!barber) throw new CommissionError("Barbeiro não encontrado.");
      const expense = await tx.expense.create({
        data: {
          date: toDbDate(toDayKeyBR(input.now)),
          categoryId: category.id,
          amountCents,
          barberId: input.barberId,
          paymentMethod: input.method,
          description: `Comissão de ${formatMonthLongBR(input.monthKey)} (${pending.length} ${pending.length === 1 ? "lançamento" : "lançamentos"})`,
        },
        select: { id: true },
      });
      const payout = await tx.commissionPayout.create({
        data: { barberId: input.barberId, month: monthStart, amountCents, paidAt: input.now, expenseId: expense.id, requestId: input.requestId },
        select: { id: true },
      });
      await tx.commission.updateMany({ where: { id: { in: pending.map((c) => c.id) } }, data: { status: "PAID", payoutId: payout.id, paidAt: input.now } });
      return { payoutId: payout.id, amountCents, count: pending.length, repeated: false };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      const found = await again();
      if (found) return found;
    }
    throw error;
  }
}

/** Comissões (pendentes + pagas) por dia num intervalo, para o lucro dos Números. */
export async function commissionsByDay(db: Db, input: { start: string; end: string }): Promise<{ dayKey: string; barberId: string; amountCents: number }[]> {
  const rows = await db.commission.findMany({
    where: { date: { gte: toDbDate(input.start), lte: toDbDate(input.end) } },
    select: { date: true, barberId: true, amountCents: true },
  });
  return rows.map((r) => ({ dayKey: dayKeyFromDbDate(r.date), barberId: r.barberId, amountCents: r.amountCents }));
}
