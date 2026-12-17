// Comissão (puro, sem Prisma nem React).
//
// Quem recebe: só barbeiro COM regra cadastrada (hoje, o Luiz). Sem regra (o Paulo), dono (OWNER) e
// administrador (ADMIN): nunca há comissão, mesmo que alguém cadastre uma regra por engano.
//
// Regra com vigência: vale a partir do mês `validFrom` até a próxima regra do mesmo barbeiro. A % fica
// CONGELADA na comissão quando a comanda é finalizada (ou a mensalidade registrada): mudar a % no meio do
// mês só vale para o que vier depois.
//
// Base = valor LÍQUIDO de cada item: o cobrado (já com o desconto rateado) MENOS a taxa da maquininha
// congelada, rateada pelos itens na proporção do valor. Produto: também o custo (quantidade × custo
// unitário congelado), quando a regra manda descontar e o produto tem custo. Base nunca fica negativa.
// Serviço = tudo menos produto (principais, extras e os componentes dos combos); produto tem uma % só.
//
// Clube: a comissão é por ASSINANTE, não por visita. O barbeiro responsável recebe a % de serviços dele
// sobre a mensalidade paga, líquida da taxa. A visita de assinante (total 0) nunca gera comissão.

import type { UserRoleValue } from "./roles";

export type CommissionRuleValue = {
  /** Mês em que a regra passa a valer ("aaaa-mm"). */
  validFromMonth: string;
  /** % de serviços em basis points (6000 = 60%). */
  serviceBps: number;
  /** % de produtos em basis points (1000 = 10%). */
  productBps: number;
  /** Produto: descontar o custo da base [a confirmar com o Paulo]. */
  deductProductCost: boolean;
};

export type CommissionLine = {
  group: "SERVICE" | "PRODUCT";
  /** Valor cobrado da linha, já com o desconto rateado. */
  totalCents: number;
  quantity: number;
  /** Custo unitário congelado (só produto; null = sem custo cadastrado). */
  unitCostCents: number | null;
};

