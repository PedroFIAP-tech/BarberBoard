// Visão Mês do desktop (puro): os dias do calendário (com os de fora do mês que completam as semanas),
// os atendimentos de cada dia em ordem e o motivo do dia fechado.

import { shiftDayKey } from "@/lib/dates";
import { blockLabel, eventRows, type GridColumnInput, type GridEvent } from "./agenda-grid";
import { freeGaps } from "./availability";
import { monthWeeks } from "./month-load";

/** Quantos atendimentos cabem no dia; o resto vira "Ver mais (+N)". */
export const MAX_CHIPS = 3;

export type MonthDay = { dayKey: string; inMonth: boolean };

/** Dias do calendário, de domingo a sábado, em semanas completas: 28, 35 ou 42 dias. */
export function monthDays(monthKey: string): MonthDay[] {
  const weeks = monthWeeks(monthKey);
  const first = `${monthKey}-01`;
  const offset = weeks[0].indexOf(first);
  return Array.from({ length: weeks.length * 7 }, (_, i) => {
    const dayKey = shiftDayKey(first, i - offset);
    return { dayKey, inMonth: dayKey.startsWith(monthKey) };
  });
}

/** Atendimentos de um dia juntando os barbeiros, por hora; `more` = quantos ficaram de fora. */
export function dayChips(inputs: Pick<GridColumnInput, "bookings" | "walkIns">[], max = MAX_CHIPS): { chips: GridEvent[]; more: number } {
  const all = inputs
    .flatMap(eventRows)
    .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin || a.row.barberId.localeCompare(b.row.barberId));
  return { chips: all.slice(0, max).map((e) => ({ ...e, lane: 0, lanes: 1 })), more: Math.max(0, all.length - max) };
}

/** Motivo do dia em que ninguém atende (sem expediente, ou todo coberto por folga/bloqueio); null = aberto. */
export function closedReason(inputs: Pick<GridColumnInput, "workRanges" | "closedLabel" | "blocks">[]): string | null {
  if (inputs.length === 0) return null;
  const open = inputs.some((i) => freeGaps(i.workRanges, i.blocks.map((b) => ({ start: b.startMin, end: b.endMin }))).length > 0);
  if (open) return null;
  const worked = inputs.find((i) => i.workRanges.length > 0 && i.blocks.length > 0);
  return worked ? blockLabel(worked.blocks[0]) : inputs[0].closedLabel;
}
