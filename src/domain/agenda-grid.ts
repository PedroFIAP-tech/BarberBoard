// Agenda em grade (puro): posiciona agendamentos e encaixes por horário numa coluna (um barbeiro num
// dia), lado a lado quando se sobrepõem, e calcula as faixas indisponíveis com o motivo escrito
// ("Fora do expediente", "Intervalo", "Fechado (segunda)", "Folga", "Bloqueado · Dentista").
// Tudo em minutos do dia (Brasília), como em availability.ts; a tela só converte minutos em pixels.

import type { AgendaBlockInput, AgendaBookingInput, AgendaWalkInInput, DayMoment } from "./agenda-day";
import { freeGaps, freeSlots, type MinuteRange } from "./availability";

/** Altura usada para o encaixe sem duração conhecida. */
export const WALK_IN_FALLBACK_MIN = 30;

/** Janela padrão da grade quando não há expediente nem agendamento (08:00–20:00). */
export const DEFAULT_WINDOW: MinuteRange = { start: 8 * 60, end: 20 * 60 };

export type GridEventRow = ({ type: "booking" } & AgendaBookingInput) | ({ type: "walkin" } & AgendaWalkInInput);

export type GridEvent = {
  row: GridEventRow;
  startMin: number;
  endMin: number;
  /** Raia (0..lanes-1) dentro do grupo de blocos que se sobrepõem. */
  lane: number;
  lanes: number;
};

export type BandKind = "off" | "break" | "closed" | "block" | "timeoff";

/** Trecho indisponível (hachurado na tela), com o motivo escrito. */
export type UnavailableBand = {
  startMin: number;
  endMin: number;
  kind: BandKind;
  label: string;
  /** Bloqueio pontual que pode ser removido na agenda ("Desbloquear"). */
  blockId: string | null;
};

export type GridColumnInput = {
  /** Faixas de trabalho do barbeiro no dia (vazio = não atende). */
  workRanges: MinuteRange[];
  /** Motivo quando não atende no dia (ex.: "Fechado (segunda)"). */
  closedLabel: string;
  blocks: AgendaBlockInput[];
  bookings: AgendaBookingInput[];
  walkIns: AgendaWalkInInput[];
};

export type GridColumn = {
  events: GridEvent[];
  unavailable: UnavailableBand[];
};

/** Motivo de um bloqueio ou folga, como aparece na grade e no aviso do arrastar. */
export function blockLabel(block: Pick<AgendaBlockInput, "kind" | "reason" | "barberId">): string {
  const reason = block.reason?.trim() || null;
  if (block.kind === "TIME_OFF") return reason ?? (block.barberId === null ? "Barbearia fechada" : "Folga");
  return reason ? `Bloqueado · ${reason}` : "Bloqueado";
}

/** Motivo do dia sem expediente: segunda é o dia em que a barbearia fecha. */
export function closedDayLabel(weekday: number): string {
  return weekday === 1 ? "Fechado (segunda)" : "Não atende neste dia";
}

const clip = (r: MinuteRange, w: MinuteRange): MinuteRange | null => {
  const start = Math.max(r.start, w.start);
  const end = Math.min(r.end, w.end);
  return end > start ? { start, end } : null;
};

/**
 * Janela da grade (horas cheias) que cobre o expediente e todos os blocos das colunas mostradas,
 * para as colunas ficarem alinhadas. Sem nada, 08:00–20:00.
 */
export function gridWindow(columns: Pick<GridColumnInput, "workRanges" | "bookings" | "walkIns">[]): MinuteRange {
  const starts: number[] = [];
  const ends: number[] = [];
  for (const c of columns) {
    for (const r of c.workRanges) {
      starts.push(r.start);
      ends.push(r.end);
    }
    for (const b of c.bookings) {
      if (b.status === "CANCELLED") continue;
      starts.push(b.startMin);
      ends.push(b.endMin);
    }
    for (const w of c.walkIns) {
      starts.push(w.startMin);
      ends.push(walkInEnd(w));
    }
  }
  if (starts.length === 0) return { ...DEFAULT_WINDOW };
  const start = Math.floor(Math.min(...starts) / 60) * 60;
  const end = Math.min(1440, Math.ceil(Math.max(...ends) / 60) * 60);
  return { start, end: Math.max(end, start + 60) };
}

