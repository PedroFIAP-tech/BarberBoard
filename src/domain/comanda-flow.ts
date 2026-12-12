// Comanda no dia a dia (puro): o que um serviço do cardápio vira na comanda, o resumo gravado nas
// colunas antigas da visita, quanto falta nos pagamentos divididos e a oferta do clube.
// As contas de desconto, pagamentos e clube ficam em comanda.ts; aqui só o que as telas e o
// servidor da comanda precisam em volta delas.

import type { ComandaItemInput } from "./comanda";
import { PAYMENT_METHODS, type PaymentMethodValue } from "./payments";

export type MenuServiceCategory = "MAIN" | "EXTRA" | "COMBO";

export type MenuService = {
  id: string;
  category: MenuServiceCategory;
  /** Preço do serviço (ou do agendamento, quando a comanda vem de um agendamento). */
  priceCents: number;
  /** Componentes do combo, na ordem do cadastro (vazio quando não é combo). */
  components: { serviceId: string; category: MenuServiceCategory; priceCents: number }[];
};

function assertNonNegativeInt(value: number, name: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} deve ser um inteiro >= 0 (recebido: ${value})`);
  }
}

/**
 * Itens que um serviço do cardápio vira na comanda. Combo → os componentes, cada um com o preço que
 * assume no combo e a categoria do próprio serviço (decide Serviço ou Extra). Serviço comum → ele
 * mesmo, com o preço informado.
 */
export function itemsForMenuService(service: MenuService): ComandaItemInput[] {
  assertNonNegativeInt(service.priceCents, "priceCents");
  if (service.category !== "COMBO") {
    return [{ kind: "SERVICE", refId: service.id, category: service.category, quantity: 1, unitPriceCents: service.priceCents, unitCostCents: null }];
  }
  if (service.components.length === 0) throw new Error("Combo sem componentes cadastrados");
  return service.components.map((c, i) => {
    if (c.category === "COMBO") throw new Error(`Componente ${i + 1} do combo também é combo`);
    assertNonNegativeInt(c.priceCents, `components[${i}].priceCents`);
    return { kind: "SERVICE", refId: c.serviceId, category: c.category, quantity: 1, unitPriceCents: c.priceCents, unitCostCents: null };
  });
}

/** Colunas antigas da visita (payment_method, fee_bps, fee_cents, net_cents), que outras telas ainda leem. */
export type LegacyPaymentColumns = { paymentMethod: PaymentMethodValue; feeBps: number; feeCents: number; netCents: number };

/** Comanda ABERTA: só um marcador (Pix, sem taxa, líquido = total). Nada disso entra em soma: a aberta fica fora do dia. */
export function openComandaColumns(totalCents: number): LegacyPaymentColumns {
  assertNonNegativeInt(totalCents, "totalCents");
  return { paymentMethod: "PIX", feeBps: 0, feeCents: 0, netCents: totalCents };
}

/**
 * Resumo da comanda FECHADA nas colunas antigas: forma do maior pagamento (empate: o primeiro),
 * soma das taxas, líquido = total − taxas e a taxa média em bps (0 quando o total é 0).
 * Sem pagamentos (clube, cortesia): Pix como preenchimento.
 */
export function closedComandaColumns(totalCents: number, payments: { method: PaymentMethodValue; amountCents: number; feeCents: number }[]): LegacyPaymentColumns {
  assertNonNegativeInt(totalCents, "totalCents");
  let main: { method: PaymentMethodValue; amountCents: number } | null = null;
  let feeCents = 0;
  for (const p of payments) {
    if (!PAYMENT_METHODS.includes(p.method)) throw new Error(`Forma de pagamento inválida: ${p.method}`);
    assertNonNegativeInt(p.amountCents, "amountCents");
    assertNonNegativeInt(p.feeCents, "feeCents");
    if (!main || p.amountCents > main.amountCents) main = p;
    feeCents += p.feeCents;
  }
  const paid = payments.reduce((sum, p) => sum + p.amountCents, 0);
  if (payments.length > 0 && paid !== totalCents) throw new Error(`Os pagamentos (${paid}) não fecham com o total (${totalCents})`);
  return {
    paymentMethod: main?.method ?? "PIX",
    feeBps: totalCents === 0 ? 0 : Math.round((feeCents * 10_000) / totalCents),
    feeCents,
    netCents: totalCents - feeCents,
  };
}

/** Quanto falta (positivo) ou sobra (negativo) para os pagamentos cobrirem o total. Valores vazios contam 0. */
export function remainingCents(totalCents: number, amounts: (number | null)[]): number {
  assertNonNegativeInt(totalCents, "totalCents");
  return totalCents - amounts.reduce<number>((sum, a) => sum + (a ?? 0), 0);
}

export type ClubOfferInput = { cutsIncluded: number; cutsUsed: number; cycleStartKey: string; dueKey: string };

/** O que a comanda mostra sobre o clube: null = cliente não é assinante (o botão nem aparece). */
export type ClubOffer = { eligible: true; label: string } | { eligible: false; reason: string };

/**
 * Oferta do clube para a comanda de hoje. Assinante com corte disponível no ciclo de hoje e sem
 * produto na comanda → "Corte 1 de 2". Senão, o motivo (o servidor confere de novo ao finalizar).
 */
export function clubOffer(sub: ClubOfferInput | null, todayKey: string, hasProduct: boolean): ClubOffer | null {
  if (!sub) return null;
  assertNonNegativeInt(sub.cutsIncluded, "cutsIncluded");
  assertNonNegativeInt(sub.cutsUsed, "cutsUsed");
  if (todayKey > sub.dueKey) return { eligible: false, reason: "Mensalidade do clube atrasada" };
  if (todayKey < sub.cycleStartKey) return { eligible: false, reason: "O ciclo do clube ainda não começou" };
  if (sub.cutsUsed >= sub.cutsIncluded) return { eligible: false, reason: `Já usou os ${sub.cutsIncluded} cortes do ciclo` };
  if (hasProduct) return { eligible: false, reason: "Produto não entra no clube" };
  return { eligible: true, label: `Corte ${sub.cutsUsed + 1} de ${sub.cutsIncluded}` };
}
