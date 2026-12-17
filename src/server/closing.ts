// Caixa do dia: leitura das comandas FECHADAS do dia (fuso de Brasília), comandas ainda abertas,
// despesas em dinheiro e a conferência da gaveta.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { carriedOpeningCents, drawerCheck, drawerExpected } from "@/domain/cash";
import { cashDayTotals, type CashDayTotals } from "@/domain/cash-day";
import { summarizeDay, type DaySummary } from "@/domain/closing";
import type { PaymentMethodValue } from "@/domain/payments";
import { itemServiceCategory, type ReportItem } from "@/domain/reports";
import { dayBoundsBR, dayKeyFromDbDate, shiftDayKey, toDbDate } from "@/lib/dates";

type Db = PrismaClient | Prisma.TransactionClient;

export type DayVisitView = {
  id: string;
  performedAt: Date;
  barberName: string;
  paymentMethod: PaymentMethodValue;
  totalCents: number;
  classification: "CLASSIFIED" | "PENDING";
  /** "Corte + Sobrancelha"; null quando a visita está a classificar. */
  itemsLabel: string | null;
  source: "MANUAL" | "APP_BARBER";
  subscriptionVisit: boolean;
  /** Nasceu como comanda no app (abre em /b/comanda/[id]); senão é do histórico (/b/visitas/[id]). */
  isComanda: boolean;
};

export type SavedClosingView = {
  openingCashCents: number;
  expectedCashCents: number;
  cashExpensesCents: number;
  countedCashCents: number;
  differenceCents: number;
  notes: string | null;
  closedAt: Date;
};

export type DayClosingView = {
  dayKey: string;
  /** Quebra Serviço/Extra/Produto/A classificar e visitas de clube. */
  summary: DaySummary;
  /** Entrou (pagamentos), clientes, ticket de quem pagou, líquido, formas e por barbeiro. */
  cash: CashDayTotals;
  /** Comandas ainda abertas do dia (fora de todas as somas). */
  openComandas: { count: number; totalCents: number };
  /** Despesas pagas em dinheiro no dia (abatem o "Deveria ter" da gaveta). */
  cashExpensesCents: number;
  visits: DayVisitView[];
  barberNames: Record<string, string>;
  /** Barbeiros para os cartões "Por barbeiro": os ativos e quem teve visita no dia. */
  barbers: { id: string; name: string }[];
  closing: SavedClosingView | null;
  /** O fechamento salvo não bate mais com o dinheiro do dia (entraram ou mudaram comandas ou despesas em dinheiro). */
  stale: boolean;
  /**
   * Fundo de troco sugerido: o do fechamento salvo; senão o que ficou na gaveta (contado) no último
   * fechamento anterior + o dinheiro que entrou e saiu nos dias sem fechamento até ontem; senão 0.
   */
  suggestedOpeningCashCents: number;
  /** Comandas "a confirmar" do dia, por barbeiro. NÃO entram em nenhuma soma do dia. */
  toConfirm: { barberName: string; count: number; totalCents: number }[];
};

/** "2× Corte + Sobrancelha" */
export function itemsLabel(items: { quantity: number; name: string }[]): string | null {
  if (items.length === 0) return null;
  return items.map((i) => (i.quantity > 1 ? `${i.quantity}× ${i.name}` : i.name)).join(" + ");
}

/** Comandas FECHADAS do dia (a aberta ainda não entrou no caixa). */
const dayWhere = (dayKey: string) => {
  const { start, end } = dayBoundsBR(dayKey);
  return { performedAt: { gte: start, lte: end }, status: "CLOSED" as const };
};

/** O que entrou em dinheiro no dia: soma dos pagamentos em dinheiro das comandas fechadas. */
async function cashSalesOfDay(db: Db, dayKey: string): Promise<number> {
  const { _sum } = await db.appointmentPayment.aggregate({
    where: { method: "CASH", appointment: dayWhere(dayKey) },
    _sum: { amountCents: true },
  });
  return _sum.amountCents ?? 0;
}

