// Despesas fixas (puro): em que dia de cada mês a despesa recorrente cai e quais meses ainda
// precisam ser gerados. Datas como dia de calendário "aaaa-mm-dd" e meses como "aaaa-mm".

import { isValidDayKey, isValidMonthKey, shiftMonthKey } from "@/lib/dates";

/** Quantos meses para trás, no máximo, uma geração recupera (proteção contra laço longo). */
export const MAX_CATCH_UP_MONTHS = 24;

function lastDayOfMonth(monthKey: string): number {
  const [y, m] = monthKey.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/**
 * Dia em que a despesa de `dayOfMonth` cai no mês: o próprio dia, ou o último dia do mês quando ele
 * não existe (31 em mês de 30 → 30; 30 em fevereiro → 28 ou 29).
 */
export function recurringDayInMonth(dayOfMonth: number, monthKey: string): string {
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
    throw new Error(`dayOfMonth deve ser um inteiro de 1 a 31 (recebido: ${dayOfMonth})`);
  }
  if (!isValidMonthKey(monthKey)) throw new Error(`Mês inválido: ${monthKey}`);
  const day = Math.min(dayOfMonth, lastDayOfMonth(monthKey));
  return `${monthKey}-${String(day).padStart(2, "0")}`;
}

export type RecurringSpec = { dayOfMonth: number; startsOnKey: string };

/**
 * Datas que faltam gerar de uma despesa fixa, do mês em que ela começa até `upToMonthKey`
 * (inclusive), sem os meses que já têm despesa dela (`monthsWithExpense`). Um mês só entra se o dia
 * dele não for antes do início (`startsOnKey`). No máximo MAX_CATCH_UP_MONTHS meses para trás.
 */
export function recurringDatesToGenerate(spec: RecurringSpec, upToMonthKey: string, monthsWithExpense: Iterable<string> = []): string[] {
  if (!isValidDayKey(spec.startsOnKey)) throw new Error(`Início inválido: ${spec.startsOnKey}`);
  if (!isValidMonthKey(upToMonthKey)) throw new Error(`Mês inválido: ${upToMonthKey}`);
  const done = new Set(monthsWithExpense);
  const firstAllowed = shiftMonthKey(upToMonthKey, -(MAX_CATCH_UP_MONTHS - 1));
  const startMonth = spec.startsOnKey.slice(0, 7);
  const dates: string[] = [];
  for (let month = startMonth > firstAllowed ? startMonth : firstAllowed; month <= upToMonthKey; month = shiftMonthKey(month, 1)) {
    if (done.has(month)) continue;
    const date = recurringDayInMonth(spec.dayOfMonth, month);
    if (date >= spec.startsOnKey) dates.push(date);
  }
  return dates;
}
