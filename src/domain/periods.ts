// Períodos dos Números (puro): dia, semana, mês e ano de calendário em Brasília, o período de
// comparação, a navegação para trás e para a frente e os textos de cada um.
//
// - Tudo em "aaaa-mm-dd" (dia de calendário em Brasília); o servidor converte para instantes.
// - Semana de segunda a domingo.
// - Comparação: dia → o mesmo dia da semana anterior (terça com terça; a barbearia fecha na
//   segunda, então "ontem" quase nunca é comparável); semana, mês e ano → o anterior.

import { formatMonthLongBR, isValidDayKey, shiftDayKey, shiftMonthKey, weekdayOfDayKey } from "@/lib/dates";

export type PeriodKind = "dia" | "semana" | "mes" | "ano";

export const PERIOD_KINDS: readonly { kind: PeriodKind; label: string }[] = [
  { kind: "dia", label: "Dia" },
  { kind: "semana", label: "Semana" },
  { kind: "mes", label: "Mês" },
  { kind: "ano", label: "Ano" },
];

export type Period = {
  kind: PeriodKind;
  /** Primeiro dia (inclusive). */
  start: string;
  /** Último dia (inclusive). */
  end: string;
};

const WEEKDAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const MONTH_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

export const isPeriodKind = (value: unknown): value is PeriodKind =>
  value === "dia" || value === "semana" || value === "mes" || value === "ano";

function assertDayKey(value: string, name: string) {
  if (!isValidDayKey(value)) throw new Error(`${name} deve ser um dia "aaaa-mm-dd" válido (recebido: ${value})`);
}

/** Último dia do mês "aaaa-mm". */
export function lastDayOfMonth(monthKey: string): string {
  return shiftDayKey(`${shiftMonthKey(monthKey, 1)}-01`, -1);
}

/** O período do tipo `kind` que contém o dia `anchor`. */
export function periodOf(kind: PeriodKind, anchor: string): Period {
  if (!isPeriodKind(kind)) throw new Error(`Período desconhecido: ${String(kind)}`);
  assertDayKey(anchor, "anchor");
  switch (kind) {
    case "dia":
      return { kind, start: anchor, end: anchor };
    case "semana": {
      const start = shiftDayKey(anchor, -((weekdayOfDayKey(anchor) + 6) % 7)); // segunda
      return { kind, start, end: shiftDayKey(start, 6) };
    }
    case "mes": {
      const month = anchor.slice(0, 7);
      return { kind, start: `${month}-01`, end: lastDayOfMonth(month) };
    }
    case "ano": {
      const year = anchor.slice(0, 4);
      return { kind, start: `${year}-01-01`, end: `${year}-12-31` };
    }
  }
}

/** Período vizinho (passo = -1 anterior, +1 seguinte) do mesmo tipo, para a navegação. */
export function shiftPeriod(period: Period, step: number): Period {
  if (!Number.isInteger(step)) throw new Error(`step deve ser inteiro (recebido: ${step})`);
  switch (period.kind) {
    case "dia":
      return periodOf("dia", shiftDayKey(period.start, step));
    case "semana":
      return periodOf("semana", shiftDayKey(period.start, 7 * step));
    case "mes":
      return periodOf("mes", `${shiftMonthKey(period.start.slice(0, 7), step)}-01`);
    case "ano":
      return periodOf("ano", `${Number(period.start.slice(0, 4)) + step}-01-01`);
  }
}

/** Período de comparação: dia → mesmo dia da semana anterior; os demais → o anterior. */
export function comparisonPeriod(period: Period): Period {
  return period.kind === "dia" ? periodOf("dia", shiftDayKey(period.start, -7)) : shiftPeriod(period, -1);
}

/**
 * Trecho do período de comparação. Com o período em andamento (contém hoje), compara com os
 * MESMOS dias do anterior (1 a 12 de novembro contra 1 a 12 de dezembro), senão o mês corrente
 * sempre pareceria pior; `partial` = true nesse caso. Dia: sempre o dia inteiro.
 */
export function comparisonRange(period: Period, today: string): Period & { partial: boolean } {
  const prev = comparisonPeriod(period);
  if (period.kind === "dia" || !isCurrentPeriod(period, today)) return { ...prev, partial: false };
  let end: string;
  if (period.kind === "semana") {
    end = shiftDayKey(prev.start, daysOf({ start: period.start, end: today }).length - 1);
  } else if (period.kind === "mes") {
    const day = Math.min(Number(today.slice(8, 10)), Number(prev.end.slice(8, 10)));
    end = `${prev.start.slice(0, 7)}-${String(day).padStart(2, "0")}`;
  } else {
    const monthEnd = lastDayOfMonth(`${prev.start.slice(0, 4)}-${today.slice(5, 7)}`);
    const day = Math.min(Number(today.slice(8, 10)), Number(monthEnd.slice(8, 10)));
    end = `${monthEnd.slice(0, 7)}-${String(day).padStart(2, "0")}`;
  }
  return { ...prev, end, partial: end < prev.end };
}