/**
 * Dinheiro que entrou (pagamentos em dinheiro de comandas fechadas) e saiu (despesas em dinheiro) do dia
 * seguinte a `afterDayKey` até o dia anterior a `beforeDayKey`: os dias sem fechamento entre os dois.
 */
async function cashBetween(db: Db, afterDayKey: string, beforeDayKey: string): Promise<{ inCents: number; outCents: number }> {
  const first = shiftDayKey(afterDayKey, 1);
  const last = shiftDayKey(beforeDayKey, -1);
  if (first > last) return { inCents: 0, outCents: 0 };
  const [sales, expenses] = await Promise.all([
    db.appointmentPayment.aggregate({
      where: { method: "CASH", appointment: { status: "CLOSED", performedAt: { gte: dayBoundsBR(first).start, lte: dayBoundsBR(last).end } } },
      _sum: { amountCents: true },
    }),
    db.expense.aggregate({ where: { date: { gte: toDbDate(first), lte: toDbDate(last) }, paymentMethod: "CASH" }, _sum: { amountCents: true } }),
  ]);
  return { inCents: sales._sum.amountCents ?? 0, outCents: expenses._sum.amountCents ?? 0 };
}

/** Despesas pagas em dinheiro (da gaveta) no dia. */
async function cashExpensesOfDay(db: Db, dayKey: string): Promise<number> {
  const { _sum } = await db.expense.aggregate({ where: { date: toDbDate(dayKey), paymentMethod: "CASH" }, _sum: { amountCents: true } });
  return _sum.amountCents ?? 0;
}

export const PAYMENTS_SELECT = {
  orderBy: { amountCents: "desc" },
  select: { method: true, amountCents: true, feeCents: true, netCents: true },
} as const;