export type CommissionAmounts = {
  serviceBps: number;
  productBps: number;
  serviceGrossCents: number;
  serviceNetCents: number;
  productGrossCents: number;
  productNetCents: number;
  serviceCommissionCents: number;
  productCommissionCents: number;
  /** serviço + produto */
  amountCents: number;
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function assertNonNegativeInt(value: number, name: string) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${name} deve ser um inteiro >= 0 (recebido: ${value})`);
}

export function assertRule(rule: CommissionRuleValue) {
  if (!MONTH.test(rule.validFromMonth)) throw new Error(`validFromMonth deve ser "aaaa-mm" (recebido: ${rule.validFromMonth})`);
  for (const [name, bps] of [["serviceBps", rule.serviceBps], ["productBps", rule.productBps]] as const) {
    if (!Number.isInteger(bps) || bps < 0 || bps > 10_000) throw new Error(`${name} deve ser de 0 a 10000 (recebido: ${bps})`);
  }
}

/** Papel que NUNCA recebe comissão: o dono (Paulo) e o administrador do sistema. */
export const roleNeverEarnsCommission = (role: UserRoleValue | null | undefined): boolean => role === "OWNER" || role === "ADMIN";

/** A regra que vale no mês (a mais recente com validFrom ≤ mês), ou null. */
export function ruleForMonth<R extends CommissionRuleValue>(rules: R[], monthKey: string): R | null {
  if (!MONTH.test(monthKey)) throw new Error(`monthKey deve ser "aaaa-mm" (recebido: ${monthKey})`);
  let best: R | null = null;
  for (const rule of rules) {
    assertRule(rule);
    if (rule.validFromMonth <= monthKey && (best === null || rule.validFromMonth > best.validFromMonth)) best = rule;
  }
  return best;
}

/**
 * A regra que vale para o barbeiro no mês, já aplicando quem nunca recebe. `role` = papel da conta ligada
 * ao barbeiro (null quando ninguém entrou ainda com ela: vale a regra).
 */
export function effectiveRule<R extends CommissionRuleValue>(input: { role: UserRoleValue | null; rules: R[]; monthKey: string }): R | null {
  if (roleNeverEarnsCommission(input.role)) return null;
  return ruleForMonth(input.rules, input.monthKey);
}

/**
 * Rateia `feeCents` pelas linhas na proporção do valor (maior resto; empate pela ordem). A soma é
 * exatamente a taxa. Sem valor nas linhas, nada a ratear.
 */
export function splitFee(lineTotals: number[], feeCents: number): number[] {
  assertNonNegativeInt(feeCents, "feeCents");
  lineTotals.forEach((t, i) => assertNonNegativeInt(t, `lineTotals[${i}]`));
  const total = lineTotals.reduce((sum, t) => sum + t, 0);
  if (total === 0) return lineTotals.map(() => 0);
  if (feeCents > total) throw new Error(`Taxa (${feeCents}) maior que o valor das linhas (${total})`);
  const shares = lineTotals.map((line, index) => {
    const exact = feeCents * line;
    return { index, cents: Math.floor(exact / total), remainder: exact % total };
  });
  let leftover = feeCents - shares.reduce((sum, s) => sum + s.cents, 0);
  for (const share of [...shares].sort((a, b) => b.remainder - a.remainder || a.index - b.index)) {
    if (leftover === 0) break;
    share.cents += 1;
    leftover -= 1;
  }
  return shares.map((s) => s.cents);
}

/** % de um valor, arredondada ao centavo (meio para cima). */
export const applyBps = (cents: number, bps: number): number => Math.round((cents * bps) / 10_000);

/**
 * Comissão de uma comanda finalizada. null = sem comissão (sem regra, ou nada cobrado: cortesia ou clube).
 * `feeCents` = soma das taxas congeladas dos pagamentos.
 */
export function comandaCommission(input: { lines: CommissionLine[]; feeCents: number; rule: CommissionRuleValue | null }): CommissionAmounts | null {
  const { lines, feeCents, rule } = input;
  if (rule === null) return null;
  assertRule(rule);
  for (const [i, l] of lines.entries()) {
    if (l.group !== "SERVICE" && l.group !== "PRODUCT") throw new Error(`lines[${i}].group inválido: ${String(l.group)}`);
    assertNonNegativeInt(l.totalCents, `lines[${i}].totalCents`);
    assertNonNegativeInt(l.quantity, `lines[${i}].quantity`);
    if (l.unitCostCents !== null) assertNonNegativeInt(l.unitCostCents, `lines[${i}].unitCostCents`);
  }
  const gross = lines.reduce((sum, l) => sum + l.totalCents, 0);
  if (gross === 0) return null;

  const fees = splitFee(
    lines.map((l) => l.totalCents),
    feeCents,
  );
  let serviceGrossCents = 0;
  let serviceNetCents = 0;
  let productGrossCents = 0;
  let productNetCents = 0;
  for (const [i, l] of lines.entries()) {
    const net = l.totalCents - fees[i];
    if (l.group === "SERVICE") {
      serviceGrossCents += l.totalCents;
      serviceNetCents += net;
    } else {
      const cost = rule.deductProductCost && l.unitCostCents !== null ? l.unitCostCents * l.quantity : 0;
      productGrossCents += l.totalCents;
      productNetCents += Math.max(0, net - cost);
    }
  }
  const serviceCommissionCents = applyBps(serviceNetCents, rule.serviceBps);
  const productCommissionCents = applyBps(productNetCents, rule.productBps);
  return {
    serviceBps: rule.serviceBps,
    productBps: rule.productBps,
    serviceGrossCents,
    serviceNetCents,
    productGrossCents,
    productNetCents,
    serviceCommissionCents,
    productCommissionCents,
    amountCents: serviceCommissionCents + productCommissionCents,
  };
}

/** Comissão do responsável sobre a mensalidade do clube (líquida da taxa), com a % de serviços dele. */
export function clubCommission(input: { amountCents: number; feeCents: number; rule: CommissionRuleValue | null }): CommissionAmounts | null {
  const { amountCents, feeCents, rule } = input;
  if (rule === null) return null;
  assertRule(rule);
  assertNonNegativeInt(amountCents, "amountCents");
  assertNonNegativeInt(feeCents, "feeCents");
  if (amountCents === 0) return null;
  if (feeCents > amountCents) throw new Error(`Taxa (${feeCents}) maior que a mensalidade (${amountCents})`);
  const net = amountCents - feeCents;
  const serviceCommissionCents = applyBps(net, rule.serviceBps);
  return {
    serviceBps: rule.serviceBps,
    productBps: rule.productBps,
    serviceGrossCents: amountCents,
    serviceNetCents: net,
    productGrossCents: 0,
    productNetCents: 0,
    serviceCommissionCents,
    productCommissionCents: 0,
    amountCents: serviceCommissionCents,
  };
}

// ─── Resumo do mês ───────────────────────────────────────────────────────────

export type CommissionRow = CommissionAmounts & { kind: "COMANDA" | "CLUB"; status: "PENDING" | "PAID"; dayKey: string };

export type CommissionPart = { grossCents: number; netCents: number; commissionCents: number; count: number };

export type CommissionSummary = {
  services: CommissionPart;
  products: CommissionPart;
  club: CommissionPart;
  totalCents: number;
  pendingCents: number;
  paidCents: number;
  pendingCount: number;
};

const emptyPart = (): CommissionPart => ({ grossCents: 0, netCents: 0, commissionCents: 0, count: 0 });

/** Bruto, líquido e comissão de serviços, produtos e clube; pendente e pago. */
export function summarizeCommissions(rows: CommissionRow[]): CommissionSummary {
  const services = emptyPart();
  const products = emptyPart();
  const club = emptyPart();
  let pendingCents = 0;
  let paidCents = 0;
  let pendingCount = 0;
  for (const r of rows) {
    if (r.amountCents !== r.serviceCommissionCents + r.productCommissionCents) throw new Error("Comissão com total diferente da soma das partes");
    if (r.kind === "CLUB") {
      club.grossCents += r.serviceGrossCents;
      club.netCents += r.serviceNetCents;
      club.commissionCents += r.serviceCommissionCents;
      club.count += 1;
    } else {
      if (r.serviceGrossCents > 0) {
        services.grossCents += r.serviceGrossCents;
        services.netCents += r.serviceNetCents;
        services.commissionCents += r.serviceCommissionCents;
        services.count += 1;
      }
      if (r.productGrossCents > 0) {
        products.grossCents += r.productGrossCents;
        products.netCents += r.productNetCents;
        products.commissionCents += r.productCommissionCents;
        products.count += 1;
      }
    }
    if (r.status === "PAID") paidCents += r.amountCents;
    else {
      pendingCents += r.amountCents;
      pendingCount += 1;
    }
  }
  return { services, products, club, totalCents: pendingCents + paidCents, pendingCents, paidCents, pendingCount };
}

/**
 * Trecho do mês anterior para comparar o ritmo: mês em andamento = do dia 1 até o mesmo dia do mês
 * anterior (limitado ao último dia dele); mês fechado = o mês anterior inteiro. Dias "aaaa-mm-dd".
 */
export function paceRange(input: { monthKey: string; todayKey: string; previousMonthKey: string; previousLastDay: string }): { start: string; end: string } {
  const { monthKey, todayKey, previousMonthKey, previousLastDay } = input;
  const start = `${previousMonthKey}-01`;
  if (todayKey.slice(0, 7) !== monthKey) return { start, end: previousLastDay };
  const sameDay = `${previousMonthKey}-${todayKey.slice(8, 10)}`;
  return { start, end: sameDay < previousLastDay ? sameDay : previousLastDay };
}
