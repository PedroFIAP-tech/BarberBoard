// Semana de trabalho de um barbeiro (puro): faixas por dia da semana, em minutos desde 00:00.
// A validação de cada dia é a de availability.validateWorkRanges; aqui só junta a semana.

import { fromMinutes, validateWorkRanges, type MinuteRange } from "./availability";

/** 0 = domingo … 6 = sábado. */
export const WEEKDAY_NAMES = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;

/** Ordem da tela: a semana da barbearia começa na terça; domingo e segunda no fim. */
export const WEEK_ORDER = [2, 3, 4, 5, 6, 0, 1] as const;

export type WorkDay = { weekday: number; ranges: MinuteRange[] };

/** Erros da semana em pt-BR, com o nome do dia (vazio = ok). */
export function validateWeek(days: WorkDay[]): string[] {
  const errors: string[] = [];
  const seen = new Set<number>();
  for (const day of days) {
    if (!Number.isInteger(day.weekday) || day.weekday < 0 || day.weekday > 6) {
      errors.push(`Dia da semana inválido: ${day.weekday}`);
      continue;
    }
    if (seen.has(day.weekday)) errors.push(`${WEEKDAY_NAMES[day.weekday]} aparece duas vezes`);
    seen.add(day.weekday);
    for (const e of validateWorkRanges(day.ranges)) errors.push(`${WEEKDAY_NAMES[day.weekday]}: ${e.charAt(0).toLowerCase()}${e.slice(1)}`);
  }
  return errors;
}

/** "09:00 às 12:00 e 13:00 às 19:00"; sem faixa: "Fechado". */
export function rangesSummary(ranges: MinuteRange[]): string {
  if (ranges.length === 0) return "Fechado";
  const parts = [...ranges].sort((a, b) => a.start - b.start).map((r) => `${fromMinutes(r.start)} às ${fromMinutes(r.end)}`);
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)}`;
}

/** Copia as faixas de um dia para os outros dias pedidos (cópias novas, sem dividir objetos). */
export function copyDay(days: WorkDay[], fromWeekday: number, toWeekdays: number[]): WorkDay[] {
  const source = days.find((d) => d.weekday === fromWeekday)?.ranges ?? [];
  const targets = new Set(toWeekdays.filter((w) => w !== fromWeekday));
  return days.map((d) => (targets.has(d.weekday) ? { weekday: d.weekday, ranges: source.map((r) => ({ ...r })) } : d));
}