/**
 * Período pedido pela URL (?periodo=&data=). Tipo inválido → mês; dia inválido ou futuro → hoje.
 */
export function periodFromParams(params: { periodo?: unknown; data?: unknown }, today: string): Period {
  assertDayKey(today, "today");
  const kind = isPeriodKind(params.periodo) ? params.periodo : "mes";
  const anchor = isValidDayKey(params.data) && params.data <= today ? params.data : today;
  return periodOf(kind, anchor);
}

/** O período contém hoje (está em andamento)? */
export const isCurrentPeriod = (period: Period, today: string) => period.start <= today && today <= period.end;

/** Há período seguinte que já começou? (sem navegar para o futuro) */
export const hasNextPeriod = (period: Period, today: string) => shiftPeriod(period, 1).start <= today;

/** Os dias do período, em ordem. */
export function daysOf(period: Pick<Period, "start" | "end">): string[] {
  assertDayKey(period.start, "start");
  assertDayKey(period.end, "end");
  const days: string[] = [];
  for (let d = period.start; d <= period.end; d = shiftDayKey(d, 1)) days.push(d);
  return days;
}

/** Meses ("aaaa-mm") de `from` até `to`, inclusive. */
export function monthsBetween(from: string, to: string): string[] {
  const months: string[] = [];
  for (let m = from; m <= to; m = shiftMonthKey(m, 1)) months.push(m);
  return months;
}

/** "dezembro" (com o ano quando não é o ano de hoje: "dezembro de 2025"). */
export function monthName(monthKey: string, today?: string): string {
  const long = formatMonthLongBR(monthKey); // "dezembro de 2026"
  return today && today.slice(0, 4) === monthKey.slice(0, 4) ? long.replace(/ de \d{4}$/, "") : long;
}

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "11 de dez" */
function dayMonth(dayKey: string): string {
  return `${Number(dayKey.slice(8, 10))} de ${MONTH_SHORT[Number(dayKey.slice(5, 7)) - 1]}`;
}

/** "7 a 13 de dez" · "29 de nov a 5 de dez" · "29 de dez de 2025 a 4 de jan de 2026" */
function weekRange(period: Period): string {
  const [s, e] = [period.start, period.end];
  if (s.slice(0, 4) !== e.slice(0, 4)) return `${dayMonth(s)} de ${s.slice(0, 4)} a ${dayMonth(e)} de ${e.slice(0, 4)}`;
  if (s.slice(0, 7) !== e.slice(0, 7)) return `${dayMonth(s)} a ${dayMonth(e)}`;
  return `${Number(s.slice(8, 10))} a ${dayMonth(e)}`;
}

/** "sex, 11 de dez" */
function dayLabel(dayKey: string): string {
  return `${WEEKDAY_NAMES[weekdayOfDayKey(dayKey)].slice(0, 3)}, ${dayMonth(dayKey)}`;
}

/** Rótulo curto do período (no seletor): "Hoje, sáb, 12 de dez", "7 a 13 de dez", "Dezembro de 2026", "2026". */
export function periodLabel(period: Period, today: string): string {
  switch (period.kind) {
    case "dia":
      return period.start === today ? `Hoje, ${dayLabel(period.start)}` : capitalize(dayLabel(period.start));
    case "semana":
      return isCurrentPeriod(period, today) ? `Esta semana, ${weekRange(period)}` : capitalize(weekRange(period));
    case "mes":
      return capitalize(formatMonthLongBR(period.start.slice(0, 7)));
    case "ano":
      return period.start.slice(0, 4);
  }
}

/** Legenda do Total: "Entrou hoje", "Entrou em dezembro", "Entrou nesta semana", "Entrou em 2026". */
export function entrouLabel(period: Period, today: string): string {
  const current = isCurrentPeriod(period, today);
  switch (period.kind) {
    case "dia":
      return current ? "Entrou hoje" : `Entrou em ${dayLabel(period.start)}`;
    case "semana":
      return current ? "Entrou nesta semana" : `Entrou de ${weekRange(period)}`;
    case "mes":
      return `Entrou em ${monthName(period.start.slice(0, 7), today)}`;
    case "ano":
      return `Entrou em ${period.start.slice(0, 4)}`;
  }
}

