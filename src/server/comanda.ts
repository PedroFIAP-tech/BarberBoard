// Comanda (servidor): toda venda nasce aqui. Abre do agendamento ou por encaixe, recebe itens,
// desconto e 1 a 4 pagamentos, fecha pelo clube, desfaz no mesmo dia e marca "não veio".
//
// Toda escrita roda numa transação com a comanda (ou o agendamento) travada com FOR UPDATE.
// Invariantes:
// - os itens sempre somam o total (desconto rateado com domain applyDiscount);
// - a comanda ABERTA grava só um marcador nas colunas antigas da visita (Pix, taxa 0, líquido =
//   total) e nunca entra em soma (o dia lê só status CLOSED);
// - a FECHADA grava os pagamentos em appointment_payments (taxa congelada) e o resumo nas colunas
//   antigas (forma do maior pagamento, soma das taxas, líquido, taxa média);
// - clube: assinatura travada (FOR UPDATE), cortes contados no ciclo, total 0 e itens a preço 0;
// - comissão: congelada na finalização paga (só barbeiro com regra; clube e total 0 não geram) e
//   apagada ao desfazer (recusado se já foi paga).

import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { applyDiscount, canUndoClose, clubCheckout, comandaTotals, settlePayments, type ComandaItemInput, type PaymentInput } from "@/domain/comanda";
import { closedComandaColumns, clubOffer, itemsForMenuService, openComandaColumns, type ClubOffer } from "@/domain/comanda-flow";
import type { PaymentMethodValue } from "@/domain/payments";
import { normalizeWhatsApp } from "@/domain/phone";
import { subscriptionSituation } from "@/domain/subscription";
import { dayBoundsBR, toDayKeyBR } from "@/lib/dates";
import { freeSlotsByBarber } from "./availability";
import { CommissionError, freezeComandaCommission, releaseComandaCommission } from "./commissions";
import { activeSubscriptionOf, cutsUsedInCycle } from "./subscriptions";
import { releaseSlot } from "./waitlist";

type Tx = Prisma.TransactionClient;

/** Erro de regra de negócio, com mensagem pronta para a tela. */
export class ComandaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ComandaError";
  }
}

const pgText = (e: unknown) => {
  const err = e as { message?: unknown; code?: unknown; meta?: unknown } | null;
  return `${String(err?.code ?? "")} ${String(err?.message ?? "")} ${JSON.stringify(err?.meta ?? {})}`;
};
/** Dois agendamentos ativos do mesmo barbeiro se sobrepondo (EXCLUDE bookings_no_overlap). */
const isOverlap = (e: unknown) => /23P01|bookings_no_overlap/.test(pgText(e));
const isUniqueViolation = (e: unknown) => /P2002|23505/.test(pgText(e));

// ─── Leituras internas ──────────────────────────────────────────────────────

/**
 * A visita nasceu como comanda no app? A comanda sempre grava o que foi agendado (menu_service_id)
 * ou o agendamento (booking_id); as visitas do histórico (importação, Lançar, /visitas/nova) não.
 * opened_at não serve: o backfill da migration o preencheu em todas as visitas antigas.
 */
export const isAppComanda = (v: { menuServiceId: string | null; bookingId: string | null }) => v.menuServiceId !== null || v.bookingId !== null;

type LockedComanda = {
  id: string;
  status: "OPEN" | "CLOSED";
  source: "MANUAL" | "APP_BARBER";
  external_id: string | null;
  customer_id: string | null;
  booking_id: string | null;
  menu_service_id: string | null;
  discount_cents: number;
  performed_at: Date;
  opened_at: Date | null;
  closed_at: Date | null;
  subscription_visit: boolean;
};

