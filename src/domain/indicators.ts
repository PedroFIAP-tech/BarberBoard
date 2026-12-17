// Indicadores de um período (puro, sem Prisma nem React): as fórmulas das planilhas do dono.
//
// Recorrência = mensalidades do clube pagas no período (só da Unidade).
// Avulso = itens do grupo Serviço (serviços principais) · Extra = itens de serviço extra ·
// Produto = itens de produto · A classificar = comandas importadas sem itens (entram no Total,
// mostradas à parte).
// Total = Recorrência + Avulso + Extra + Produto + A classificar.
// Clientes = comandas finalizadas no período, INCLUSIVE as de clube (total 0).
// TM Geral = Total ÷ Clientes · TM Serviços = (Recorrência + Avulso) ÷ Clientes ·
// TM Extra = Extra ÷ Clientes · TM Produto = Produto ÷ Clientes (ao centavo; 0 sem clientes).
// Lucro = Total − taxas (comandas + mensalidades) − custo dos produtos vendidos − comissões do período
// (pendentes + pagas) − despesas. O pagamento da comissão (despesa Comissão ligada a ele) não entra nas
// despesas: a comissão já entra pelo mês dela.

import { isValidDayKey, weekdayOfDayKey } from "@/lib/dates";

export type IndicatorGroup = "SERVICE" | "EXTRA" | "PRODUCT";

/** Um item de comanda, no formato mínimo dos indicadores. */
export type IndicatorItem = {
  group: IndicatorGroup;
  /** Id do serviço ou do produto (agrupa os extras por tipo). */
  refId: string;
  name: string;
  quantity: number;
  totalCents: number;
  /** Custo unitário congelado na venda (só produtos; null = sem custo cadastrado, fica fora do custo). */
  unitCostCents: number | null;
};

/** Uma comanda finalizada (visita) do período. */
export type IndicatorComanda = {
  barberId: string;
  dayKey: string;
  totalCents: number;
  feeCents: number;
  /** Visita de assinante do clube (total 0): conta em Clientes, fica fora das comandas pagas. */
  subscriptionVisit: boolean;
  /** Total da comanda importada ainda sem itens ("a classificar"); 0 quando tem itens. */
  unclassifiedCents: number;
  /** O que foi agendado/vendido (ex.: "Corte e sobrancelha"), para "Mais pedidos". null = sem nome. */
  menuItemName: string | null;
  items: IndicatorItem[];
};

/** Mensalidade do clube paga no período. */
export type RecurrencePayment = { dayKey: string; amountCents: number; feeCents: number };

export type IndicatorsInput = {
  comandas: IndicatorComanda[];
  recurrence: RecurrencePayment[];
  /** Despesas da Unidade no período. Ignoradas no recorte por barbeiro. */
  expensesCents: number;
  /** Comissões do período (pendentes + pagas), da Unidade. Ignoradas no recorte por barbeiro. */
  commissionsCents?: number;
  /** Minutos abertos na agenda no período (já no recorte certo: Unidade ou barbeiro). */
  openMinutes: number;
  /** Minutos atendidos no período (já no recorte certo). */
  attendedMinutes: number;
  /** null = Unidade (tudo); com id, só as comandas daquele barbeiro. */
  barberId: string | null;
};

export type PeriodTickets = {
  generalCents: number;
  servicesCents: number;
  extraCents: number;
  productCents: number;
};

export type SourceKey = "AVULSO" | "RECURRENCE" | "EXTRA" | "PRODUCT" | "UNCLASSIFIED";

export type SourceShare = {
  key: SourceKey;
  cents: number;
  /** Percentual inteiro; a soma de todos é 100 (ou 0 quando o Total é 0). */
  percent: number;
};

