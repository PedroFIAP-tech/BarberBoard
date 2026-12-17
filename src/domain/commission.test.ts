import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  applyBps,
  clubCommission,
  comandaCommission,
  effectiveRule,
  paceRange,
  roleNeverEarnsCommission,
  ruleForMonth,
  splitFee,
  summarizeCommissions,
  type CommissionLine,
  type CommissionRuleValue,
} from "./commission";

const LUIZ: CommissionRuleValue = { validFromMonth: "2026-12", serviceBps: 6000, productBps: 1000, deductProductCost: true };
const service = (totalCents: number): CommissionLine => ({ group: "SERVICE", totalCents, quantity: 1, unitCostCents: null });
const product = (totalCents: number, unitCostCents: number | null, quantity = 1): CommissionLine => ({ group: "PRODUCT", totalCents, quantity, unitCostCents });

describe("quem recebe comissão", () => {
  test("só barbeiro com regra: Paulo (dono), OWNER e ADMIN nunca, mesmo com regra", () => {
    assert.equal(roleNeverEarnsCommission("OWNER"), true);
    assert.equal(roleNeverEarnsCommission("ADMIN"), true);
    assert.equal(roleNeverEarnsCommission("BARBER"), false);
    assert.equal(roleNeverEarnsCommission(null), false);

    assert.deepEqual(effectiveRule({ role: "BARBER", rules: [LUIZ], monthKey: "2026-12" }), LUIZ);
    // Conta do Luiz ainda não entrou no app: vale a regra do barbeiro.
    assert.deepEqual(effectiveRule({ role: null, rules: [LUIZ], monthKey: "2026-12" }), LUIZ);
    // Paulo é dono: regra cadastrada por engano não vale.
    assert.equal(effectiveRule({ role: "OWNER", rules: [LUIZ], monthKey: "2026-12" }), null);
    assert.equal(effectiveRule({ role: "ADMIN", rules: [LUIZ], monthKey: "2026-12" }), null);
    // Sem regra: nada.
    assert.equal(effectiveRule({ role: "BARBER", rules: [], monthKey: "2026-12" }), null);
    assert.equal(comandaCommission({ lines: [service(5000)], feeCents: 0, rule: null }), null);
    assert.equal(clubCommission({ amountCents: 8900, feeCents: 0, rule: null }), null);
  });

  test("vigência: a regra mais recente que já começou; antes da primeira, nenhuma", () => {
    const later = { ...LUIZ, validFromMonth: "2027-02", serviceBps: 5000 };
    assert.equal(ruleForMonth([LUIZ, later], "2026-11"), null);
    assert.equal(ruleForMonth([LUIZ, later], "2026-12")?.serviceBps, 6000);
    assert.equal(ruleForMonth([later, LUIZ], "2027-01")?.serviceBps, 6000);
    assert.equal(ruleForMonth([LUIZ, later], "2027-03")?.serviceBps, 5000);
    assert.throws(() => ruleForMonth([LUIZ], "2026-13"));
    assert.throws(() => ruleForMonth([{ ...LUIZ, serviceBps: 10_001 }], "2026-12"));
  });
});

describe("base líquida da comanda", () => {
  test("Corte R$ 50 no Pix sem taxa: 60% de 50 = R$ 30", () => {
    const c = comandaCommission({ lines: [service(5000)], feeCents: 0, rule: LUIZ })!;
    assert.equal(c.serviceGrossCents, 5000);
    assert.equal(c.serviceNetCents, 5000);
    assert.equal(c.serviceCommissionCents, 3000);
    assert.equal(c.amountCents, 3000);
    assert.equal(c.productCommissionCents, 0);
  });

  test("taxa da maquininha sai da base (crédito 4,99% de R$ 50 = R$ 2,50 → base R$ 47,50 → R$ 28,50)", () => {
    const c = comandaCommission({ lines: [service(5000)], feeCents: 250, rule: LUIZ })!;
    assert.equal(c.serviceNetCents, 4750);
    assert.equal(c.serviceCommissionCents, 2850);
  });

  test("desconto já vem rateado nos itens: a base é o cobrado, não o preço de tabela", () => {
    // Corte 50 + Sobrancelha 10 com R$ 6 de desconto → itens 45 + 9 = 54; taxa 1% = 54 centavos.
    const c = comandaCommission({ lines: [service(4500), service(900)], feeCents: 54, rule: LUIZ })!;
    assert.equal(c.serviceGrossCents, 5400);
    assert.equal(c.serviceNetCents, 5346);
    assert.equal(c.serviceCommissionCents, applyBps(5346, 6000));
  });

  test("combo vira principal + extra: os dois são serviço (60%)", () => {
    // Corte e barba (R$ 90) = Corte 50 + Barba 40, débito 1,99% = R$ 1,79.
    const c = comandaCommission({ lines: [service(5000), service(4000)], feeCents: 179, rule: LUIZ })!;
    assert.equal(c.serviceGrossCents, 9000);
    assert.equal(c.serviceNetCents, 9000 - 179);
    assert.equal(c.serviceCommissionCents, Math.round((8821 * 6000) / 10000));
    assert.equal(c.productGrossCents, 0);
  });

  test("produto com custo: desconta taxa rateada e custo; 10%", () => {
    // Corte 50 + pomada 40 (custo 15), taxa 90 centavos rateada 50/40 → 50 e 40.
    const c = comandaCommission({ lines: [service(5000), product(4000, 1500)], feeCents: 90, rule: LUIZ })!;
    assert.deepEqual(splitFee([5000, 4000], 90), [50, 40]);
    assert.equal(c.serviceNetCents, 4950);
    assert.equal(c.productGrossCents, 4000);
    assert.equal(c.productNetCents, 4000 - 40 - 1500);
    assert.equal(c.productCommissionCents, 246); // 10% de 24,60
    assert.equal(c.serviceCommissionCents, 2970);
    assert.equal(c.amountCents, 2970 + 246);
  });

  test("produto sem custo cadastrado, ou regra que não desconta o custo", () => {
    const noCost = comandaCommission({ lines: [product(4000, null)], feeCents: 0, rule: LUIZ })!;
    assert.equal(noCost.productNetCents, 4000);
    assert.equal(noCost.productCommissionCents, 400);
    const keepCost = comandaCommission({ lines: [product(4000, 1500, 2)], feeCents: 0, rule: { ...LUIZ, deductProductCost: false } })!;
    assert.equal(keepCost.productNetCents, 4000);
    const withCost = comandaCommission({ lines: [product(4000, 1500, 2)], feeCents: 0, rule: LUIZ })!;
    assert.equal(withCost.productNetCents, 1000); // 40 − 2 × 15
    // Custo maior que o cobrado: base 0, nunca negativa.
    assert.equal(comandaCommission({ lines: [product(1000, 1500)], feeCents: 0, rule: LUIZ })!.productNetCents, 0);
  });

  test("comanda de R$ 0 (clube ou cortesia) não gera comissão", () => {
    assert.equal(comandaCommission({ lines: [service(0), service(0)], feeCents: 0, rule: LUIZ }), null);
  });

  test("a taxa rateada sempre soma a taxa inteira", () => {
    const parts = splitFee([3333, 3333, 3334], 100);
    assert.equal(parts.reduce((a, b) => a + b, 0), 100);
    assert.deepEqual(splitFee([0, 0], 0), [0, 0]);
    assert.throws(() => splitFee([100], 101));
  });
});

