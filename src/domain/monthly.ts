// Mês a mês (puro): uma coluna por mês e a média dos meses FECHADOS, como na planilha do dono.
//
// - Os meses saem em ordem cronológica, inclusive o mês corrente (e algum futuro, se vier).
// - A média é só dos meses fechados (monthKey < mês corrente): o mês corrente ainda está em
//   andamento e puxaria a média para baixo.
// - A média de cada linha é a média aritmética dos valores mensais já arredondados (inclusive os
//   TMs e a ocupação de cada mês), arredondada ao inteiro. Não é o Total ÷ Clientes do trimestre.

import { isValidMonthKey } from "@/lib/dates";
import type { PeriodIndicators } from "./indicators";

/** O que a tabela precisa dos indicadores de cada mês. */
export type MonthlyIndicators = Pick<
  PeriodIndicators,
  "recurrenceCents" | "avulsoCents" | "extraCents" | "productCents" | "totalCents" | "clients" | "occupancyPercent" | "tm"
>;

export type MonthlyInputRow = { monthKey: string; indicators: MonthlyIndicators };

/** Os valores de uma coluna (um mês ou a média). Valores em centavos, exceto clientes e ocupação. */
export type MonthlyValues = {
  recurrenceCents: number;
  avulsoCents: number;
  extraCents: number;
  productCents: number;
  totalCents: number;
  clients: number;
  /** Percentual inteiro; null quando não havia agenda aberta (na média: nenhum mês com ocupação). */
  occupancyPercent: number | null;
  tmGeneralCents: number;
  tmServicesCents: number;
  tmExtraCents: number;
  tmProductCents: number;
};

export type MonthlyColumn = MonthlyValues & { monthKey: string; closed: boolean };

export type MonthlyTable = {
  /** Uma coluna por mês, em ordem cronológica. */
  months: MonthlyColumn[];
  /** Média dos meses fechados; null quando não há nenhum. */
  average: MonthlyValues | null;
  closedCount: number;
};

export type MonthlyLineKey = keyof MonthlyValues;

/** As linhas da tabela, na ordem da planilha. */
export const MONTHLY_LINES: readonly { key: MonthlyLineKey; label: string; unit: "cents" | "count" | "percent" }[] = [
  { key: "recurrenceCents", label: "Recorrência", unit: "cents" },
  { key: "avulsoCents", label: "Avulso", unit: "cents" },
  { key: "extraCents", label: "Extra", unit: "cents" },
  { key: "productCents", label: "Produto", unit: "cents" },
  { key: "totalCents", label: "Total", unit: "cents" },
  { key: "clients", label: "Clientes", unit: "count" },
  { key: "occupancyPercent", label: "Ocupação", unit: "percent" },
  { key: "tmGeneralCents", label: "TM geral", unit: "cents" },
  { key: "tmServicesCents", label: "TM serviços", unit: "cents" },
  { key: "tmExtraCents", label: "TM extra", unit: "cents" },
  { key: "tmProductCents", label: "TM produto", unit: "cents" },
];

function assertNonNegativeInt(value: number, name: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} deve ser um inteiro >= 0 (recebido: ${value})`);
  }
}

function valuesOf(ind: MonthlyIndicators, monthKey: string): MonthlyValues {
  const values: MonthlyValues = {
    recurrenceCents: ind.recurrenceCents,
    avulsoCents: ind.avulsoCents,
    extraCents: ind.extraCents,
    productCents: ind.productCents,
    totalCents: ind.totalCents,
    clients: ind.clients,
    occupancyPercent: ind.occupancyPercent,
    tmGeneralCents: ind.tm.generalCents,
    tmServicesCents: ind.tm.servicesCents,
    tmExtraCents: ind.tm.extraCents,
    tmProductCents: ind.tm.productCents,
  };
  for (const { key } of MONTHLY_LINES) {
    const value = values[key];
    if (value !== null) assertNonNegativeInt(value, `${key} de ${monthKey}`);
  }
  return values;
}

/** Média aritmética arredondada ao inteiro; null sem valores. */
function roundedMean(values: number[]): number | null {
  if (values.length === 0) return null;
  return Math.round(values.reduce((sum, v) => sum + v, 0) / values.length);
}

export function monthlyTable(rows: MonthlyInputRow[], currentMonthKey: string): MonthlyTable {
  if (!isValidMonthKey(currentMonthKey)) {
    throw new Error(`currentMonthKey deve ser um mês "aaaa-mm" válido (recebido: ${currentMonthKey})`);
  }
  const seen = new Set<string>();
  for (const row of rows) {
    if (!isValidMonthKey(row.monthKey)) throw new Error(`Mês inválido: ${row.monthKey}`);
    if (seen.has(row.monthKey)) throw new Error(`Mês repetido: ${row.monthKey}`);
    seen.add(row.monthKey);
  }

  // "aaaa-mm" ordena como texto na ordem cronológica.
  const months: MonthlyColumn[] = [...rows]
    .sort((a, b) => (a.monthKey < b.monthKey ? -1 : 1))
    .map((row) => ({
      monthKey: row.monthKey,
      closed: row.monthKey < currentMonthKey,
      ...valuesOf(row.indicators, row.monthKey),
    }));

  const closed = months.filter((m) => m.closed);
  if (closed.length === 0) return { months, average: null, closedCount: 0 };

  const mean = (key: Exclude<MonthlyLineKey, "occupancyPercent">) => roundedMean(closed.map((m) => m[key]))!;
  const average: MonthlyValues = {
    recurrenceCents: mean("recurrenceCents"),
    avulsoCents: mean("avulsoCents"),
    extraCents: mean("extraCents"),
    productCents: mean("productCents"),
    totalCents: mean("totalCents"),
    clients: mean("clients"),
    // Mês sem agenda aberta (ocupação null) fica fora da média da ocupação.
    occupancyPercent: roundedMean(closed.flatMap((m) => (m.occupancyPercent === null ? [] : [m.occupancyPercent]))),
    tmGeneralCents: mean("tmGeneralCents"),
    tmServicesCents: mean("tmServicesCents"),
    tmExtraCents: mean("tmExtraCents"),
    tmProductCents: mean("tmProductCents"),
  };
  return { months, average, closedCount: closed.length };
}