export type PeriodIndicators = {
  /** Mensalidades do clube. Só existem na Unidade: no recorte por barbeiro é sempre 0. */
  recurrenceCents: number;
  avulsoCents: number;
  extraCents: number;
  productCents: number;
  unclassifiedCents: number;
  /** Recorrência + Avulso + Extra + Produto + A classificar. */
  totalCents: number;
  /** Comandas finalizadas, inclusive as de clube. */
  clients: number;
  /** Comandas que não são de clube. */
  paidClients: number;
  clubVisits: number;
  /** Minutos atendidos ÷ minutos abertos, em basis points (10000 = 100%). null sem agenda aberta. */
  occupancyBps: number | null;
  /** O mesmo, em percentual inteiro arredondado. */
  occupancyPercent: number | null;
  tm: PeriodTickets;
  /** Comandas pagas (total > 0, fora as de clube): quantidade, mediana, menor e maior valor. */
  paid: { count: number; medianCents: number; minCents: number; maxCents: number };
  /** Taxas das comandas + das mensalidades (no barbeiro, só das comandas dele). */
  feesCents: number;
  /** Custo dos produtos vendidos (quantidade × custo unitário; produto sem custo fica fora). */
  productCostCents: number;
  /** Despesas da Unidade. null no recorte por barbeiro (despesa é só da Unidade). */
  expensesCents: number | null;
  /** Comissões do período (pendentes + pagas). null no recorte por barbeiro. */
  commissionsCents: number | null;
  /** Lucro = Total − taxas − custo dos produtos − comissões − despesas. null no recorte por barbeiro. */
  profitCents: number | null;
  /** "De onde veio": Avulso, Recorrência, Extra, Produto e, quando > 0, A classificar. */
  sources: SourceShare[];
  /** Extras vendidos por tipo (soma das quantidades), do mais vendido ao menos. */
  extrasByType: { refId: string; name: string; count: number }[];
  /** "Mais pedidos": comandas por item agendado/vendido, decrescente (empate por nome). */
  topMenuItems: { name: string; count: number }[];
  /** Clientes por dia da semana: índice 0 = domingo … 6 = sábado (sempre 7 posições). */
  weekdays: number[];
};

const GROUPS: readonly IndicatorGroup[] = ["SERVICE", "EXTRA", "PRODUCT"];

