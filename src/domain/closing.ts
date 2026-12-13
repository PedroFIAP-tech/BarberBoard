// Fechamento do dia (puro, sem Prisma nem React): resumo das visitas e conferência de caixa.

import { PAYMENT_METHODS, type PaymentMethodValue } from "./payments";
import { averageTicket, revenueByGroup, ticketByGroup, type GroupTickets, type GroupTotals, type ReportItem } from "./reports";

/** Um pagamento da comanda (uma comanda pode ter mais de um: metade Pix, metade dinheiro). */
export type ClosingPayment = {
  method: PaymentMethodValue;
  amountCents: number;
  feeCents: number;
  netCents: number;
};

/** Uma visita do dia, com os itens no formato dos relatórios. */
export type ClosingVisit = {
  barberId: string;
  /** Pagamentos da comanda; vazio na visita de total 0 (cortesia) e na de clube. */
  payments: ClosingPayment[];
  totalCents: number;
  feeCents: number;
  netCents: number;
  classification: "CLASSIFIED" | "PENDING";
  /** Itens da visita (vazio quando PENDING). */
  items: ReportItem[];
  /** Visita de assinante do clube (total 0): conta em clientes, fica fora do ticket e das formas de pagamento. */
  subscriptionVisit?: boolean;
};

export type PaymentTotal = {
  method: PaymentMethodValue;
  /** Pagamentos nesta forma (uma comanda dividida conta em cada forma). */
  count: number;
  grossCents: number;
  feeCents: number;
  netCents: number;
};

export type BarberTotal = {
  barberId: string;
  /** Clientes atendidos (inclui visitas de clube). */
  count: number;
  /** Visitas pagas (sem as de clube): base do ticket. */
  paidCount: number;
  clubCount: number;
  grossCents: number;
  netCents: number;
  /** Ticket médio do barbeiro = bruto dele / visitas pagas dele. */
  ticketCents: number;
};

export type DaySummary = {
  /** Clientes atendidos (inclui visitas de clube). */
  visitCount: number;
  /** Visitas pagas: base do ticket médio (visita de clube fica fora). */
  paidVisitCount: number;
  /** Visitas de assinante do clube (total R$ 0). */
  clubVisitCount: number;
  /** Serviço, Extra, Produto e A classificar; grossCents = soma dos grupos. */
  groups: GroupTotals;
  tickets: GroupTickets;
  feeCents: number;
  netCents: number;
  /** As 4 formas de pagamento, sempre na mesma ordem (zeradas quando não houve). Sem as visitas de clube. */
  byPayment: PaymentTotal[];
  /** Por barbeiro, quem faturou mais primeiro. */
  byBarber: BarberTotal[];
  /** Quanto entrou em dinheiro (base da conferência de caixa). */
  cashSalesCents: number;
  pendingCount: number;
};

export function summarizeDay(visits: ClosingVisit[]): DaySummary {
  const items = visits.filter((v) => v.classification === "CLASSIFIED").flatMap((v) => v.items);
  const pending = visits.filter((v) => v.classification === "PENDING");
  const groups = revenueByGroup(
    items,
    pending.reduce((sum, v) => sum + v.totalCents, 0),
  );

  const byPayment = new Map<PaymentMethodValue, PaymentTotal>(
    PAYMENT_METHODS.map((method) => [method, { method, count: 0, grossCents: 0, feeCents: 0, netCents: 0 }]),
  );
  const byBarber = new Map<string, BarberTotal>();
  let clubVisitCount = 0;

  for (const v of visits) {
    const club = v.subscriptionVisit === true;
    if (club) clubVisitCount += 1;
    else {
      for (const pay of v.payments) {
        const p = byPayment.get(pay.method)!;
        p.count += 1;
        p.grossCents += pay.amountCents;
        p.feeCents += pay.feeCents;
        p.netCents += pay.netCents;
      }
    }

    const b =
      byBarber.get(v.barberId) ?? { barberId: v.barberId, count: 0, paidCount: 0, clubCount: 0, grossCents: 0, netCents: 0, ticketCents: 0 };
    b.count += 1;
    if (club) b.clubCount += 1;
    else b.paidCount += 1;
    b.grossCents += v.totalCents;
    b.netCents += v.netCents;
    byBarber.set(v.barberId, b);
  }
  for (const b of byBarber.values()) b.ticketCents = averageTicket(b.grossCents, b.paidCount);

  const paidVisitCount = visits.length - clubVisitCount;
  return {
    visitCount: visits.length,
    paidVisitCount,
    clubVisitCount,
    groups,
    tickets: ticketByGroup(groups, paidVisitCount),
    feeCents: visits.reduce((sum, v) => sum + v.feeCents, 0),
    netCents: visits.reduce((sum, v) => sum + v.netCents, 0),
    byPayment: [...byPayment.values()],
    byBarber: [...byBarber.values()].sort((a, b) => b.grossCents - a.grossCents || b.count - a.count),
    cashSalesCents: byPayment.get("CASH")!.grossCents,
    pendingCount: pending.length,
  };
}

// ─── Conferência de caixa ───────────────────────────────────────────────────

function assertNonNegativeInt(value: number, name: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} deve ser um inteiro >= 0 (recebido: ${value})`);
  }
}

/** Dinheiro que deveria estar na gaveta: fundo de troco + o que entrou em dinheiro. */
export function expectedCash(openingCashCents: number, cashSalesCents: number): number {
  assertNonNegativeInt(openingCashCents, "openingCashCents");
  assertNonNegativeInt(cashSalesCents, "cashSalesCents");
  return openingCashCents + cashSalesCents;
}

/** Conferência: diferença = contado − esperado (negativo = faltou dinheiro). */
export function cashCheck(input: { openingCashCents: number; cashSalesCents: number; countedCashCents: number }) {
  assertNonNegativeInt(input.countedCashCents, "countedCashCents");
  const expectedCashCents = expectedCash(input.openingCashCents, input.cashSalesCents);
  return { expectedCashCents, differenceCents: input.countedCashCents - expectedCashCents };
}

/**
 * O fechamento salvo ficou desatualizado? Acontece quando entram ou mudam visitas em dinheiro
 * depois da conferência (ex.: uma importação nova do App Barber).
 */
export function isClosingStale(
  saved: { openingCashCents: number; expectedCashCents: number },
  currentCashSalesCents: number,
): boolean {
  return saved.expectedCashCents !== expectedCash(saved.openingCashCents, currentCashSalesCents);
}
