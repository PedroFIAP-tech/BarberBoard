// Regras do calendário (components/calendar/date-picker.tsx), puras: limites, dias desabilitados e o
// motivo, teclado e texto de cada dia. Dias "aaaa-mm-dd" e meses "aaaa-mm" se comparam como texto.

import { formatDayShortBR, monthKeyOf, shiftDayKey, shiftMonthKey, weekdayOfDayKey } from "@/lib/dates";
import { LOAD_LABELS, type LoadLevel } from "./month-load";
import { addMonthsToDayKey } from "./subscription";

/**
 * Marca de um dia. Barbeiro: a lotação da Agenda. Cliente: "livre" (tem horário), "sem-horario"
 * (aberto, mas sem horário livre) ou "fechado".
 */
export type DayMark = LoadLevel | "livre" | "sem-horario";
export type DayMarks = Record<string, DayMark>;

/** Limites inclusivos; sem limite = aberto daquele lado. Servem para dias e para meses. */
export type Limits = { min?: string; max?: string };
export type DayRules = Limits & {
  marks?: DayMarks;
  /** Dia fechado não pode ser escolhido (agendar, bloquear). Nas telas de consulta ele só é marcado. */
  disableClosed?: boolean;
};

export type DisabledReason = "antes" | "depois" | "fechado" | "sem-horario";

/** Por que o dia não pode ser escolhido (null = pode). */
export function disabledReason(day: string, rules: DayRules): DisabledReason | null {
  if (rules.min && day < rules.min) return "antes";
  if (rules.max && day > rules.max) return "depois";
  const mark = rules.marks?.[day];
  if (mark === "sem-horario") return "sem-horario";
  if (mark === "fechado" && rules.disableClosed) return "fechado";
  return null;
}

export const withinLimits = (key: string, { min, max }: Limits) => (!min || key >= min) && (!max || key <= max);

/** O dia (ou mês) mais perto que está dentro dos limites. */
export function clampKey(key: string, { min, max }: Limits): string {
  if (min && key < min) return min;
  if (max && key > max) return max;
  return key;
}

/** Limites de dia vistos como limites de mês. */
export const monthLimits = ({ min, max }: Limits): Limits => ({ min: min && monthKeyOf(min), max: max && monthKeyOf(max) });

/** O mesmo dia `delta` meses depois (ou o último do mês), dentro dos limites. */
export const shiftMonthOfDay = (day: string, delta: number, limits: Limits) => clampKey(addMonthsToDayKey(day, delta), limits);

/**
 * Teclado no calendário de dias: setas andam 1 dia ou 1 semana, Home/End vão ao domingo/sábado e
 * PageUp/PageDown mudam de mês. Nunca sai dos limites. null = tecla que o calendário não usa.
 */
export function moveDay(day: string, key: string, limits: Limits): string | null {
  const weekday = weekdayOfDayKey(day);
  switch (key) {
    case "ArrowLeft":
      return clampKey(shiftDayKey(day, -1), limits);
    case "ArrowRight":
      return clampKey(shiftDayKey(day, 1), limits);
    case "ArrowUp":
      return clampKey(shiftDayKey(day, -7), limits);
    case "ArrowDown":
      return clampKey(shiftDayKey(day, 7), limits);
    case "Home":
      return clampKey(shiftDayKey(day, -weekday), limits);
    case "End":
      return clampKey(shiftDayKey(day, 6 - weekday), limits);
    case "PageUp":
      return shiftMonthOfDay(day, -1, limits);
    case "PageDown":
      return shiftMonthOfDay(day, 1, limits);
    default:
      return null;
  }
}

/** Colunas da grade de meses. */
export const MONTH_COLUMNS = 3;

/** Teclado no calendário de meses (3 colunas): setas, Home/End (janeiro/dezembro), PageUp/PageDown (ano). */
export function moveMonth(month: string, key: string, limits: Limits): string | null {
  const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -MONTH_COLUMNS, ArrowDown: MONTH_COLUMNS, PageUp: -12, PageDown: 12 };
  if (key in step) return clampKey(shiftMonthKey(month, step[key]), limits);
  if (key === "Home") return clampKey(`${month.slice(0, 4)}-01`, limits);
  if (key === "End") return clampKey(`${month.slice(0, 4)}-12`, limits);
  return null;
}

/** Os 12 meses do ano ("2026" → "2026-01" … "2026-12"). */
export const monthsOfYear = (year: string) => Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, "0")}`);

const REASON_TEXT: Record<DisabledReason, string> = {
  antes: "indisponível",
  depois: "indisponível",
  fechado: "fechado",
  "sem-horario": "sem horário livre",
};

/** Texto do dia para o leitor de tela: "Hoje, ter 15 de dez: com vaga". */
export function dayText(day: string, today: string, mark: DayMark | undefined, reason: DisabledReason | null): string {
  let state = reason ? REASON_TEXT[reason] : null;
  if (!state && mark === "livre") state = "tem horário livre";
  if (!state && mark && mark in LOAD_LABELS) state = LOAD_LABELS[mark as LoadLevel].toLowerCase();
  return `${day === today ? "Hoje, " : ""}${formatDayShortBR(day)}${state ? `: ${state}` : ""}`;
}

/** Marcas do Agendar: dia fechado, aberto sem horário livre ou com horário livre. */
export function bookingMarks(days: { dayKey: string; open: boolean }[], freeDays: ReadonlySet<string>): DayMarks {
  return Object.fromEntries(days.map((d) => [d.dayKey, !d.open ? "fechado" : freeDays.has(d.dayKey) ? "livre" : "sem-horario"]));
}
