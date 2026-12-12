// Horários livres da agenda (puro). Tudo em MINUTOS desde 00:00 do dia em Brasília
// (09:15 = 555), para não depender de Date nem de fuso aqui dentro.

export const MINUTES_IN_DAY = 1440;

/** Intervalo de minutos do dia: start inclusivo, end exclusivo (0..1440). */
export type MinuteRange = { start: number; end: number };

function assertInt(value: number, name: string, min: number, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isInteger(value) || value < min || value > max) {
    const limits = max === Number.MAX_SAFE_INTEGER ? `>= ${min}` : `de ${min} a ${max}`;
    throw new Error(`${name} deve ser um inteiro ${limits} (recebido: ${value})`);
  }
}

/** Intervalo válido (inteiros, 0..1440, start <= end); intervalos vazios são aceitos e ignorados. */
function assertRange(range: MinuteRange, name: string) {
  assertInt(range.start, `${name}.start`, 0, MINUTES_IN_DAY);
  assertInt(range.end, `${name}.end`, 0, MINUTES_IN_DAY);
  if (range.start > range.end) {
    throw new Error(`${name} termina antes de começar (${fromMinutes(range.start)}–${fromMinutes(range.end)})`);
  }
}

function assertWorkRanges(workRanges: MinuteRange[]) {
  const errors = validateWorkRanges(workRanges);
  if (errors.length > 0) throw new Error(`Faixas de trabalho inválidas: ${errors.join("; ")}`);
}

/** Ordena e junta intervalos sobrepostos ou encostados, descartando os vazios. */
function mergeRanges(ranges: MinuteRange[], name: string): MinuteRange[] {
  ranges.forEach((r, i) => assertRange(r, `${name}[${i}]`));
  const sorted = ranges.filter((r) => r.end > r.start).sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: MinuteRange[] = [];
  for (const r of sorted) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ start: r.start, end: r.end });
  }
  return merged;
}

const lengthOf = (ranges: MinuteRange[]) => ranges.reduce((sum, r) => sum + (r.end - r.start), 0);

/**
 * Erros das faixas de trabalho de um dia, em pt-BR (vazio = ok):
 * fora de 00:00–24:00, início depois ou igual ao fim, faixas sobrepostas.
 */
export function validateWorkRanges(ranges: MinuteRange[]): string[] {
  const errors: string[] = [];
  const valid: { range: MinuteRange; index: number }[] = [];
  ranges.forEach((range, index) => {
    const n = index + 1;
    const inDay = (v: number) => Number.isInteger(v) && v >= 0 && v <= MINUTES_IN_DAY;
    if (!inDay(range.start) || !inDay(range.end)) {
      errors.push(`Faixa ${n}: horário fora do dia (00:00 a 24:00)`);
      return;
    }
    if (range.start >= range.end) {
      errors.push(`Faixa ${n}: o início (${fromMinutes(range.start)}) precisa ser antes do fim (${fromMinutes(range.end)})`);
      return;
    }
    valid.push({ range, index });
  });

  const sorted = [...valid].sort((a, b) => a.range.start - b.range.start);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (cur.range.start < prev.range.end) {
      const [a, b] = [prev.index + 1, cur.index + 1].sort((x, y) => x - y);
      errors.push(`Faixas ${a} e ${b} se sobrepõem`);
    }
  }
  return errors;
}

/** Trechos livres dentro das faixas de trabalho (sem os ocupados), em ordem, sem trechos vazios. */
export function freeGaps(workRanges: MinuteRange[], busy: MinuteRange[]): MinuteRange[] {
  assertWorkRanges(workRanges);
  const merged = mergeRanges(busy, "busy");
  const gaps: MinuteRange[] = [];
  for (const work of [...workRanges].sort((a, b) => a.start - b.start)) {
    let cursor = work.start;
    for (const b of merged) {
      if (b.end <= cursor) continue;
      if (b.start >= work.end) break;
      if (b.start > cursor) gaps.push({ start: cursor, end: b.start });
      cursor = Math.max(cursor, b.end);
      if (cursor >= work.end) break;
    }
    if (cursor < work.end) gaps.push({ start: cursor, end: work.end });
  }
  return gaps;
}