export async function getDayClosingView(db: Db, input: { dayKey: string }): Promise<DayClosingView> {
  const { start, end } = dayBoundsBR(input.dayKey);
  const [rows, barbers, closing, previous, pending, open, cashExpensesCents] = await Promise.all([
    db.appointment.findMany({
      where: dayWhere(input.dayKey),
      orderBy: { performedAt: "asc" },
      select: {
        id: true,
        performedAt: true,
        barberId: true,
        paymentMethod: true,
        payments: PAYMENTS_SELECT,
        totalCents: true,
        feeCents: true,
        netCents: true,
        classification: true,
        source: true,
        subscriptionVisit: true,
        menuServiceId: true,
        bookingId: true,
        items: {
          orderBy: { totalCents: "desc" },
          select: {
            serviceId: true,
            productId: true,
            quantity: true,
            totalCents: true,
            unitCostCents: true,
            service: { select: { name: true, category: true } },
            product: { select: { name: true } },
          },
        },
      },
    }),
    db.barber.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true, active: true } }),
    db.cashClosing.findUnique({ where: { date: toDbDate(input.dayKey) } }),
    db.cashClosing.findFirst({
      where: { date: { lt: toDbDate(input.dayKey) } },
      orderBy: { date: "desc" },
      select: { date: true, countedCashCents: true },
    }),
    db.pendingConfirmation.groupBy({
      by: ["barberId"],
      where: { status: "PENDING", scheduledAt: { gte: start, lte: end } },
      _count: { _all: true },
      _sum: { valueCents: true },
    }),
    db.appointment.aggregate({
      where: { status: "OPEN", performedAt: { gte: start, lte: end } },
      _count: { _all: true },
      _sum: { totalCents: true },
    }),
    cashExpensesOfDay(db, input.dayKey),
  ]);

  const barberNames = Object.fromEntries(barbers.map((b) => [b.id, b.name]));
  const summary = summarizeDay(
    rows.map((r) => ({
      barberId: r.barberId,
      payments: r.payments,
      totalCents: r.totalCents,
      feeCents: r.feeCents,
      netCents: r.netCents,
      classification: r.classification,
      subscriptionVisit: r.subscriptionVisit,
      items: r.items.map(
        (i): ReportItem => ({
          serviceId: i.serviceId,
          productId: i.productId,
          serviceCategory: i.service ? itemServiceCategory(i.service.category) : null,
          quantity: i.quantity,
          totalCents: i.totalCents,
          unitCostCents: i.unitCostCents,
        }),
      ),
    })),
  );

  const cash = cashDayTotals(
    rows.map((r) => ({ barberId: r.barberId, subscriptionVisit: r.subscriptionVisit, payments: r.payments })),
  );
  // A gaveta não é esvaziada: o troco de hoje é o que ficou no último fechamento (e o que mexeu depois dele).
  const between = previous ? await cashBetween(db, dayKeyFromDbDate(previous.date), input.dayKey) : { inCents: 0, outCents: 0 };
  const carried = carriedOpeningCents({ lastCountedCents: previous?.countedCashCents ?? null, cashSinceCents: between.inCents, cashExpensesSinceCents: between.outCents });
  const expectedNow = (openingCashCents: number) => drawerExpected({ openingCashCents, cashPaymentsCents: cash.cashCents, cashExpensesCents });

  return {
    dayKey: input.dayKey,
    summary,
    cash,
    openComandas: { count: open._count._all, totalCents: open._sum.totalCents ?? 0 },
    cashExpensesCents,
    visits: rows.map((r) => ({
      id: r.id,
      performedAt: r.performedAt,
      barberName: barberNames[r.barberId] ?? "—",
      paymentMethod: r.paymentMethod,
      totalCents: r.totalCents,
      classification: r.classification,
      itemsLabel: itemsLabel(r.items.map((i) => ({ quantity: i.quantity, name: i.service?.name ?? i.product?.name ?? "?" }))),
      source: r.source,
      subscriptionVisit: r.subscriptionVisit,
      isComanda: r.menuServiceId !== null || r.bookingId !== null,
    })),
    barberNames,
    barbers: barbers.filter((b) => b.active || rows.some((r) => r.barberId === b.id)).map((b) => ({ id: b.id, name: b.name })),
    closing: closing && {
      openingCashCents: closing.openingCashCents,
      expectedCashCents: closing.expectedCashCents,
      cashExpensesCents: closing.cashExpensesCents,
      countedCashCents: closing.countedCashCents,
      differenceCents: closing.differenceCents,
      notes: closing.notes,
      closedAt: closing.closedAt,
    },
    stale: closing ? closing.expectedCashCents !== expectedNow(closing.openingCashCents) : false,
    suggestedOpeningCashCents: closing?.openingCashCents ?? carried,
    toConfirm: pending.map((p) => ({
      barberName: barberNames[p.barberId] ?? "—",
      count: p._count._all,
      totalCents: p._sum.valueCents ?? 0,
    })),
  };
}

/**
 * Grava (ou refaz) a conferência da gaveta do dia ("Fechar o caixa"). O esperado é recalculado
 * aqui: troco + pagamentos em dinheiro das comandas fechadas − despesas pagas em dinheiro no dia.
 * O formulário só informa o troco do início e o valor contado.
 */
export async function saveCashClosing(
  db: Db,
  input: { dayKey: string; openingCashCents: number; countedCashCents: number; notes: string | null; now: Date },
) {
  const [cashPaymentsCents, cashExpensesCents] = await Promise.all([cashSalesOfDay(db, input.dayKey), cashExpensesOfDay(db, input.dayKey)]);
  const { expectedCents: expectedCashCents, differenceCents } = drawerCheck({
    openingCashCents: input.openingCashCents,
    cashPaymentsCents,
    cashExpensesCents,
    countedCashCents: input.countedCashCents,
  });
  const data = {
    openingCashCents: input.openingCashCents,
    expectedCashCents,
    cashExpensesCents,
    countedCashCents: input.countedCashCents,
    differenceCents,
    notes: input.notes,
    closedAt: input.now,
  };
  return db.cashClosing.upsert({
    where: { date: toDbDate(input.dayKey) },
    create: { date: toDbDate(input.dayKey), ...data },
    update: data,
  });
}

