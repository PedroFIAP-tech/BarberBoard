// Comanda = a venda (puro, sem Prisma nem React): totais, desconto rateado nos itens,
// pagamentos divididos com taxa da maquininha, fechamento pelo clube e desfazer o fechamento.

import { isValidDayKey } from "@/lib/dates";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { PAYMENT_METHODS, type PaymentMethodValue } from "./payments";
import { calcFee, calcItemTotal } from "./pricing";

export type ComandaItemInput = {
  kind: "SERVICE" | "PRODUCT";
  refId: string;
  /** Só em serviço (Principal ou Extra); produto tem null. */
  category: "MAIN" | "EXTRA" | null;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number | null;
};

export type ComandaTotals = { itemsCents: number; discountCents: number; totalCents: number };

export type PaymentInput = { method: PaymentMethodValue; installments: number; amountCents: number };

/** Taxa em basis points cadastrada para a forma de pagamento e o nº de parcelas; undefined = não cadastrada. */
export type FeeLookup = (method: PaymentMethodValue, installments: number) => number | undefined;

export type SettledPayment = PaymentInput & { feeBps: number; feeCents: number; netCents: number };

export type SettleResult =
  | { ok: true; payments: SettledPayment[]; feeCents: number; netCents: number }
  | { ok: false; error: string };

export type ClubSubscriptionState = { active: boolean; cutsIncluded: number; cutsUsedInCycle: number };

export type ClubCheckoutResult = { ok: true; itemTotals: number[]; cutsUsedAfter: number } | { ok: false; error: string };

export const MAX_PAYMENTS = 4;
export const MAX_INSTALLMENTS = 12;

function assertNonNegativeInt(value: number, name: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} deve ser um inteiro >= 0 (recebido: ${value})`);
  }
}

/** "R$ 1.234,56" (helper local, simples, para as mensagens de erro). */
function brl(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(cents);
  const reais = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}R$ ${reais},${String(abs % 100).padStart(2, "0")}`;
}

function assertItem(item: ComandaItemInput, index: number) {
  const name = `items[${index}]`;
  if (item.kind !== "SERVICE" && item.kind !== "PRODUCT") {
    throw new Error(`${name}.kind deve ser SERVICE ou PRODUCT (recebido: ${item.kind})`);
  }
  if (typeof item.refId !== "string" || item.refId === "") throw new Error(`${name}.refId é obrigatório`);
  if (item.kind === "SERVICE" && item.category !== "MAIN" && item.category !== "EXTRA") {
    throw new Error(`${name}: serviço precisa da categoria MAIN ou EXTRA (recebido: ${item.category})`);
  }
  if (item.kind === "PRODUCT" && item.category !== null) {
    throw new Error(`${name}: produto não tem categoria (recebido: ${item.category})`);
  }
  if (!Number.isInteger(item.quantity) || item.quantity < 1) {
    throw new Error(`${name}.quantity deve ser um inteiro >= 1 (recebido: ${item.quantity})`);
  }
  assertNonNegativeInt(item.unitPriceCents, `${name}.unitPriceCents`);
  if (item.unitCostCents !== null) assertNonNegativeInt(item.unitCostCents, `${name}.unitCostCents`);
}

/** Total de cada item (quantidade × preço), validando os itens. */
function itemLineTotals(items: ComandaItemInput[]): number[] {
  items.forEach(assertItem);
  return items.map(calcItemTotal);
}

function assertDiscount(discountCents: number, itemsCents: number) {
  assertNonNegativeInt(discountCents, "discountCents");
  if (discountCents > itemsCents) {
    throw new Error(`O desconto (${brl(discountCents)}) não pode passar do valor dos itens (${brl(itemsCents)})`);
  }
}

/** Soma dos itens, desconto e total a pagar. Desconto inteiro de 0 até o valor dos itens. */
export function comandaTotals(items: ComandaItemInput[], discountCents: number): ComandaTotals {
  const itemsCents = itemLineTotals(items).reduce((sum, t) => sum + t, 0);
  assertDiscount(discountCents, itemsCents);
  return { itemsCents, discountCents, totalCents: itemsCents - discountCents };
}

/**
 * Total de cada item já com o desconto. O desconto é rateado proporcionalmente ao valor de cada
 * item; os centavos que sobram do arredondamento para baixo vão pelo maior resto (empate: o item
 * de menor índice). A soma dá EXATAMENTE itens − desconto, e nenhum item fica negativo.
 */
export function applyDiscount(items: ComandaItemInput[], discountCents: number): number[] {
  const lines = itemLineTotals(items);
  const itemsCents = lines.reduce((sum, t) => sum + t, 0);
  assertDiscount(discountCents, itemsCents);
  if (discountCents === 0) return lines;

  // Parte exata do item i: desconto × linha_i / itens. Piso + resto (em "itensCents-ésimos").
  const shares = lines.map((line, index) => {
    const exact = discountCents * line;
    return { index, cents: Math.floor(exact / itemsCents), remainder: exact % itemsCents };
  });
  let leftover = discountCents - shares.reduce((sum, s) => sum + s.cents, 0);
  const byRemainder = [...shares].sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  for (const share of byRemainder) {
    if (leftover === 0) break;
    share.cents += 1;
    leftover -= 1;
  }
  return lines.map((line, i) => line - shares[i].cents);
}

