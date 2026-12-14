// Lotação dos dias (puro): para o mini calendário e a visão Mês. Um dia é "fechado" (ninguém atende),
// "lotado" (não cabe nem o serviço mais curto), "quase cheio" (70% ou mais dos minutos abertos
// ocupados) ou "com vaga". A tela nunca depende só da cor: cada nível tem nome e marca própria.

import { attendedMinutes, freeGaps, freeSlots, type MinuteRange } from "./availability";
import { shiftDayKey, weekdayOfDayKey } from "@/lib/dates";

export type LoadLevel = "vaga" | "quase" | "lotado" | "fechado";

export const LOAD_LABELS: Record<LoadLevel, string> = {
  vaga: "Com vaga",
  quase: "Quase cheio",
  lotado: "Lotado",
  fechado: "Fechado",
};

/** A partir desta fração dos minutos abertos ocupados, o dia está "quase cheio". */
export const NEAR_FULL_RATIO = 0.7;

export type BarberDayLoadInput = {
  workRanges: MinuteRange[];
  /** Folgas e bloqueios (inclusive os da barbearia toda). */
  blocks: MinuteRange[];
  /** Agendamentos que ocupam a agenda (marcado, em atendimento, atendido). */
  bookings: MinuteRange[];
};

export type DayLoad = { level: LoadLevel; openMin: number; bookedMin: number };

/**
 * Lotação de um dia somando os barbeiros mostrados. `notBeforeMin` (hoje) descarta o que já passou
 * na pergunta "ainda cabe alguém?".
 */
export function dayLoad(input: { barbers: BarberDayLoadInput[]; shortestServiceMin: number | null; stepMin?: number; notBeforeMin?: number }): DayLoad {
  const stepMin = input.stepMin ?? 15;
  let openMin = 0;
  let bookedMin = 0;
  let fits = false;
  for (const b of input.barbers) {
    const open = freeGaps(b.workRanges, b.blocks);
    const minutes = open.reduce((sum, r) => sum + (r.end - r.start), 0);
    if (minutes === 0) continue;
    openMin += minutes;
    bookedMin += attendedMinutes(open, b.bookings);
    if (!fits) {
      const slots = freeSlots({
        workRanges: b.workRanges,
        busy: [...b.blocks, ...b.bookings],
        durationMin: Math.max(1, input.shortestServiceMin ?? stepMin),
        stepMin,
        notBeforeMin: input.notBeforeMin,
      });
      fits = slots.length > 0;
    }
  }
  if (openMin === 0) return { level: "fechado", openMin, bookedMin };
  if (!fits) return { level: "lotado", openMin, bookedMin };
  if (bookedMin >= openMin * NEAR_FULL_RATIO) return { level: "quase", openMin, bookedMin };
  return { level: "vaga", openMin, bookedMin };
}

/** Semanas do mês para o calendário, de domingo a sábado; null nos dias de fora do mês. */
export function monthWeeks(monthKey: string): (string | null)[][] {
  const first = `${monthKey}-01`;
  const weeks: (string | null)[][] = [];
  let week: (string | null)[] = Array.from({ length: weekdayOfDayKey(first) }, () => null);
  for (let day = first; day.startsWith(monthKey); day = shiftDayKey(day, 1)) {
    week.push(day);
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
  }
  if (week.length > 0) weeks.push([...week, ...Array.from({ length: 7 - week.length }, () => null)]);
  return weeks;
}
