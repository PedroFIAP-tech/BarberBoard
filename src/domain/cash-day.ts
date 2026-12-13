// Caixa do dia (puro): o que entrou pelos pagamentos das comandas fechadas, clientes, "Ticket de
// quem pagou", líquido, formas de pagamento e por barbeiro. A quebra Serviço/Extra/Produto continua
// em closing.ts (summarizeDay); a gaveta em cash.ts.

import { paidTicket } from "./cash";
import { PAYMENT_METHODS, type PaymentMethodValue } from "./payments";

export type CashDayPayment = { method: PaymentMethodValue; amountCents: number; feeCents: number; netCents: number };

/** Uma comanda FECHADA do dia. */
export type CashDayVisit = {
  barberId: string;
  /** Visita de assinante do clube: conta em clientes, fica fora do ticket e das formas. */
  subscriptionVisit: boolean;
  payments: CashDayPayment[];
};

export type CashDayMethod = { method: PaymentMethodValue; count: number; grossCents: number; feeCents: number; netCents: number };

export type CashDayBarber = {
  barberId: string;
  entrouCents: number;
  /** Comandas fechadas (inclui clube). */
  clients: number;
  /** Clientes que pagaram alguma coisa (sem clube e sem cortesia de R$ 0). */
  paidClients: number;
  ticketCents: number;
};

export type CashDayTotals = {
  /** Soma dos pagamentos do dia. */
  entrouCents: number;
  clients: number;
  paidClients: number;
  clubClients: number;
  /** Ticket de quem pagou = entrou ÷ clientes que pagaram. */
  ticketCents: number;
  feeCents: number;
  /** Entrou − taxas. */
  netCents: number;
  /** As 4 formas, sempre na mesma ordem (zeradas quando não houve). */
  byMethod: CashDayMethod[];
  /** Por barbeiro, quem fez entrar mais primeiro. */
  byBarber: CashDayBarber[];
  /** Pagamentos em dinheiro (base da gaveta). */
  cashCents: number;
};

function assertPayment(p: CashDayPayment) {
  if (!PAYMENT_METHODS.includes(p.method)) throw new Error(`Forma de pagamento inválida: ${p.method}`);
  for (const [name, value] of [["amountCents", p.amountCents], ["feeCents", p.feeCents]] as const) {
    if (!Number.isInteger(value) || value < 0) throw new Error(`${name} deve ser um inteiro >= 0 (recebido: ${value})`);
  }
}

export function cashDayTotals(visits: CashDayVisit[]): CashDayTotals {
  const byMethod = new Map<PaymentMethodValue, CashDayMethod>(
    PAYMENT_METHODS.map((method) => [method, { method, count: 0, grossCents: 0, feeCents: 0, netCents: 0 }]),
  );
  const byBarber = new Map<string, CashDayBarber>();
  let entrouCents = 0;
  let feeCents = 0;
  let paidClients = 0;
  let clubClients = 0;

  for (const v of visits) {
    const b = byBarber.get(v.barberId) ?? { barberId: v.barberId, entrouCents: 0, clients: 0, paidClients: 0, ticketCents: 0 };
    b.clients += 1;
    if (v.subscriptionVisit) {
      // Clube não tem pagamento: a mensalidade é Recorrência, fora do caixa do dia.
      clubClients += 1;
      byBarber.set(v.barberId, b);
      continue;
    }
    let paid = 0;
    for (const p of v.payments) {
      assertPayment(p);
      const m = byMethod.get(p.method)!;
      m.count += 1;
      m.grossCents += p.amountCents;
      m.feeCents += p.feeCents;
      m.netCents += p.amountCents - p.feeCents;
      paid += p.amountCents;
      feeCents += p.feeCents;
    }
    entrouCents += paid;
    b.entrouCents += paid;
    if (paid > 0) {
      paidClients += 1;
      b.paidClients += 1;
    }
    byBarber.set(v.barberId, b);
  }
  for (const b of byBarber.values()) b.ticketCents = paidTicket(b.entrouCents, b.paidClients);

  return {
    entrouCents,
    clients: visits.length,
    paidClients,
    clubClients,
    ticketCents: paidTicket(entrouCents, paidClients),
    feeCents,
    netCents: entrouCents - feeCents,
    byMethod: [...byMethod.values()],
    byBarber: [...byBarber.values()].sort((a, b) => b.entrouCents - a.entrouCents || b.clients - a.clients),
    cashCents: byMethod.get("CASH")!.grossCents,
  };
}