/**
 * Com quem se compara: "que novembro", "que a terça passada", "que a semana anterior", "que 2025".
 * Com o período em andamento (comparação parcial): "que novembro até o dia 12",
 * "que a semana anterior até sábado", "que 2025 até 12 de dez".
 */
export function comparisonLabel(period: Period, today: string): string {
  const range = comparisonRange(period, today);
  if (range.partial) {
    if (period.kind === "mes") return `que ${monthName(range.start.slice(0, 7), today)} até o dia ${Number(range.end.slice(8, 10))}`;
    if (period.kind === "semana") return `que a semana anterior até ${WEEKDAY_NAMES[weekdayOfDayKey(range.end)]}`;
    if (period.kind === "ano") return `que ${range.start.slice(0, 4)} até ${dayMonth(range.end)}`;
  }
  switch (period.kind) {
    case "dia": {
      const w = weekdayOfDayKey(period.start);
      const masculine = w === 0 || w === 6; // o domingo, o sábado
      return `que ${masculine ? "o" : "a"} ${WEEKDAY_NAMES[w]} ${masculine ? "passado" : "passada"}`;
    }
    case "semana":
      return "que a semana anterior";
    case "mes":
      return `que ${monthName(comparisonPeriod(period).start.slice(0, 7), today)}`;
    case "ano":
      return `que ${Number(period.start.slice(0, 4)) - 1}`;
  }
}

/** "24% a mais que novembro" · "8% a menos que a semana anterior" · "o mesmo que 2025". null sem base. */
export function changeText(percent: number | null, comparison: string): string | null {
  if (percent === null) return null;
  if (percent === 0) return `o mesmo ${comparison}`;
  return `${Math.abs(percent)}% a ${percent > 0 ? "mais" : "menos"} ${comparison}`;
}

/** Trecho do nome do arquivo exportado: "2026-12-12", "semana-2026-12-07", "2026-12", "2026". */
export function periodFileKey(period: Period): string {
  switch (period.kind) {
    case "dia":
      return period.start;
    case "semana":
      return `semana-${period.start}`;
    case "mes":
      return period.start.slice(0, 7);
    case "ano":
      return period.start.slice(0, 4);
  }
}

// ─── Dias da semana em texto (Metas: "Terça a sábado") ─────────────────────────

/** "Terça a sábado" (sequência de 3 ou mais, de segunda a domingo) · "Terça, quinta e sábado" · "Nenhum dia". */
export function describeWeekdays(weekdays: number[]): string {
  for (const w of weekdays) {
    if (!Number.isInteger(w) || w < 0 || w > 6) throw new Error(`Dia da semana deve ser de 0 a 6 (recebido: ${w})`);
  }
  // Ordem de segunda (0) a domingo (6).
  const order = [...new Set(weekdays)].map((w) => (w + 6) % 7).sort((a, b) => a - b);
  if (order.length === 0) return "Nenhum dia";
  const name = (i: number) => WEEKDAY_NAMES[(i + 1) % 7];
  const contiguous = order.every((v, i) => i === 0 || v === order[i - 1] + 1);
  if (order.length >= 3 && contiguous) return capitalize(`${name(order[0])} a ${name(order[order.length - 1])}`);
  const names = order.map(name);
  const text = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
  return capitalize(text);
}

/** "25/12" */
const ddmm = (dayKey: string) => `${dayKey.slice(8, 10)}/${dayKey.slice(5, 7)}`;

/**
 * Como os dias de trabalho do mês foram contados:
 * "Terça a sábado em dezembro (23 dias), menos a folga de 25/12."
 */
export function workDaysExplanation(input: { monthKey: string; openWeekdays: number[]; offDays: string[]; today?: string }): string {
  const open = new Set(input.openWeekdays);
  const last = lastDayOfMonth(input.monthKey);
  const inOpen = daysOf({ start: `${input.monthKey}-01`, end: last }).filter((d) => open.has(weekdayOfDayKey(d)));
  const off = [...new Set(input.offDays)].filter((d) => inOpen.includes(d)).sort();
  if (inOpen.length === 0) return "Nenhum dia de atendimento cadastrado nos horários.";
  const base = `${describeWeekdays(input.openWeekdays)} em ${monthName(input.monthKey, input.today)} (${inOpen.length} ${inOpen.length === 1 ? "dia" : "dias"})`;
  if (off.length === 0) return `${base}.`;
  const list = off.length === 1 ? off.map(ddmm)[0] : `${off.slice(0, -1).map(ddmm).join(", ")} e ${ddmm(off[off.length - 1])}`;
  return `${base}, menos ${off.length === 1 ? "a folga de" : "as folgas de"} ${list}.`;
}
