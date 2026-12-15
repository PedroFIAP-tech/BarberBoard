// Clube de assinatura (puro): ciclo da mensalidade, situação do vencimento e cortes do ciclo.
// Datas sempre como dia de calendário "aaaa-mm-dd" (Brasília), sem Date.now.

import { isValidDayKey } from "@/lib/dates";

export type SubscriptionSituationKind = "OK" | "DUE_SOON" | "OVERDUE";

/** daysLeft: dias até o vencimento (0 = vence hoje; negativo = dias de atraso). */
export type SubscriptionSituation = { kind: SubscriptionSituationKind; daysLeft: number };

/** A partir de quantos dias antes do vencimento a mensalidade aparece como "vence em breve". */
export const DUE_SOON_DAYS = 3;

const DAY_MS = 86_400_000;

function assertDayKey(key: string, name: string) {
  if (!isValidDayKey(key)) throw new Error(`${name} deve ser um dia "aaaa-mm-dd" válido (recebido: ${key})`);
}

function assertNonNegativeInt(value: number, name: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} deve ser um inteiro >= 0 (recebido: ${value})`);
  }
}

function toUtc(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Dias de `from` até `to` (negativo se `to` for antes). */
function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

/**
 * Mesma data `n` meses depois (ou antes, com n negativo). Quando o dia não existe no mês de
 * destino, usa o último dia dele: 31/01 + 1 → 28/02 (ou 29/02 em ano bissexto).
 */
export function addMonthsToDayKey(dayKey: string, n: number): string {
  assertDayKey(dayKey, "dayKey");
  if (!Number.isInteger(n)) throw new Error(`n deve ser um inteiro (recebido: ${n})`);
  const [y, m, d] = dayKey.split("-").map(Number);
  const firstOfTarget = new Date(Date.UTC(y, m - 1 + n, 1));
  const lastDay = new Date(Date.UTC(firstOfTarget.getUTCFullYear(), firstOfTarget.getUTCMonth() + 1, 0)).getUTCDate();
  firstOfTarget.setUTCDate(Math.min(d, lastDay));
  return firstOfTarget.toISOString().slice(0, 10);
}

/** Situação da mensalidade: atrasada depois do vencimento, "vence em breve" de 0 a 3 dias antes, em dia acima disso. */
export function subscriptionSituation(dueDayKey: string, todayDayKey: string): SubscriptionSituation {
  assertDayKey(dueDayKey, "dueDayKey");
  assertDayKey(todayDayKey, "todayDayKey");
  const daysLeft = daysBetween(todayDayKey, dueDayKey);
  if (daysLeft < 0) return { kind: "OVERDUE", daysLeft };
  if (daysLeft <= DUE_SOON_DAYS) return { kind: "DUE_SOON", daysLeft };
  return { kind: "OK", daysLeft };
}

/** "Em dia", "Vence hoje", "Vence amanhã", "Vence em N dias" ou "Atrasado". */
export function situationLabel(situation: SubscriptionSituation, dueDayKey: string): string {
  assertDayKey(dueDayKey, "dueDayKey");
  switch (situation.kind) {
    case "OVERDUE":
      return "Atrasado";
    case "OK":
      return "Em dia";
    case "DUE_SOON":
      if (situation.daysLeft === 0) return "Vence hoje";
      if (situation.daysLeft === 1) return "Vence amanhã";
      return `Vence em ${situation.daysLeft} dias`;
  }
}

/**
 * Próximo ciclo depois de um pagamento. Primeira mensalidade ou paga atrasada: o ciclo começa no
 * dia do pagamento. Paga antes ou no vencimento: começa no vencimento atual (o assinante não perde
 * dias). Vencimento = início + 1 mês.
 */
export function nextCycle({
  currentDueDayKey,
  paidDayKey,
}: {
  currentDueDayKey: string | null;
  paidDayKey: string;
}): { cycleStart: string; dueDate: string } {
  assertDayKey(paidDayKey, "paidDayKey");
  if (currentDueDayKey !== null) assertDayKey(currentDueDayKey, "currentDueDayKey");
  const cycleStart = currentDueDayKey !== null && paidDayKey <= currentDueDayKey ? currentDueDayKey : paidDayKey;
  return { cycleStart, dueDate: addMonthsToDayKey(cycleStart, 1) };
}

/**
 * Dias que dá para informar como "Pago em": nunca no futuro. Renovação: desde o início do ciclo atual (que
 * pode estar no futuro se já pagou adiantado: aí só hoje). Assinatura nova: até 1 mês atrás.
 */
export function paymentDayLimits(cycleStartKey: string | null, todayKey: string): { min: string; max: string } {
  const min = cycleStartKey ?? addMonthsToDayKey(todayKey, -1);
  return { min: min < todayKey ? min : todayKey, max: todayKey };
}

/** Cortes que ainda restam no ciclo (nunca negativo). */
export function cutsLeft(cutsIncluded: number, cutsUsed: number): number {
  assertNonNegativeInt(cutsIncluded, "cutsIncluded");
  assertNonNegativeInt(cutsUsed, "cutsUsed");
  return Math.max(0, cutsIncluded - cutsUsed);
}

/**
 * Economia do assinante: cortes do plano a preço avulso menos o preço do plano.
 * savingsCents(8900, 2, 5000) → 1100. Pode dar negativo se o plano sair mais caro.
 */
export function savingsCents(planPriceCents: number, cutsIncluded: number, singleCutPriceCents: number): number {
  assertNonNegativeInt(planPriceCents, "planPriceCents");
  assertNonNegativeInt(cutsIncluded, "cutsIncluded");
  assertNonNegativeInt(singleCutPriceCents, "singleCutPriceCents");
  return cutsIncluded * singleCutPriceCents - planPriceCents;
}