function feeError(method: PaymentMethodValue, installments: number): string {
  const label = PAYMENT_METHOD_LABELS[method];
  return method === "CREDIT" ? `Cadastre a taxa de ${label} em ${installments}x` : `Cadastre a taxa de ${label}`;
}

/**
 * Confere os pagamentos da comanda e calcula a taxa de cada um (a maquininha cobra por transação).
 * A soma precisa ser igual ao total; de 1 a 4 pagamentos, cada um > 0; parcelas de 1 a 12, mais de
 * 1 só no crédito. Dinheiro sem taxa cadastrada = 0; outra forma sem taxa cadastrada → erro.
 * Total 0 (cortesia): sem pagamentos.
 */
export function settlePayments(totalCents: number, payments: PaymentInput[], feeLookup: FeeLookup): SettleResult {
  assertNonNegativeInt(totalCents, "totalCents");

  if (totalCents === 0) {
    if (payments.length > 0) return { ok: false, error: "Comanda de R$ 0,00 não recebe pagamento" };
    return { ok: true, payments: [], feeCents: 0, netCents: 0 };
  }
  if (payments.length === 0) return { ok: false, error: "Informe a forma de pagamento" };
  if (payments.length > MAX_PAYMENTS) return { ok: false, error: `No máximo ${MAX_PAYMENTS} pagamentos por comanda` };

  for (const p of payments) {
    if (!PAYMENT_METHODS.includes(p.method)) return { ok: false, error: `Forma de pagamento inválida: ${p.method}` };
    const label = PAYMENT_METHOD_LABELS[p.method];
    if (!Number.isInteger(p.amountCents) || p.amountCents <= 0) {
      return { ok: false, error: `O valor em ${label} precisa ser maior que zero` };
    }
    if (!Number.isInteger(p.installments) || p.installments < 1 || p.installments > MAX_INSTALLMENTS) {
      return { ok: false, error: `Parcelas devem ser de 1 a ${MAX_INSTALLMENTS}` };
    }
    if (p.installments > 1 && p.method !== "CREDIT") {
      return { ok: false, error: `Só o Crédito pode ser parcelado (${label} em ${p.installments}x)` };
    }
  }

  const paidCents = payments.reduce((sum, p) => sum + p.amountCents, 0);
  const diff = totalCents - paidCents;
  if (diff !== 0) {
    const amount = Math.abs(diff);
    // "Falta R$ 1,50" / "Faltam R$ 10,00" (plural a partir de R$ 2,00)
    const verb = diff > 0 ? (amount < 200 ? "Falta" : "Faltam") : amount < 200 ? "Sobra" : "Sobram";
    return { ok: false, error: `${verb} ${brl(amount)}` };
  }

  const settled: SettledPayment[] = [];
  for (const p of payments) {
    const found = feeLookup(p.method, p.installments);
    const feeBps = found ?? (p.method === "CASH" ? 0 : undefined);
    if (feeBps === undefined) return { ok: false, error: feeError(p.method, p.installments) };
    const { feeCents, netCents } = calcFee(p.amountCents, feeBps);
    settled.push({ ...p, feeBps, feeCents, netCents });
  }

  const feeCents = settled.reduce((sum, p) => sum + p.feeCents, 0);
  return { ok: true, payments: settled, feeCents, netCents: totalCents - feeCents };
}

/**
 * Fecha a comanda pelo clube: só assinante ativo com corte disponível no ciclo, só serviços
 * (pelo menos 1). Total 0 e todos os itens a preço 0 (o ranking de serviços continua certo);
 * consome 1 corte.
 */
export function clubCheckout({
  items,
  subscription,
}: {
  items: ComandaItemInput[];
  subscription: ClubSubscriptionState | null;
}): ClubCheckoutResult {
  items.forEach(assertItem);
  if (!subscription) return { ok: false, error: "Cliente não é assinante do clube" };
  assertNonNegativeInt(subscription.cutsIncluded, "cutsIncluded");
  assertNonNegativeInt(subscription.cutsUsedInCycle, "cutsUsedInCycle");

  if (!subscription.active) return { ok: false, error: "Assinatura do clube inativa: finalize em outra forma" };
  if (subscription.cutsUsedInCycle >= subscription.cutsIncluded) {
    return { ok: false, error: "Sem cortes disponíveis no ciclo: finalize em outra forma" };
  }
  if (items.some((item) => item.kind === "PRODUCT")) {
    return { ok: false, error: "Produto não entra no clube: finalize em outra forma" };
  }
  if (!items.some((item) => item.kind === "SERVICE")) {
    return { ok: false, error: "A comanda de clube precisa de pelo menos 1 serviço" };
  }
  return { ok: true, itemTotals: items.map(() => 0), cutsUsedAfter: subscription.cutsUsedInCycle + 1 };
}

/** O fechamento da comanda só pode ser desfeito no mesmo dia (dia de calendário em Brasília). */
export function canUndoClose(closedAtDayKey: string, todayDayKey: string): boolean {
  if (!isValidDayKey(closedAtDayKey)) throw new Error(`Dia inválido: ${closedAtDayKey}`);
  if (!isValidDayKey(todayDayKey)) throw new Error(`Dia inválido: ${todayDayKey}`);
  return closedAtDayKey === todayDayKey;
}