function assertNonNegativeInt(value: number, name: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} deve ser um inteiro >= 0 (recebido: ${value})`);
  }
}

function assertDayKey(value: string, name: string) {
  if (!isValidDayKey(value)) throw new Error(`${name} deve ser um dia "aaaa-mm-dd" válido (recebido: ${value})`);
}

const byNamePtBR = (a: string, b: string) => a.localeCompare(b, "pt-BR");

/** Valor ÷ clientes, ao centavo. 0 sem clientes. */
function perClient(amountCents: number, clients: number): number {
  return clients === 0 ? 0 : Math.round(amountCents / clients);
}

/** Os 4 tickets médios das planilhas, todos divididos por Clientes (inclusive os de clube). */
export function periodTickets(
  totals: { recurrenceCents: number; avulsoCents: number; extraCents: number; productCents: number; totalCents: number },
  clients: number,
): PeriodTickets {
  for (const [name, value] of Object.entries(totals)) assertNonNegativeInt(value, name);
  assertNonNegativeInt(clients, "clients");
  return {
    generalCents: perClient(totals.totalCents, clients),
    servicesCents: perClient(totals.recurrenceCents + totals.avulsoCents, clients),
    extraCents: perClient(totals.extraCents, clients),
    productCents: perClient(totals.productCents, clients),
  };
}

/** Mediana de valores inteiros; quantidade par = média dos dois do meio, arredondada. */
function median(sorted: number[]): number {
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid];
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * Percentuais inteiros que somam 100, pelo método do maior resto (mesma ideia do poste):
 * cada parte recebe a parte inteira e os pontos que faltam vão para os maiores restos
 * (empate: maior valor, depois a ordem de entrada). Parte com valor nunca mostra 0%.
 */
function sharePercents(cents: number[]): number[] {
  const total = cents.reduce((sum, c) => sum + c, 0);
  if (total === 0) return cents.map(() => 0);

  const percents = cents.map((c) => (c > 0 ? Math.max(1, Math.floor((c * 100) / total)) : 0));
  const present = cents.flatMap((c, i) => (c > 0 ? [{ i, cents: c, remainder: (c * 100) % total }] : []));
  const byRemainder = [...present].sort((a, b) => b.remainder - a.remainder || b.cents - a.cents || a.i - b.i);

  let diff = 100 - percents.reduce((sum, p) => sum + p, 0);
  for (let k = 0; diff > 0; k = (k + 1) % byRemainder.length) {
    percents[byRemainder[k].i] += 1;
    diff -= 1;
  }
  // O mínimo de 1% pode passar de 100: tira das maiores (sem deixar nenhuma abaixo de 1%).
  const bySize = [...present].sort((a, b) => b.cents - a.cents || a.i - b.i);
  for (let k = 0; diff < 0; k = (k + 1) % bySize.length) {
    const i = bySize[k].i;
    if (percents[i] > 1) {
      percents[i] -= 1;
      diff += 1;
    }
  }
  return percents;
}

function validateComanda(c: IndicatorComanda) {
  if (typeof c.barberId !== "string" || c.barberId === "") throw new Error("Comanda sem barbeiro");
  assertDayKey(c.dayKey, "dayKey da comanda");
  assertNonNegativeInt(c.totalCents, "totalCents da comanda");
  assertNonNegativeInt(c.feeCents, "feeCents da comanda");
  assertNonNegativeInt(c.unclassifiedCents, "unclassifiedCents da comanda");
  if (c.unclassifiedCents > 0 && c.items.length > 0) {
    throw new Error("Comanda a classificar não pode ter itens");
  }
  if (c.subscriptionVisit && c.totalCents !== 0) {
    throw new Error(`Visita de clube deve ter total 0 (recebido: ${c.totalCents})`);
  }
  let itemsCents = 0;
  for (const item of c.items) {
    if (!GROUPS.includes(item.group)) throw new Error(`Grupo de item desconhecido: ${item.group}`);
    if (typeof item.refId !== "string" || item.refId === "") throw new Error("Item sem refId");
    assertNonNegativeInt(item.quantity, "quantity do item");
    assertNonNegativeInt(item.totalCents, "totalCents do item");
    if (item.unitCostCents !== null) assertNonNegativeInt(item.unitCostCents, "unitCostCents do item");
    itemsCents += item.totalCents;
  }
  // Os itens (ou o valor a classificar) sempre somam o total da comanda.
  if (itemsCents + c.unclassifiedCents !== c.totalCents) {
    throw new Error(
      `Itens (${itemsCents}) + a classificar (${c.unclassifiedCents}) diferem do total da comanda (${c.totalCents})`,
    );
  }
}

export function computeIndicators(input: IndicatorsInput): PeriodIndicators {
  const { barberId } = input;
  if (barberId !== null && (typeof barberId !== "string" || barberId === "")) {
    throw new Error("barberId deve ser null (Unidade) ou o id de um barbeiro");
  }
  assertNonNegativeInt(input.expensesCents, "expensesCents");
  assertNonNegativeInt(input.commissionsCents ?? 0, "commissionsCents");
  assertNonNegativeInt(input.openMinutes, "openMinutes");
  assertNonNegativeInt(input.attendedMinutes, "attendedMinutes");
  for (const c of input.comandas) validateComanda(c);
  for (const r of input.recurrence) {
    assertDayKey(r.dayKey, "dayKey da mensalidade");
    assertNonNegativeInt(r.amountCents, "amountCents da mensalidade");
    assertNonNegativeInt(r.feeCents, "feeCents da mensalidade");
  }

  const isUnit = barberId === null;
  const comandas = isUnit ? input.comandas : input.comandas.filter((c) => c.barberId === barberId);
  // Mensalidade e despesa não têm barbeiro: só entram na Unidade.
  const recurrence = isUnit ? input.recurrence : [];

  const recurrenceCents = recurrence.reduce((sum, r) => sum + r.amountCents, 0);
  let avulsoCents = 0;
  let extraCents = 0;
  let productCents = 0;
  let unclassifiedCents = 0;
  let productCostCents = 0;
  let clubVisits = 0;
  let feesCents = recurrence.reduce((sum, r) => sum + r.feeCents, 0);
  const paidTotals: number[] = [];
  const extras = new Map<string, { refId: string; name: string; count: number }>();
  const menu = new Map<string, number>();
  const weekdays = [0, 0, 0, 0, 0, 0, 0];

  for (const c of comandas) {
    unclassifiedCents += c.unclassifiedCents;
    feesCents += c.feeCents;
    weekdays[weekdayOfDayKey(c.dayKey)] += 1;
    if (c.subscriptionVisit) clubVisits += 1;
    else if (c.totalCents > 0) paidTotals.push(c.totalCents);
    if (c.menuItemName !== null && c.menuItemName.trim() !== "") {
      const name = c.menuItemName.trim();
      menu.set(name, (menu.get(name) ?? 0) + 1);
    }

    for (const item of c.items) {
      if (item.group === "SERVICE") avulsoCents += item.totalCents;
      else if (item.group === "EXTRA") {
        extraCents += item.totalCents;
        const e = extras.get(item.refId) ?? { refId: item.refId, name: item.name, count: 0 };
        e.count += item.quantity;
        extras.set(item.refId, e);
      } else {
        productCents += item.totalCents;
        if (item.unitCostCents !== null) productCostCents += item.quantity * item.unitCostCents;
      }
    }
  }

  const totalCents = recurrenceCents + avulsoCents + extraCents + productCents + unclassifiedCents;
  const clients = comandas.length;

  paidTotals.sort((a, b) => a - b);
  const paid =
    paidTotals.length === 0
      ? { count: 0, medianCents: 0, minCents: 0, maxCents: 0 }
      : {
          count: paidTotals.length,
          medianCents: median(paidTotals),
          minCents: paidTotals[0],
          maxCents: paidTotals[paidTotals.length - 1],
        };

  const sourceList: { key: SourceKey; cents: number }[] = [
    { key: "AVULSO", cents: avulsoCents },
    { key: "RECURRENCE", cents: recurrenceCents },
    { key: "EXTRA", cents: extraCents },
    { key: "PRODUCT", cents: productCents },
  ];
  if (unclassifiedCents > 0) sourceList.push({ key: "UNCLASSIFIED", cents: unclassifiedCents });
  const percents = sharePercents(sourceList.map((s) => s.cents));

  const open = input.openMinutes;
  const expensesCents = isUnit ? input.expensesCents : null;
  const commissionsCents = isUnit ? (input.commissionsCents ?? 0) : null;

  return {
    recurrenceCents,
    avulsoCents,
    extraCents,
    productCents,
    unclassifiedCents,
    totalCents,
    clients,
    paidClients: clients - clubVisits,
    clubVisits,
    occupancyBps: open === 0 ? null : Math.round((input.attendedMinutes * 10000) / open),
    occupancyPercent: open === 0 ? null : Math.round((input.attendedMinutes * 100) / open),
    tm: periodTickets({ recurrenceCents, avulsoCents, extraCents, productCents, totalCents }, clients),
    paid,
    feesCents,
    productCostCents,
    expensesCents,
    commissionsCents,
    profitCents: expensesCents === null ? null : totalCents - feesCents - productCostCents - (commissionsCents ?? 0) - expensesCents,
    sources: sourceList.map((s, i) => ({ ...s, percent: percents[i] })),
    extrasByType: [...extras.values()].sort((a, b) => b.count - a.count || byNamePtBR(a.name, b.name)),
    topMenuItems: [...menu.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count || byNamePtBR(a.name, b.name)),
    weekdays,
  };
}

/**
 * Variação percentual inteira do período atual sobre o anterior (9.798 vs 7.910 → 24).
 * null quando o anterior é 0 (não dá para comparar). Arredonda "para longe do zero" no meio,
 * para queda e alta do mesmo tamanho mostrarem o mesmo número.
 */
export function changePercent(current: number, previous: number): number | null {
  if (!Number.isInteger(current)) throw new Error(`current deve ser um inteiro (recebido: ${current})`);
  if (!Number.isInteger(previous)) throw new Error(`previous deve ser um inteiro (recebido: ${previous})`);
  if (previous === 0) return null;
  const change = ((current - previous) * 100) / Math.abs(previous);
  const rounded = Math.sign(change) * Math.round(Math.abs(change));
  return rounded === 0 ? 0 : rounded;
}