const walkInEnd = (w: AgendaWalkInInput) => Math.min(1440, Math.max(w.endMin ?? w.startMin + WALK_IN_FALLBACK_MIN, w.startMin + 15));

/** Faixas indisponíveis dentro da janela: fora do expediente, intervalo, dia fechado e bloqueios. */
export function unavailableBands(input: Pick<GridColumnInput, "workRanges" | "closedLabel" | "blocks">, window: MinuteRange): UnavailableBand[] {
  const blocks: UnavailableBand[] = input.blocks
    .map((b) => ({ b, r: clip({ start: b.startMin, end: b.endMin }, window) }))
    .filter((x): x is { b: AgendaBlockInput; r: MinuteRange } => x.r !== null)
    .map(({ b, r }) => ({
      startMin: r.start,
      endMin: r.end,
      kind: b.kind === "TIME_OFF" ? ("timeoff" as const) : ("block" as const),
      label: blockLabel(b),
      blockId: b.kind === "BLOCK" ? b.id : null,
    }));
  const blocked = blocks.map((b) => ({ start: b.startMin, end: b.endMin }));

  // Fora do expediente: a janela menos as faixas de trabalho; o que fica entre duas faixas é intervalo.
  const work = [...input.workRanges].filter((r) => r.end > r.start).sort((a, b) => a.start - b.start);
  const off: { range: MinuteRange; kind: BandKind; label: string }[] = [];
  if (work.length === 0) {
    off.push({ range: window, kind: "closed", label: input.closedLabel });
  } else {
    const first = work[0].start;
    const last = work[work.length - 1].end;
    for (const gap of freeGaps([window], work.map((r) => ({ start: Math.max(0, r.start), end: Math.min(1440, r.end) })))) {
      const between = gap.start >= first && gap.end <= last;
      off.push({ range: gap, kind: between ? "break" : "off", label: between ? "Intervalo" : "Fora do expediente" });
    }
  }

  // Onde há bloqueio, vale o motivo do bloqueio (sem texto repetido por cima).
  const offBands: UnavailableBand[] = [];
  for (const o of off) {
    for (const piece of freeGaps([o.range], blocked)) {
      offBands.push({ startMin: piece.start, endMin: piece.end, kind: o.kind, label: o.label, blockId: null });
    }
  }
  return [...offBands, ...blocks].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
}

/** Distribui blocos que se sobrepõem em raias lado a lado (cada grupo conectado tem a sua contagem). */
export function assignLanes<T extends { startMin: number; endMin: number }>(items: T[]): (T & { lane: number; lanes: number })[] {
  const sorted = [...items].sort((a, b) => a.startMin - b.startMin || b.endMin - a.endMin);
  const out: (T & { lane: number; lanes: number })[] = [];
  let group: (T & { lane: number; lanes: number })[] = [];
  let laneEnds: number[] = [];
  let groupEnd = -1;
  const flush = () => {
    const lanes = laneEnds.length;
    for (const g of group) g.lanes = lanes;
    out.push(...group);
    group = [];
    laneEnds = [];
  };
  for (const item of sorted) {
    if (group.length > 0 && item.startMin >= groupEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= item.startMin);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.endMin);
    } else laneEnds[lane] = item.endMin;
    group.push({ ...item, lane, lanes: 0 });
    groupEnd = group.length === 1 ? item.endMin : Math.max(groupEnd, item.endMin);
  }
  if (group.length > 0) flush();
  return out;
}