async function lockComanda(tx: Tx, id: string): Promise<LockedComanda> {
  const rows = await tx.$queryRaw<LockedComanda[]>`
    SELECT id, status::text AS status, source::text AS source, external_id, customer_id, booking_id, menu_service_id,
           discount_cents, performed_at, opened_at, closed_at, subscription_visit
    FROM appointments WHERE id = ${id} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new ComandaError("Comanda não encontrada.");
  if (!isAppComanda({ menuServiceId: row.menu_service_id, bookingId: row.booking_id })) {
    throw new ComandaError("Esta visita é do histórico e não é uma comanda. Corrija em Visitas.");
  }
  return row;
}

async function lockOpenComanda(tx: Tx, id: string): Promise<LockedComanda> {
  const row = await lockComanda(tx, id);
  if (row.status !== "OPEN") throw new ComandaError("Esta comanda já foi finalizada. Desfaça a finalização para mudar.");
  return row;
}

type ItemRow = {
  id: string;
  serviceId: string | null;
  productId: string | null;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number | null;
  totalCents: number;
  service: { category: "MAIN" | "EXTRA" | "COMBO" } | null;
};

const itemsOf = (tx: Tx, appointmentId: string): Promise<ItemRow[]> =>
  tx.appointmentItem.findMany({
    where: { appointmentId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, serviceId: true, productId: true, quantity: true, unitPriceCents: true, unitCostCents: true, totalCents: true, service: { select: { category: true } } },
  });

function toComandaItem(row: ItemRow): ComandaItemInput {
  if (row.productId) return { kind: "PRODUCT", refId: row.productId, category: null, quantity: row.quantity, unitPriceCents: row.unitPriceCents, unitCostCents: row.unitCostCents };
  const category = row.service?.category;
  if (category !== "MAIN" && category !== "EXTRA") throw new ComandaError("Item da comanda com serviço inválido.");
  return { kind: "SERVICE", refId: row.serviceId!, category, quantity: row.quantity, unitPriceCents: row.unitPriceCents, unitCostCents: null };
}

/**
 * Recalcula a comanda aberta: desconto (limitado ao valor dos itens) rateado nos itens, total e o
 * marcador das colunas antigas. Devolve o total.
 */
async function recalcOpen(tx: Tx, id: string, discountCents: number): Promise<number> {
  const rows = await itemsOf(tx, id);
  const items = rows.map(toComandaItem);
  const itemsCents = items.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0);
  const discount = Math.min(discountCents, itemsCents);
  const totals = applyDiscount(items, discount);
  for (const [i, row] of rows.entries()) {
    if (row.totalCents !== totals[i]) await tx.appointmentItem.update({ where: { id: row.id }, data: { totalCents: totals[i] } });
  }
  const totalCents = itemsCents - discount;
  await tx.appointment.update({
    where: { id },
    data: { discountCents: discount, totalCents, classification: "CLASSIFIED", ...openComandaColumns(totalCents) },
  });
  return totalCents;
}

type MenuServiceRow = {
  id: string;
  name: string;
  category: "MAIN" | "EXTRA" | "COMBO";
  defaultPriceCents: number;
  durationMin: number | null;
  active: boolean;
  components: { serviceId: string; priceCents: number; service: { category: "MAIN" | "EXTRA" | "COMBO" } }[];
};

const menuServiceOf = (tx: Tx | PrismaClient, id: string): Promise<MenuServiceRow | null> =>
  tx.service.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      category: true,
      defaultPriceCents: true,
      durationMin: true,
      active: true,
      components: { orderBy: { sortOrder: "asc" }, select: { serviceId: true, priceCents: true, service: { select: { category: true } } } },
    },
  });

/** Itens do que foi agendado: combo → componentes; serviço comum → ele, com o preço informado. */
function menuItems(service: MenuServiceRow, priceCents: number): ComandaItemInput[] {
  try {
    return itemsForMenuService({
      id: service.id,
      category: service.category,
      priceCents,
      components: service.components.map((c) => ({ serviceId: c.serviceId, category: c.service.category, priceCents: c.priceCents })),
    });
  } catch {
    throw new ComandaError(`O combo ${service.name} está sem componentes no catálogo. Ajuste o catálogo ou adicione os itens à mão.`);
  }
}

async function insertItems(tx: Tx, appointmentId: string, items: ComandaItemInput[]) {
  if (items.length === 0) return;
  await tx.appointmentItem.createMany({
    data: items.map((i) => ({
      appointmentId,
      serviceId: i.kind === "SERVICE" ? i.refId : null,
      productId: i.kind === "PRODUCT" ? i.refId : null,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      unitCostCents: i.unitCostCents,
      totalCents: i.quantity * i.unitPriceCents,
    })),
  });
}

/** Cria a comanda ABERTA (sem desconto) com os itens do que foi agendado. */
async function createOpenComanda(
  tx: Tx,
  data: { barberId: string; performedAt: Date; customerId: string | null; bookingId: string | null; menu: MenuServiceRow; priceCents: number; now: Date; externalId?: string | null },
): Promise<string> {
  const items = menuItems(data.menu, data.priceCents);
  const totalCents = items.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0);
  const comanda = await tx.appointment.create({
    data: {
      performedAt: data.performedAt,
      barberId: data.barberId,
      totalCents,
      ...openComandaColumns(totalCents),
      source: "MANUAL",
      classification: "CLASSIFIED",
      status: "OPEN",
      customerId: data.customerId,
      bookingId: data.bookingId,
      menuServiceId: data.menu.id,
      openedAt: data.now,
      externalId: data.externalId ?? null,
    },
    select: { id: true },
  });
  await insertItems(tx, comanda.id, items);
  return comanda.id;
}

// ─── Abrir ──────────────────────────────────────────────────────────────────

type LockedBooking = {
  id: string;
  status: "SCHEDULED" | "IN_PROGRESS" | "DONE" | "NO_SHOW" | "CANCELLED";
  barber_id: string;
  customer_id: string;
  service_id: string;
  starts_at: Date;
  price_cents: number;
  origin: "CLIENT_APP" | "BARBER" | "WALK_IN";
};

async function lockBooking(tx: Tx, id: string): Promise<LockedBooking> {
  const rows = await tx.$queryRaw<LockedBooking[]>`
    SELECT id, status::text AS status, barber_id, customer_id, service_id, starts_at, price_cents, origin::text AS origin
    FROM bookings WHERE id = ${id} FOR UPDATE`;
  if (!rows[0]) throw new ComandaError("Agendamento não encontrado.");
  return rows[0];
}

const BOOKING_CLOSED_MESSAGE: Record<string, string> = {
  NO_SHOW: "Este cliente foi marcado como não veio.",
  CANCELLED: "Este agendamento foi cancelado.",
};

/**
 * Abre a comanda de um agendamento (ou devolve a que já existe: toque duplo abre a mesma).
 * performedAt = início do agendamento; itens = o serviço agendado (combo → componentes);
 * agendamento → IN_PROGRESS. Agendamento de dia que ainda não chegou não abre comanda.
 */
export async function openComandaFromBooking(db: PrismaClient, input: { bookingId: string; now: Date }): Promise<string> {
  return db.$transaction(async (tx) => {
    const booking = await lockBooking(tx, input.bookingId);
    const existing = await tx.appointment.findUnique({ where: { bookingId: booking.id }, select: { id: true } });
    if (existing) return existing.id;
    if (BOOKING_CLOSED_MESSAGE[booking.status]) throw new ComandaError(BOOKING_CLOSED_MESSAGE[booking.status]);
    if (toDayKeyBR(booking.starts_at) > toDayKeyBR(input.now)) throw new ComandaError("Este horário é de outro dia: a comanda abre no dia do atendimento.");
    const menu = await menuServiceOf(tx, booking.service_id);
    if (!menu) throw new ComandaError("O serviço agendado não existe mais no catálogo.");
    // Serviço comum: o preço combinado no agendamento. Combo: o preço de cada componente.
    const id = await createOpenComanda(tx, {
      barberId: booking.barber_id,
      performedAt: booking.starts_at,
      customerId: booking.customer_id,
      bookingId: booking.id,
      menu,
      priceCents: booking.price_cents,
      now: input.now,
    });
    await tx.booking.update({ where: { id: booking.id }, data: { status: "IN_PROGRESS" } });
    return id;
  });
}

export type WalkInInput = {
  /** UUID do toque: o segundo envio devolve o mesmo resultado. */
  requestId: string;
  barberId: string;
  serviceId: string;
  customerName: string;
  customerWhatsapp: string;
  dayKey: string;
  /** null = agora; senão o início (minutos do dia) num horário livre. */
  startMin: number | null;
  now: Date;
};

export type WalkInResult = { kind: "comanda"; appointmentId: string } | { kind: "booking"; bookingId: string };

/** Cliente do encaixe: reaproveita pelo WhatsApp ou cria (origin BARBER). Sem nada informado = sem cliente. */
async function resolveWalkInCustomer(tx: Tx, name: string, whatsapp: string): Promise<string | null> {
  const cleanName = name.trim().replace(/\s+/g, " ");
  if (whatsapp.trim() !== "") {
    const e164 = normalizeWhatsApp(whatsapp);
    if (!e164) throw new ComandaError("WhatsApp inválido. Use DDD + número, ex.: (11) 98765-4321.");
    const found = await tx.customer.findUnique({ where: { whatsapp: e164 }, select: { id: true } });
    if (found) return found.id;
    if (!cleanName) throw new ComandaError("Informe o nome do cliente.");
    return (await tx.customer.create({ data: { name: cleanName, whatsapp: e164, origin: "BARBER" }, select: { id: true } })).id;
  }
  if (!cleanName) return null;
  return (await tx.customer.create({ data: { name: cleanName, origin: "BARBER" }, select: { id: true } })).id;
}

async function walkInByRequest(db: PrismaClient, requestId: string): Promise<WalkInResult | null> {
  const booking = await db.booking.findUnique({ where: { requestId }, select: { id: true, comanda: { select: { id: true } } } });
  if (booking) return booking.comanda ? { kind: "comanda", appointmentId: booking.comanda.id } : { kind: "booking", bookingId: booking.id };
  const comanda = await db.appointment.findUnique({ where: { source_externalId: { source: "MANUAL", externalId: requestId } }, select: { id: true } });
  return comanda ? { kind: "comanda", appointmentId: comanda.id } : null;
}

/**
 * Encaixar cliente. "Agora" (só hoje): agendamento de encaixe (origin WALK_IN, IN_PROGRESS, de
 * agora até agora + duração) + comanda ABERTA. Se não houver cliente (o agendamento exige um) ou
 * se o agora cruzar outro agendamento (ex.: o anterior acabou antes da hora), abre só a comanda,
 * sem agendamento: a venda nunca fica travada. Num horário livre do dia: só o agendamento.
 */
export async function createWalkIn(db: PrismaClient, input: WalkInInput): Promise<WalkInResult> {
  const already = await walkInByRequest(db, input.requestId);
  if (already) return already;

  const menu = await menuServiceOf(db, input.serviceId);
  if (!menu || !menu.active) throw new ComandaError("Escolha um serviço do catálogo.");
  if (!menu.durationMin) throw new ComandaError(`Cadastre a duração de ${menu.name} no catálogo para encaixar.`);
  const barber = await db.barber.findUnique({ where: { id: input.barberId }, select: { active: true } });
  if (!barber?.active) throw new ComandaError("Escolha o barbeiro.");
  const todayKey = toDayKeyBR(input.now);
  const durationMs = menu.durationMin * 60_000;

  try {
    if (input.startMin === null) {
      if (input.dayKey !== todayKey) throw new ComandaError("Encaixe agora só no dia de hoje. Escolha um horário livre.");
      const startsAt = new Date(Math.floor(input.now.getTime() / 60_000) * 60_000);
      try {
        return await db.$transaction(async (tx) => {
          const customerId = await resolveWalkInCustomer(tx, input.customerName, input.customerWhatsapp);
          let bookingId: string | null = null;
          if (customerId) {
            const booking = await tx.booking.create({
              data: {
                customerId,
                barberId: input.barberId,
                serviceId: menu.id,
                startsAt,
                endsAt: new Date(startsAt.getTime() + durationMs),
                priceCents: menu.defaultPriceCents,
                durationMin: menu.durationMin!,
                status: "IN_PROGRESS",
                origin: "WALK_IN",
                requestId: input.requestId,
              },
              select: { id: true },
            });
            bookingId = booking.id;
          }
          const appointmentId = await createOpenComanda(tx, {
            barberId: input.barberId,
            performedAt: startsAt,
            customerId,
            bookingId,
            menu,
            priceCents: menu.defaultPriceCents,
            now: input.now,
            externalId: bookingId ? null : input.requestId,
          });
          return { kind: "comanda" as const, appointmentId };
        });
      } catch (error) {
        if (!isOverlap(error)) throw error;
        // O agora cruza outro agendamento: abre a comanda sem agendamento (não ocupa a agenda).
        return await db.$transaction(async (tx) => {
          const customerId = await resolveWalkInCustomer(tx, input.customerName, input.customerWhatsapp);
          const appointmentId = await createOpenComanda(tx, {
            barberId: input.barberId,
            performedAt: startsAt,
            customerId,
            bookingId: null,
            menu,
            priceCents: menu.defaultPriceCents,
            now: input.now,
            externalId: input.requestId,
          });
          return { kind: "comanda" as const, appointmentId };
        });
      }
    }

    // Horário livre do dia: confere com a agenda (faixas, folgas, bloqueios e agendamentos).
    if (input.dayKey < todayKey) throw new ComandaError("Não dá para encaixar num dia que já passou.");
    const free = await freeSlotsByBarber(db, { dayKey: input.dayKey, durationMin: menu.durationMin, barberId: input.barberId, now: input.now });
    if (!free[0]?.slots.includes(input.startMin)) throw new ComandaError("Esse horário não está mais livre. Escolha outro.");
    const startsAt = new Date(dayBoundsBR(input.dayKey).start.getTime() + input.startMin * 60_000);
    return await db.$transaction(async (tx) => {
      const customerId = await resolveWalkInCustomer(tx, input.customerName, input.customerWhatsapp);
      if (!customerId) throw new ComandaError("Para marcar um horário, informe o nome ou o WhatsApp do cliente.");
      const booking = await tx.booking.create({
        data: {
          customerId,
          barberId: input.barberId,
          serviceId: menu.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + durationMs),
          priceCents: menu.defaultPriceCents,
          durationMin: menu.durationMin!,
          status: "SCHEDULED",
          origin: "BARBER",
          requestId: input.requestId,
        },
        select: { id: true },
      });
      return { kind: "booking" as const, bookingId: booking.id };
    });
  } catch (error) {
    if (isOverlap(error)) throw new ComandaError("Esse horário acabou de ser ocupado. Escolha outro.");
    if (isUniqueViolation(error)) {
      const again = await walkInByRequest(db, input.requestId);
      if (again) return again;
    }
    throw error;
  }
}

// ─── Itens e desconto (comanda aberta) ──────────────────────────────────────

/** Adiciona um serviço (combo → componentes, pelo preço do catálogo) ou um produto (custo congelado). */
export async function addComandaItem(db: PrismaClient, input: { id: string; kind: "SERVICE" | "PRODUCT"; refId: string }): Promise<void> {
  await db.$transaction(async (tx) => {
    const comanda = await lockOpenComanda(tx, input.id);
    if (comanda.subscription_visit) throw new ComandaError("Comanda de clube não recebe itens.");
    if (input.kind === "PRODUCT") {
      const product = await tx.product.findUnique({ where: { id: input.refId }, select: { active: true, priceCents: true, costCents: true } });
      if (!product?.active) throw new ComandaError("Produto não encontrado no catálogo.");
      await insertItems(tx, input.id, [{ kind: "PRODUCT", refId: input.refId, category: null, quantity: 1, unitPriceCents: product.priceCents, unitCostCents: product.costCents }]);
    } else {
      const service = await menuServiceOf(tx, input.refId);
      if (!service?.active) throw new ComandaError("Serviço não encontrado no catálogo.");
      await insertItems(tx, input.id, menuItems(service, service.defaultPriceCents));
    }
    await recalcOpen(tx, input.id, comanda.discount_cents);
  });
}

/** Tira um item. Se o desconto passar do que sobrou, ele fica igual ao valor dos itens. */
export async function removeComandaItem(db: PrismaClient, input: { id: string; itemId: string }): Promise<void> {
  await db.$transaction(async (tx) => {
    const comanda = await lockOpenComanda(tx, input.id);
    const { count } = await tx.appointmentItem.deleteMany({ where: { id: input.itemId, appointmentId: input.id } });
    if (count === 0) throw new ComandaError("Esse item já saiu da comanda.");
    await recalcOpen(tx, input.id, comanda.discount_cents);
  });
}

/** Desconto em reais, de 0 até o valor dos itens; rateado nos itens. */
export async function setComandaDiscount(db: PrismaClient, input: { id: string; discountCents: number }): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockOpenComanda(tx, input.id);
    const items = (await itemsOf(tx, input.id)).map(toComandaItem);
    try {
      comandaTotals(items, input.discountCents);
    } catch {
      throw new ComandaError("O desconto não pode passar do valor dos itens.");
    }
    await recalcOpen(tx, input.id, input.discountCents);
  });
}

// ─── Finalizar ──────────────────────────────────────────────────────────────

export type FinalizeInput = {
  id: string;
  /** UUID do toque em "Finalizar": gravado em externalId; o segundo toque vê a comanda já fechada por ele. */
  requestId: string;
  mode: { kind: "PAY"; payments: PaymentInput[] } | { kind: "CLUB" };
  now: Date;
};

export type FinalizeResult = { duplicate: boolean; totalCents: number; club: boolean; methods: PaymentMethodValue[] };

async function feeLookup(tx: Tx) {
  const fees = await tx.paymentFee.findMany({ select: { method: true, installments: true, feeBps: true } });
  const byKey = new Map(fees.map((f) => [`${f.method}:${f.installments}`, f.feeBps]));
  return (method: PaymentMethodValue, installments: number) => byKey.get(`${method}:${installments}`);
}

type LockedSubscription = { id: string; cycle_start: Date; due_date: Date; cuts_per_cycle: number };

/**
 * Finaliza a comanda: com pagamentos (1 a 4, cobrindo o total, taxa congelada por forma e parcela)
 * ou pelo clube (assinatura ativa com corte no ciclo, só serviços; total 0). Agendamento → DONE.
 * Toque duplo: o segundo envio do mesmo requestId encontra a comanda fechada por ele e é sucesso.
 */
export async function finalizeComanda(db: PrismaClient, input: FinalizeInput): Promise<FinalizeResult> {
  return db.$transaction(async (tx) => {
    const comanda = await lockComanda(tx, input.id);
    if (comanda.status === "CLOSED") {
      if (comanda.external_id === input.requestId) {
        const done = await tx.appointment.findUniqueOrThrow({ where: { id: input.id }, select: { totalCents: true, subscriptionVisit: true, payments: { select: { method: true } } } });
        return { duplicate: true, totalCents: done.totalCents, club: done.subscriptionVisit, methods: done.payments.map((p) => p.method) };
      }
      throw new ComandaError("Esta comanda já foi finalizada.");
    }
    const rows = await itemsOf(tx, input.id);
    if (rows.length === 0) throw new ComandaError("Adicione o que foi feito antes de finalizar.");
    const items = rows.map(toComandaItem);
    const closedBase = { status: "CLOSED" as const, closedAt: input.now, externalId: input.requestId, source: "MANUAL" as const, classification: "CLASSIFIED" as const };

    if (input.mode.kind === "CLUB") {
      if (!comanda.customer_id) throw new ComandaError("Comanda sem cliente não vai no clube.");
      const subs = await tx.$queryRaw<LockedSubscription[]>`
        SELECT s.id, s.cycle_start, s.due_date, p.cuts_per_cycle
        FROM subscriptions s JOIN plans p ON p.id = s.plan_id
        WHERE s.customer_id = ${comanda.customer_id} AND s.status = 'ACTIVE'
        FOR UPDATE OF s`;
      const sub = subs[0] ?? null;
      const dayKey = toDayKeyBR(comanda.performed_at);
      const cycleStartKey = sub ? sub.cycle_start.toISOString().slice(0, 10) : "";
      const dueKey = sub ? sub.due_date.toISOString().slice(0, 10) : "";
      if (sub && dayKey > dueKey) throw new ComandaError("Mensalidade do clube atrasada: finalize em outra forma.");
      const used = sub ? await cutsUsedInCycle(tx, sub.id, cycleStartKey, dueKey, input.id) : 0;
      const check = clubCheckout({
        items,
        subscription: sub ? { active: dayKey >= cycleStartKey && dayKey <= dueKey, cutsIncluded: sub.cuts_per_cycle, cutsUsedInCycle: used } : null,
      });
      if (!check.ok) throw new ComandaError(`${check.error}.`);
      await tx.appointmentItem.updateMany({ where: { appointmentId: input.id }, data: { unitPriceCents: 0, totalCents: 0 } });
      await tx.appointmentPayment.deleteMany({ where: { appointmentId: input.id } });
      await tx.appointment.update({
        where: { id: input.id },
        data: { ...closedBase, discountCents: 0, totalCents: 0, ...closedComandaColumns(0, []), subscriptionVisit: true, subscriptionId: sub!.id },
      });
      if (comanda.booking_id) await tx.booking.update({ where: { id: comanda.booking_id }, data: { status: "DONE" } });
      return { duplicate: false, totalCents: 0, club: true, methods: [] };
    }

    const { totalCents } = comandaTotals(items, comanda.discount_cents);
    const payments = input.mode.payments;
    if (payments.some((p) => p.installments > 1)) {
      const settings = await tx.shopSettings.findUnique({ where: { id: 1 }, select: { acceptsInstallments: true } });
      if (!settings?.acceptsInstallments) throw new ComandaError("A barbearia não aceita crédito parcelado. Use crédito à vista.");
    }
    const settled = settlePayments(totalCents, payments, await feeLookup(tx));
    if (!settled.ok) throw new ComandaError(`${settled.error}.`);

    // Itens com o desconto rateado (somam o total) e os pagamentos com a taxa congelada.
    const lineTotals = applyDiscount(items, comanda.discount_cents);
    for (const [i, row] of rows.entries()) {
      if (row.totalCents !== lineTotals[i]) await tx.appointmentItem.update({ where: { id: row.id }, data: { totalCents: lineTotals[i] } });
    }
    await tx.appointmentPayment.deleteMany({ where: { appointmentId: input.id } });
    if (settled.payments.length > 0) {
      await tx.appointmentPayment.createMany({
        data: settled.payments.map((p) => ({
          appointmentId: input.id,
          method: p.method,
          installments: p.installments,
          amountCents: p.amountCents,
          feeBps: p.feeBps,
          feeCents: p.feeCents,
          netCents: p.netCents,
        })),
      });
    }
    await tx.appointment.update({
      where: { id: input.id },
      data: { ...closedBase, totalCents, ...closedComandaColumns(totalCents, settled.payments), subscriptionVisit: false, subscriptionId: null },
    });
    await freezeComandaCommission(tx, input.id);
    if (comanda.booking_id) await tx.booking.update({ where: { id: comanda.booking_id }, data: { status: "DONE" } });
    return { duplicate: false, totalCents, club: false, methods: settled.payments.map((p) => p.method) };
  });
}

/** Preço de catálogo de um item (para voltar da comanda de clube): componente do combo agendado ou preço do serviço/produto. */
async function catalogPrice(tx: Tx, menuServiceId: string | null, row: ItemRow): Promise<number> {
  if (row.productId) return (await tx.product.findUniqueOrThrow({ where: { id: row.productId }, select: { priceCents: true } })).priceCents;
  if (menuServiceId) {
    const component = await tx.serviceComponent.findUnique({ where: { comboId_serviceId: { comboId: menuServiceId, serviceId: row.serviceId! } }, select: { priceCents: true } });
    if (component) return component.priceCents;
  }
  return (await tx.service.findUniqueOrThrow({ where: { id: row.serviceId! }, select: { defaultPriceCents: true } })).defaultPriceCents;
}

/**
 * Desfaz a finalização (só no mesmo dia, em Brasília): apaga os pagamentos e a comanda volta a
 * ABERTA; agendamento → IN_PROGRESS. Comanda de clube: devolve o corte e os itens voltam ao preço
 * do catálogo.
 */
export async function undoFinalize(db: PrismaClient, input: { id: string; now: Date }): Promise<void> {
  await db.$transaction(async (tx) => {
    const comanda = await lockComanda(tx, input.id);
    if (comanda.status !== "CLOSED") throw new ComandaError("Esta comanda ainda está aberta.");
    if (!comanda.closed_at || !canUndoClose(toDayKeyBR(comanda.closed_at), toDayKeyBR(input.now))) {
      throw new ComandaError("Só dá para desfazer a finalização no mesmo dia.");
    }
    try {
      await releaseComandaCommission(tx, input.id);
    } catch (e) {
      if (e instanceof CommissionError) throw new ComandaError(e.message);
      throw e;
    }
    await tx.appointmentPayment.deleteMany({ where: { appointmentId: input.id } });
    let discount = comanda.discount_cents;
    if (comanda.subscription_visit) {
      discount = 0;
      for (const row of await itemsOf(tx, input.id)) {
        const price = await catalogPrice(tx, comanda.menu_service_id, row);
        await tx.appointmentItem.update({ where: { id: row.id }, data: { unitPriceCents: price, totalCents: price * row.quantity } });
      }
    }
    await tx.appointment.update({
      where: { id: input.id },
      data: { status: "OPEN", closedAt: null, externalId: null, subscriptionVisit: false, subscriptionId: null },
    });
    await recalcOpen(tx, input.id, discount);
    if (comanda.booking_id) await tx.booking.update({ where: { id: comanda.booking_id }, data: { status: "IN_PROGRESS" } });
  });
}

// ─── Não veio e descartar ───────────────────────────────────────────────────

/**
 * Cliente não veio: agendamento → NO_SHOW e a comanda aberta (sem pagamento) é apagada. Recusa se
 * a comanda já foi paga ou se o dia ainda não chegou.
 */
export async function markBookingNoShow(db: PrismaClient, input: { bookingId: string; now: Date }): Promise<void> {
  await db.$transaction(async (tx) => {
    const booking = await lockBooking(tx, input.bookingId);
    if (booking.status === "NO_SHOW") return; // toque duplo
    if (booking.status === "CANCELLED") throw new ComandaError("Este agendamento foi cancelado.");
    if (booking.status === "DONE") throw new ComandaError("Esta comanda já foi paga. Desfaça a finalização antes.");
    if (toDayKeyBR(booking.starts_at) > toDayKeyBR(input.now)) throw new ComandaError("Esse horário ainda não chegou.");
    const comanda = await tx.appointment.findUnique({ where: { bookingId: booking.id }, select: { id: true } });
    if (comanda) {
      const locked = await lockComanda(tx, comanda.id);
      if (locked.status === "CLOSED") throw new ComandaError("Esta comanda já foi paga. Desfaça a finalização antes.");
      await tx.appointment.delete({ where: { id: comanda.id } }); // itens e pagamentos saem junto
    }
    await tx.booking.update({ where: { id: booking.id }, data: { status: "NO_SHOW" } });
  });
}

/** Desfaz o "não veio": o agendamento volta a marcado (se o horário não foi ocupado por outro). */
export async function undoBookingNoShow(db: PrismaClient, input: { bookingId: string }): Promise<void> {
  try {
    await db.$transaction(async (tx) => {
      const booking = await lockBooking(tx, input.bookingId);
      if (booking.status !== "NO_SHOW") return;
      await tx.booking.update({ where: { id: booking.id }, data: { status: "SCHEDULED" } });
    });
  } catch (error) {
    if (isOverlap(error)) throw new ComandaError("Esse horário já foi ocupado por outro agendamento.");
    throw error;
  }
}

/**
 * Descarta uma comanda aberta de encaixe (lançada por engano): apaga a comanda e cancela o
 * agendamento do encaixe, se houver. Comanda de agendamento do cliente usa "Não veio".
 */
export async function discardWalkIn(db: PrismaClient, input: { id: string; now: Date }): Promise<void> {
  const freed = await db.$transaction(async (tx) => {
    const comanda = await lockOpenComanda(tx, input.id);
    let slot: { barberId: string; startsAt: Date } | null = null;
    if (comanda.booking_id) {
      const booking = await lockBooking(tx, comanda.booking_id);
      if (booking.origin === "CLIENT_APP") throw new ComandaError("Comanda de agendamento do cliente: use “Cliente não veio”.");
      await tx.booking.update({ where: { id: booking.id }, data: { status: "CANCELLED", cancelledAt: input.now } });
      slot = { barberId: booking.barber_id, startsAt: booking.starts_at };
    }
    await tx.appointment.delete({ where: { id: input.id } });
    return slot;
  });
  // O barbeiro cancelou um horário marcado: a lista de espera do dia fica sabendo (só horário futuro).
  if (freed) await releaseSlot(db, freed, input.now);
}

// ─── Leitura da tela ────────────────────────────────────────────────────────

export type ComandaItemView = {
  id: string;
  name: string;
  /** Serviço, Extra ou Produto. */
  group: "Serviço" | "Extra" | "Produto";
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
};

export type CatalogOption = { kind: "SERVICE" | "PRODUCT"; id: string; name: string; priceCents: number; group: "Serviço" | "Extra" | "Combo" | "Produto" };

export type ComandaView = {
  id: string;
  status: "OPEN" | "CLOSED";
  customerName: string | null;
  barberName: string;
  barberId: string;
  performedAt: Date;
  dayKey: string;
  /** O que foi agendado (ex.: "Corte e sobrancelha"). */
  menuServiceName: string | null;
  /** De onde veio: agendamento pelo app, pelo barbeiro (encaixe) ou encaixe sem agendamento. */
  origin: "CLIENT_APP" | "BARBER" | "WALK_IN";
  bookingId: string | null;
  bookingStatus: string | null;
  items: ComandaItemView[];
  itemsCents: number;
  discountCents: number;
  totalCents: number;
  club: boolean;
  payments: { method: PaymentMethodValue; installments: number; amountCents: number; feeCents: number; netCents: number }[];
  feeCents: number;
  netCents: number;
  closedAt: Date | null;
  canUndo: boolean;
  /** Oferta do clube (null = cliente não é assinante). */
  clubOffer: ClubOffer | null;
  /** Situação da assinatura ("Em dia", "Atrasado"...) quando o cliente é assinante. */
  subscriptionStatus: string | null;
  acceptsInstallments: boolean;
  /** Parcelas do crédito com taxa cadastrada (2 a 12). */
  creditInstallments: number[];
  catalog: CatalogOption[];
};

const GROUP_OF = { MAIN: "Serviço", EXTRA: "Extra", COMBO: "Combo" } as const;

export async function getComandaView(db: PrismaClient, input: { id: string; now: Date }): Promise<ComandaView | null> {
  const row = await db.appointment.findUnique({
    where: { id: input.id },
    select: {
      id: true,
      status: true,
      performedAt: true,
      closedAt: true,
      barberId: true,
      totalCents: true,
      discountCents: true,
      feeCents: true,
      netCents: true,
      subscriptionVisit: true,
      customerId: true,
      menuServiceId: true,
      bookingId: true,
      customer: { select: { name: true } },
      barber: { select: { name: true } },
      menuService: { select: { name: true } },
      booking: { select: { id: true, origin: true, status: true } },
      items: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, quantity: true, unitPriceCents: true, totalCents: true, product: { select: { name: true } }, service: { select: { name: true, category: true } } },
      },
      payments: { orderBy: { amountCents: "desc" }, select: { method: true, installments: true, amountCents: true, feeCents: true, netCents: true } },
    },
  });
  if (!row || !isAppComanda(row)) return null;

  const todayKey = toDayKeyBR(input.now);
  const [sub, settings, fees, services, products] = await Promise.all([
    row.customerId ? activeSubscriptionOf(db, row.customerId) : Promise.resolve(null),
    db.shopSettings.findUnique({ where: { id: 1 }, select: { acceptsInstallments: true } }),
    db.paymentFee.findMany({ where: { method: "CREDIT", installments: { gt: 1 } }, orderBy: { installments: "asc" }, select: { installments: true } }),
    db.service.findMany({ where: { active: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, category: true, defaultPriceCents: true } }),
    db.product.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, priceCents: true } }),
  ]);

  const items: ComandaItemView[] = row.items.map((i) => ({
    id: i.id,
    name: i.product?.name ?? i.service?.name ?? "?",
    group: i.product ? "Produto" : i.service?.category === "EXTRA" ? "Extra" : "Serviço",
    quantity: i.quantity,
    unitPriceCents: i.unitPriceCents,
    totalCents: i.totalCents,
  }));
  const hasProduct = items.some((i) => i.group === "Produto");
  const offer = sub ? clubOffer({ cutsIncluded: sub.cutsIncluded, cutsUsed: sub.cutsUsed, cycleStartKey: sub.cycleStartKey, dueKey: sub.dueKey }, toDayKeyBR(row.performedAt), hasProduct) : null;
  const situation = sub ? subscriptionSituation(sub.dueKey, todayKey) : null;

  return {
    id: row.id,
    status: row.status,
    customerName: row.customer?.name ?? null,
    barberName: row.barber.name,
    barberId: row.barberId,
    performedAt: row.performedAt,
    dayKey: toDayKeyBR(row.performedAt),
    menuServiceName: row.menuService?.name ?? null,
    origin: row.booking ? row.booking.origin : "WALK_IN",
    bookingId: row.booking?.id ?? null,
    bookingStatus: row.booking?.status ?? null,
    items,
    itemsCents: items.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0),
    discountCents: row.discountCents,
    totalCents: row.totalCents,
    club: row.subscriptionVisit,
    payments: row.payments,
    feeCents: row.status === "CLOSED" ? row.feeCents : 0,
    netCents: row.status === "CLOSED" ? row.netCents : row.totalCents,
    closedAt: row.closedAt,
    canUndo: row.status === "CLOSED" && row.closedAt !== null && canUndoClose(toDayKeyBR(row.closedAt), todayKey),
    clubOffer: offer,
    subscriptionStatus: situation ? (situation.kind === "OVERDUE" ? "Atrasado" : situation.kind === "DUE_SOON" ? (situation.daysLeft === 0 ? "Vence hoje" : `Vence em ${situation.daysLeft} ${situation.daysLeft === 1 ? "dia" : "dias"}`) : "Em dia") : null,
    acceptsInstallments: settings?.acceptsInstallments ?? false,
    creditInstallments: fees.map((f) => f.installments),
    catalog: [
      ...services.map((s): CatalogOption => ({ kind: "SERVICE", id: s.id, name: s.name, priceCents: s.defaultPriceCents, group: GROUP_OF[s.category] })),
      ...products.map((p): CatalogOption => ({ kind: "PRODUCT", id: p.id, name: p.name, priceCents: p.priceCents, group: "Produto" })),
    ],
  };
}

/** Um UUID novo (para os testes e chamadas do servidor que não vêm de um toque). */
export const newRequestId = () => randomUUID();
