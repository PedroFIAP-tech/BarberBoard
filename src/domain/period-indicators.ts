// Indicadores de qualquer trecho de um conjunto já carregado (puro): o servidor carrega um
// intervalo de dias UMA vez (ex.: o ano inteiro) e daqui saem o período, o período de comparação,
// cada barbeiro e cada mês, sempre pelo mesmo indicators.computeIndicators.
//
// Também calcula a ocupação de um barbeiro num dia: minutos abertos = faixas − folgas/bloqueios;
// minutos atendidos = atendimentos dentro do que ficou aberto (nunca passa de 100%).

import { attendedMinutes, freeGaps, openMinutes, type MinuteRange } from "./availability";
import { computeIndicators, type IndicatorComanda, type PeriodIndicators, type RecurrencePayment } from "./indicators";

/** Agenda de um barbeiro num dia, em minutos (já no recorte certo). */
export type DayOccupancy = { barberId: string; dayKey: string; openMinutes: number; attendedMinutes: number };

export type PeriodDataset = {
  /** Comandas FECHADAS do intervalo carregado. */
  comandas: IndicatorComanda[];
  /** Mensalidades pagas no intervalo (Unidade). */
  recurrence: RecurrencePayment[];
  /** Despesas do intervalo (Unidade), sem os pagamentos de comissão (a comissão entra por `commissions`). */
  expenses: { dayKey: string; amountCents: number }[];
  /** Comissões (pendentes + pagas) do intervalo, pelo dia da comanda ou da mensalidade. */
  commissions?: { dayKey: string; amountCents: number }[];
  occupancy: DayOccupancy[];
};

export type DayRange = { start: string; end: string };

const inRange = (dayKey: string, r: DayRange) => r.start <= dayKey && dayKey <= r.end;

/** Indicadores do trecho `range` (dias inclusive) para a Unidade (barberId null) ou um barbeiro. */
export function indicatorsInRange(data: PeriodDataset, range: DayRange, barberId: string | null): PeriodIndicators {
  if (range.start > range.end) throw new Error(`Intervalo invertido: ${range.start} a ${range.end}`);
  const occupancy = data.occupancy.filter((o) => inRange(o.dayKey, range) && (barberId === null || o.barberId === barberId));
  return computeIndicators({
    comandas: data.comandas.filter((c) => inRange(c.dayKey, range)),
    recurrence: data.recurrence.filter((r) => inRange(r.dayKey, range)),
    expensesCents: data.expenses.filter((e) => inRange(e.dayKey, range)).reduce((sum, e) => sum + e.amountCents, 0),
    commissionsCents: (data.commissions ?? []).filter((c) => inRange(c.dayKey, range)).reduce((sum, c) => sum + c.amountCents, 0),
    openMinutes: occupancy.reduce((sum, o) => sum + o.openMinutes, 0),
    attendedMinutes: occupancy.reduce((sum, o) => sum + o.attendedMinutes, 0),
    barberId,
  });
}

/**
 * Ocupação de um barbeiro num dia: aberto = faixas − folgas e bloqueios; atendido = a parte dos
 * atendimentos dentro do aberto (sobreposições contadas uma vez).
 */
export function dayOccupancy(input: { workRanges: MinuteRange[]; blocks: MinuteRange[]; attended: MinuteRange[] }): {
  openMinutes: number;
  attendedMinutes: number;
} {
  const open = freeGaps(input.workRanges, input.blocks);
  return { openMinutes: openMinutes(input.workRanges, input.blocks), attendedMinutes: attendedMinutes(open, input.attended) };
}