/** O que aparece de uma agenda: agendamentos (menos os cancelados; "não veio" fica) e encaixes, com início e fim. */
export function eventRows(input: Pick<GridColumnInput, "bookings" | "walkIns">): { row: GridEventRow; startMin: number; endMin: number }[] {
  return [
    ...input.bookings.filter((b) => b.status !== "CANCELLED").map((b) => ({ row: { type: "booking" as const, ...b }, startMin: b.startMin, endMin: Math.max(b.endMin, b.startMin + 15) })),
    ...input.walkIns.map((w) => ({ row: { type: "walkin" as const, ...w }, startMin: w.startMin, endMin: walkInEnd(w) })),
  ];
}

/** Uma coluna da grade (um barbeiro num dia). */
export function buildGridColumn(input: GridColumnInput, window: MinuteRange): GridColumn {
  return { events: assignLanes(eventRows(input)), unavailable: unavailableBands(input, window) };
}

/** Posição da linha do agora (minuto do dia) quando o dia é hoje e o minuto cai dentro da janela. */
export function nowLineMin(moment: DayMoment, window: MinuteRange): number | null {
  if (moment.kind !== "today") return null;
  return moment.nowMin >= window.start && moment.nowMin <= window.end ? moment.nowMin : null;
}

/**
 * Horário vazio tocado na grade: arredonda para baixo no passo (14:37 → 14:30) e devolve o início se
 * o trecho de um passo estiver livre (sem bloco, sem faixa indisponível e, hoje, sem já ter passado).
 */
export function emptySlotAt(column: GridColumn, minute: number, moment: DayMoment, stepMin = 15): number | null {
  if (moment.kind === "past") return null;
  const start = Math.floor(minute / stepMin) * stepMin;
  const end = start + stepMin;
  if (start < 0 || end > 1440) return null;
  if (moment.kind === "today" && end <= moment.nowMin) return null;
  const hits = (s: number, e: number) => s < end && e > start;
  if (column.unavailable.some((u) => hits(u.startMin, u.endMin))) return null;
  if (column.events.some((ev) => (ev.row.type !== "booking" || ev.row.status !== "NO_SHOW") && hits(ev.startMin, ev.endMin))) return null;
  return start;
}

const OCCUPYING = new Set(["SCHEDULED", "IN_PROGRESS", "DONE"]);

/** O que ocupa a agenda do barbeiro no dia: bloqueios, folgas e agendamentos ativos; hoje, também o que já passou. */
function busyOf(input: Pick<GridColumnInput, "blocks" | "bookings">, moment: DayMoment, stepMin: number): MinuteRange[] {
  const busy: MinuteRange[] = [
    ...input.blocks.map((b) => ({ start: b.startMin, end: b.endMin })),
    ...input.bookings.filter((b) => OCCUPYING.has(b.status)).map((b) => ({ start: b.startMin, end: b.endMin })),
  ];
  if (moment.kind === "today") busy.push({ start: 0, end: Math.min(1440, Math.ceil(moment.nowMin / stepMin) * stepMin) });
  return busy;
}

/** Inícios livres para um serviço de `durationMin` (Novo agendamento do painel). Dia passado: nenhum. */
export function bookingSlotsOf(input: Pick<GridColumnInput, "workRanges" | "blocks" | "bookings">, durationMin: number, moment: DayMoment, stepMin = 15): number[] {
  if (moment.kind === "past") return [];
  return freeSlots({ workRanges: input.workRanges, busy: busyOf(input, moment, stepMin), durationMin, stepMin });
}

/** Trechos livres do dia (Bloquear do painel), a partir de agora quando é hoje. Dia passado: nenhum. */
export function openGapsOf(input: Pick<GridColumnInput, "workRanges" | "blocks" | "bookings">, moment: DayMoment, stepMin = 15): MinuteRange[] {
  if (moment.kind === "past") return [];
  return freeGaps(input.workRanges, busyOf(input, moment, stepMin)).filter((g) => g.end - g.start >= stepMin);
}
