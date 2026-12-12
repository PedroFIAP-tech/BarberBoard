// Regras da visão do cliente (puro): "aberto agora", horários da semana, faixa de dias do Agendar,
// horários agrupados por período, quem pode remarcar/cancelar e a divisão próximos/anteriores.
// Minutos sempre desde 00:00 do dia em Brasília (como em domain/availability).

import { fromMinutes, type MinuteRange } from "./availability";
import { shiftDayKey, weekdayOfDayKey } from "@/lib/dates";

export const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"] as const;
export const WEEKDAY_LONG = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"] as const;
/** Ordem de exibição da semana (segunda primeiro, como no balcão). */
export const WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

/** Junta intervalos sobrepostos ou encostados (ex.: faixas dos dois barbeiros), em ordem. */
export function unionRanges(ranges: MinuteRange[]): MinuteRange[] {
  const sorted = ranges.filter((r) => r.end > r.start).sort((a, b) => a.start - b.start || a.end - b.end);
  const out: MinuteRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ start: r.start, end: r.end });
  }
  return out;
}

/** "09:00–12:00 e 13:00–19:00"; vazio = "Fechado". */
export function formatRanges(ranges: MinuteRange[]): string {
  const merged = unionRanges(ranges);
  if (merged.length === 0) return "Fechado";
  const parts = merged.map((r) => `${fromMinutes(r.start)}–${fromMinutes(r.end)}`);
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} e ${parts[parts.length - 1]}`;
}

/** Dias da semana em que atende, em texto: [2,3,4,5,6] → "ter a sáb"; [2,4] → "ter e qui". */
export function formatWeekdays(weekdays: number[]): string {
  const set = new Set(weekdays);
  const ordered = WEEK_ORDER.filter((d) => set.has(d));
  if (ordered.length === 0) return "sem horários";
  const short = (d: number) => WEEKDAY_SHORT[d].toLowerCase();
  // Sequência contínua na ordem de exibição (seg..dom) vira "de a b".
  const idx = ordered.map((d) => WEEK_ORDER.indexOf(d as (typeof WEEK_ORDER)[number]));
  const contiguous = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  if (ordered.length >= 3 && contiguous) return `${short(ordered[0])} a ${short(ordered[ordered.length - 1])}`;
  const names = ordered.map(short);
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;
}

export type OpenDay = { dayKey: string; ranges: MinuteRange[] };

export type OpenStatus =
  | { open: true; untilMin: number }
  | { open: false; next: { dayOffset: number; dayKey: string; startMin: number } | null };

/**
 * A barbearia está aberta agora? `days[0]` é hoje, os seguintes são os próximos dias em ordem,
 * cada um com as faixas em que alguém atende (já sem folgas e bloqueios). Aberto = agora dentro de
 * uma faixa de hoje (até o fim dela). Fechado = o próximo início, hoje mais tarde ou num dia seguinte.
 */
export function shopOpenStatus(days: OpenDay[], nowMin: number): OpenStatus {
  const today = unionRanges(days[0]?.ranges ?? []);
  const current = today.find((r) => nowMin >= r.start && nowMin < r.end);
  if (current) return { open: true, untilMin: current.end };
  for (const [dayOffset, day] of days.entries()) {
    const next = unionRanges(day.ranges).find((r) => dayOffset > 0 || r.start > nowMin);
    if (next) return { open: false, next: { dayOffset, dayKey: day.dayKey, startMin: next.start } };
  }
  return { open: false, next: null };
}

/** { title: "Aberto agora", detail: "até 19:00" } ou { title: "Fechado agora", detail: "abre ter 09:00" }. */
export function openStatusLabel(status: OpenStatus): { title: string; detail: string | null } {
  if (status.open) return { title: "Aberto agora", detail: `até ${fromMinutes(status.untilMin)}` };
  if (!status.next) return { title: "Fechado agora", detail: null };
  const { dayOffset, dayKey, startMin } = status.next;
  const when = dayOffset === 0 ? "hoje" : dayOffset === 1 ? "amanhã" : WEEKDAY_SHORT[weekdayOfDayKey(dayKey)].toLowerCase();
  return { title: "Fechado agora", detail: `abre ${when} ${fromMinutes(startMin)}` };
}

/** Dias que o cliente pode escolher: de hoje até `horizonDays - 1` dias à frente. */
export function bookingDayKeys(todayKey: string, horizonDays: number): string[] {
  const n = Math.max(1, Math.floor(horizonDays));
  return Array.from({ length: n }, (_, i) => shiftDayKey(todayKey, i));
}

/** O dia está dentro da faixa que o cliente pode agendar? */
export function isWithinHorizon(dayKey: string, todayKey: string, horizonDays: number): boolean {
  const keys = bookingDayKeys(todayKey, horizonDays);
  return dayKey >= keys[0] && dayKey <= keys[keys.length - 1];
}

export type SlotPeriod = { label: "Manhã" | "Tarde" | "Noite"; slots: number[] };

/** Agrupa inícios em Manhã (antes das 12:00), Tarde (12:00 a 17:59) e Noite (18:00 em diante). */
export function slotPeriods(starts: number[]): SlotPeriod[] {
  const periods: SlotPeriod[] = [
    { label: "Manhã", slots: [] },
    { label: "Tarde", slots: [] },
    { label: "Noite", slots: [] },
  ];
  for (const s of [...starts].sort((a, b) => a - b)) {
    periods[s < 12 * 60 ? 0 : s < 18 * 60 ? 1 : 2].slots.push(s);
  }
  return periods.filter((p) => p.slots.length > 0);
}

/** "16:00" → 960; qualquer outra coisa (inclusive "24:00") → null. */
export function parseHourParam(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Barbeiro do horário escolhido. Com barbeiro escolhido: ele, se estiver livre. "Tanto faz": o
 * preferido (o mostrado na tela) se ainda estiver livre, senão o primeiro livre na ordem recebida
 * (o servidor manda o menos ocupado primeiro). null = ninguém livre.
 */
export function resolveSlotBarber(
  perBarber: { barberId: string; slots: number[] }[],
  start: number,
  { anyBarber, preferredBarberId }: { anyBarber: boolean; preferredBarberId: string | null },
): string | null {
  const free = (id: string | null) => !!id && perBarber.some((b) => b.barberId === id && b.slots.includes(start));
  if (free(preferredBarberId)) return preferredBarberId;
  if (!anyBarber) return null;
  return perBarber.find((b) => b.slots.includes(start))?.barberId ?? null;
}

// ─── Agendamentos do cliente ─────────────────────────────────────────────────

export type BookingStatus = "SCHEDULED" | "IN_PROGRESS" | "DONE" | "NO_SHOW" | "CANCELLED";

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  SCHEDULED: "Agendado",
  IN_PROGRESS: "Em atendimento",
  DONE: "Atendido",
  NO_SHOW: "Não compareceu",
  CANCELLED: "Cancelado",
};

/** Remarcar e cancelar: só agendamento ainda marcado e antes de começar. */
export function canChangeBooking(booking: { status: BookingStatus; startsAt: Date }, now: Date): boolean {
  return booking.status === "SCHEDULED" && booking.startsAt.getTime() > now.getTime();
}

/**
 * Próximos (marcados ou em atendimento que ainda não terminaram), do mais cedo ao mais tarde, e
 * anteriores (o resto: já passou, cancelado, não veio, atendido), do mais recente ao mais antigo.
 */
export function splitBookings<T extends { status: BookingStatus; startsAt: Date; endsAt: Date }>(
  bookings: T[],
  now: Date,
): { upcoming: T[]; previous: T[] } {
  const isUpcoming = (b: T) => (b.status === "SCHEDULED" || b.status === "IN_PROGRESS") && b.endsAt.getTime() > now.getTime();
  return {
    upcoming: bookings.filter(isUpcoming).sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime()),
    previous: bookings.filter((b) => !isUpcoming(b)).sort((a, b) => b.startsAt.getTime() - a.startsAt.getTime()),
  };
}