describe("mudança de % no meio do mês", () => {
  test("a % fica congelada em cada comanda: as de antes da troca seguem com a antiga", () => {
    const before = comandaCommission({ lines: [service(5000)], feeCents: 0, rule: LUIZ })!;
    // O dono troca a % do mesmo mês (a regra do mês passa a ser 50%).
    const changed = { ...LUIZ, serviceBps: 5000 };
    const after = comandaCommission({ lines: [service(5000)], feeCents: 0, rule: ruleForMonth([changed], "2026-12") })!;
    assert.equal(before.serviceBps, 6000);
    assert.equal(before.amountCents, 3000);
    assert.equal(after.serviceBps, 5000);
    assert.equal(after.amountCents, 2500);
    const month = summarizeCommissions([
      { ...before, kind: "COMANDA", status: "PENDING", dayKey: "2026-12-05" },
      { ...after, kind: "COMANDA", status: "PENDING", dayKey: "2026-12-20" },
    ]);
    assert.equal(month.services.commissionCents, 5500);
  });
});

describe("clube por assinante", () => {
  test("o responsável recebe a % de serviços sobre a mensalidade líquida (R$ 89 no Pix = R$ 53,40)", () => {
    const c = clubCommission({ amountCents: 8900, feeCents: 0, rule: LUIZ })!;
    assert.equal(c.serviceNetCents, 8900);
    assert.equal(c.amountCents, 5340);
    const debit = clubCommission({ amountCents: 8900, feeCents: 177, rule: LUIZ })!;
    assert.equal(debit.serviceNetCents, 8723);
    assert.equal(debit.amountCents, Math.round((8723 * 6000) / 10000));
    assert.equal(debit.productCommissionCents, 0);
  });

  test("responsável dono (Paulo) não recebe", () => {
    assert.equal(clubCommission({ amountCents: 8900, feeCents: 0, rule: effectiveRule({ role: "OWNER", rules: [LUIZ], monthKey: "2026-12" }) }), null);
  });
});

describe("resumo e ritmo", () => {
  test("serviços, produtos e clube separados; pendente e pago", () => {
    const a = comandaCommission({ lines: [service(5000), product(4000, null)], feeCents: 0, rule: LUIZ })!;
    const club = clubCommission({ amountCents: 8900, feeCents: 0, rule: LUIZ })!;
    const s = summarizeCommissions([
      { ...a, kind: "COMANDA", status: "PAID", dayKey: "2026-12-02" },
      { ...club, kind: "CLUB", status: "PENDING", dayKey: "2026-12-03" },
    ]);
    assert.deepEqual(s.services, { grossCents: 5000, netCents: 5000, commissionCents: 3000, count: 1 });
    assert.deepEqual(s.products, { grossCents: 4000, netCents: 4000, commissionCents: 400, count: 1 });
    assert.deepEqual(s.club, { grossCents: 8900, netCents: 8900, commissionCents: 5340, count: 1 });
    assert.equal(s.paidCents, 3400);
    assert.equal(s.pendingCents, 5340);
    assert.equal(s.totalCents, 8740);
    assert.equal(s.pendingCount, 1);
  });

  test("ritmo: mês em andamento compara com o mesmo trecho do mês passado", () => {
    assert.deepEqual(paceRange({ monthKey: "2026-12", todayKey: "2026-12-17", previousMonthKey: "2026-11", previousLastDay: "2026-11-30" }), { start: "2026-11-01", end: "2026-11-17" });
    // 31 de março → fevereiro só vai até 28.
    assert.deepEqual(paceRange({ monthKey: "2027-03", todayKey: "2027-03-31", previousMonthKey: "2027-02", previousLastDay: "2027-02-28" }), { start: "2027-02-01", end: "2027-02-28" });
    // Mês fechado: o mês anterior inteiro.
    assert.deepEqual(paceRange({ monthKey: "2026-11", todayKey: "2026-12-17", previousMonthKey: "2026-10", previousLastDay: "2026-10-31" }), { start: "2026-10-01", end: "2026-10-31" });
  });
});