/**
 * Inícios possíveis para um serviço de `durationMin` minutos. O serviço cabe inteiro numa
 * faixa (não atravessa o almoço) e não cruza nenhum ocupado. Inícios alinhados a múltiplos de
 * `stepMin` desde a meia-noite; `notBeforeMin` descarta os anteriores (usado em "hoje").
 */
export function freeSlots({
  workRanges,
  busy,
  durationMin,
  stepMin = 15,
  notBeforeMin,
}: {
  workRanges: MinuteRange[];
  busy: MinuteRange[];
  durationMin: number;
  stepMin?: number;
  notBeforeMin?: number;
}): number[] {
  assertInt(durationMin, "durationMin", 1, MINUTES_IN_DAY);
  assertInt(stepMin, "stepMin", 1, MINUTES_IN_DAY);
  if (notBeforeMin !== undefined) assertInt(notBeforeMin, "notBeforeMin", 0);

  // Um início vale se [s, s + duração) cabe inteiro num trecho livre: os trechos já respeitam
  // as faixas (um trecho nunca atravessa o almoço) e os ocupados.
  const starts = new Set<number>();
  for (const gap of freeGaps(workRanges, busy)) {
    const from = Math.max(gap.start, notBeforeMin ?? 0);
    for (let s = Math.ceil(from / stepMin) * stepMin; s + durationMin <= gap.end; s += stepMin) {
      starts.add(s);
    }
  }
  return [...starts].sort((a, b) => a - b);
}

/**
 * "Tanto faz": união dos inícios de todos os barbeiros, cada um com quem está livre nele,
 * na MESMA ordem em que os barbeiros vieram (o servidor manda o menos ocupado primeiro).
 */
export function anyBarberSlots(perBarber: { barberId: string; slots: number[] }[]): { start: number; barberIds: string[] }[] {
  const byStart = new Map<number, string[]>();
  for (const { barberId, slots } of perBarber) {
    for (const start of slots) {
      const ids = byStart.get(start) ?? [];
      if (!ids.includes(barberId)) ids.push(barberId);
      byStart.set(start, ids);
    }
  }
  return [...byStart.entries()].sort(([a], [b]) => a - b).map(([start, barberIds]) => ({ start, barberIds }));
}

/** O primeiro barbeiro (na ordem recebida) livre no início `start`; null se nenhum. */
export function pickBarberAt(perBarber: { barberId: string; slots: number[] }[], start: number): string | null {
  return perBarber.find((b) => b.slots.includes(start))?.barberId ?? null;
}

/** Minutos de agenda aberta no dia: faixas de trabalho menos bloqueios e folgas (sem contar duas vezes). */
export function openMinutes(workRanges: MinuteRange[], blocks: MinuteRange[]): number {
  return lengthOf(freeGaps(workRanges, blocks));
}

/** Minutos atendidos dentro das faixas: interseção dos atendimentos com as faixas, sobreposições contadas uma vez. */
export function attendedMinutes(workRanges: MinuteRange[], attended: MinuteRange[]): number {
  return lengthOf(workRanges) - openMinutes(workRanges, attended);
}

const HH_MM = /^(\d{2}):(\d{2})$/;

/** "09:15" → 555. Aceita de "00:00" a "24:00" (fim do dia). */
export function toMinutes(time: string): number {
  const m = typeof time === "string" ? HH_MM.exec(time) : null;
  const hours = m ? Number(m[1]) : NaN;
  const minutes = m ? Number(m[2]) : NaN;
  if (!m || minutes > 59 || hours > 24 || (hours === 24 && minutes !== 0)) {
    throw new Error(`Horário inválido: use HH:mm, de 00:00 a 24:00 (recebido: ${time})`);
  }
  return hours * 60 + minutes;
}

/** 555 → "09:15". 1440 → "24:00" (fim do dia). */
export function fromMinutes(minutes: number): string {
  assertInt(minutes, "minutes", 0, MINUTES_IN_DAY);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}
