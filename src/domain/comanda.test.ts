import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  applyDiscount,
  canUndoClose,
  clubCheckout,
  comandaTotals,
  settlePayments,
  type ComandaItemInput,
  type FeeLookup,
  type PaymentInput,
} from "./comanda";

const servico = (unitPriceCents: number, overrides: Partial<ComandaItemInput> = {}): ComandaItemInput => ({
  kind: "SERVICE",
  refId: "servico-1",
  category: "MAIN",
  quantity: 1,
  unitPriceCents,
  unitCostCents: null,
  ...overrides,
});
const produto = (unitPriceCents: number, overrides: Partial<ComandaItemInput> = {}): ComandaItemInput => ({
  kind: "PRODUCT",
  refId: "produto-1",
  category: null,
  quantity: 1,
  unitPriceCents,
  unitCostCents: 1000,
  ...overrides,
});

// Taxas cadastradas: Pix 0,99%, Débito 1,99%, Crédito 1x 3,49% e 2x 4,99% (3x não cadastrado).
const fees: FeeLookup = (method, installments) => {
  if (method === "PIX") return 99;
  if (method === "DEBIT") return 199;
  if (method === "CREDIT") return ({ 1: 349, 2: 499 } as Record<number, number>)[installments];
  return undefined;
};
const pay = (method: PaymentInput["method"], amountCents: number, installments = 1): PaymentInput => ({ method, amountCents, installments });

describe("comandaTotals", () => {
  test("itens, desconto e total", () => {
    assert.deepEqual(comandaTotals([servico(4000), servico(1000, { category: "EXTRA" }), produto(3500, { quantity: 2 })], 500), {
      itemsCents: 12000,
      discountCents: 500,
      totalCents: 11500,
    });
    assert.deepEqual(comandaTotals([], 0), { itemsCents: 0, discountCents: 0, totalCents: 0 });
  });

  test("desconto igual aos itens zera a comanda", () => {
    assert.equal(comandaTotals([servico(4000)], 4000).totalCents, 0);
  });

  test("desconto inválido → erro", () => {
    assert.throws(() => comandaTotals([servico(4000)], 4001), /não pode passar do valor dos itens \(R\$ 40,00\)/);
    assert.throws(() => comandaTotals([servico(4000)], -1), /discountCents/);
    assert.throws(() => comandaTotals([servico(4000)], 10.5), /discountCents/);
  });

  test("itens inválidos → erro", () => {
    assert.throws(() => comandaTotals([servico(4000, { quantity: 0 })], 0), /quantity/);
    assert.throws(() => comandaTotals([servico(-1)], 0), /unitPriceCents/);
    assert.throws(() => comandaTotals([servico(4000, { category: null })], 0), /categoria MAIN ou EXTRA/);
    assert.throws(() => comandaTotals([produto(3500, { category: "MAIN" })], 0), /produto não tem categoria/);
    assert.throws(() => comandaTotals([produto(3500, { unitCostCents: -5 })], 0), /unitCostCents/);
    assert.throws(() => comandaTotals([servico(4000, { refId: "" })], 0), /refId/);
  });
});

describe("applyDiscount", () => {
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

  test("sem desconto: total de cada item", () => {
    assert.deepEqual(applyDiscount([servico(4000), produto(3500, { quantity: 2 })], 0), [4000, 7000]);
  });

  test("rateio proporcional exato", () => {
    assert.deepEqual(applyDiscount([servico(4000), servico(1000, { category: "EXTRA" })], 500), [3600, 900]);
  });

  test("sobra de centavo: empate fica com o item de menor índice", () => {
    const totals = applyDiscount([servico(1000), servico(1000), servico(1000)], 100);
    assert.deepEqual(totals, [966, 967, 967]);
    assert.equal(sum(totals), 2900);
  });

  test("sobra de centavo: vai para o maior resto", () => {
    const totals = applyDiscount([servico(3333), servico(3333), servico(3334)], 1000);
    assert.deepEqual(totals, [3000, 3000, 3000]);
  });

  test("a soma sempre dá itens − desconto, sem item negativo", () => {
    const items = [servico(4000), servico(1000, { category: "EXTRA" }), produto(3500), servico(1, { refId: "x" }), produto(0)];
    for (let discount = 0; discount <= 8501; discount += 37) {
      const totals = applyDiscount(items, discount);
      assert.equal(sum(totals), 8501 - discount, `desconto ${discount}`);
      assert.ok(totals.every((t, i) => t >= 0 && t <= [4000, 1000, 3500, 1, 0][i]), `desconto ${discount}`);
    }
    assert.deepEqual(applyDiscount(items, 8501), [0, 0, 0, 0, 0]);
  });

  test("desconto acima dos itens → erro", () => {
    assert.throws(() => applyDiscount([servico(4000)], 5000), /não pode passar/);
    assert.throws(() => applyDiscount([], 1), /não pode passar/);
  });
});

describe("settlePayments", () => {
  test("um pagamento com taxa", () => {
    const r = settlePayments(4590, [pay("DEBIT", 4590)], fees);
    assert.ok(r.ok);
    assert.deepEqual(r.payments, [{ method: "DEBIT", installments: 1, amountCents: 4590, feeBps: 199, feeCents: 91, netCents: 4499 }]);
    assert.deepEqual([r.feeCents, r.netCents], [91, 4499]);
  });

  test("dividido em Pix, dinheiro e crédito 2x", () => {
    const r = settlePayments(10000, [pay("PIX", 3000), pay("CASH", 2000), pay("CREDIT", 5000, 2)], fees);
    assert.ok(r.ok);
    assert.deepEqual(
      r.payments.map((p) => [p.method, p.feeBps, p.feeCents, p.netCents]),
      [
        ["PIX", 99, 30, 2970],
        ["CASH", 0, 0, 2000],
        ["CREDIT", 499, 250, 4750],
      ],
    );
    assert.deepEqual([r.feeCents, r.netCents], [280, 9720]);
  });

  test("dinheiro com taxa cadastrada usa a taxa", () => {
    const r = settlePayments(1000, [pay("CASH", 1000)], () => 100);
    assert.ok(r.ok);
    assert.equal(r.feeCents, 10);
  });

  test("soma diferente do total: diz quanto falta ou sobra", () => {
    assert.deepEqual(settlePayments(5000, [pay("PIX", 4000)], fees), { ok: false, error: "Faltam R$ 10,00" });
    assert.deepEqual(settlePayments(5000, [pay("PIX", 4850)], fees), { ok: false, error: "Falta R$ 1,50" });
    assert.deepEqual(settlePayments(5000, [pay("PIX", 3000), pay("CASH", 2500)], fees), { ok: false, error: "Sobram R$ 5,00" });
    assert.deepEqual(settlePayments(5000, [pay("PIX", 5001)], fees), { ok: false, error: "Sobra R$ 0,01" });
    assert.deepEqual(settlePayments(150000, [pay("PIX", 10000)], fees), { ok: false, error: "Faltam R$ 1.400,00" });
  });

  test("parcela sem taxa cadastrada", () => {
    assert.deepEqual(settlePayments(9000, [pay("CREDIT", 9000, 3)], fees), { ok: false, error: "Cadastre a taxa de Crédito em 3x" });
    assert.deepEqual(settlePayments(9000, [pay("DEBIT", 9000)], () => undefined), { ok: false, error: "Cadastre a taxa de Débito" });
    assert.deepEqual(settlePayments(9000, [pay("CASH", 9000)], () => undefined).ok, true);
  });

  test("parcelas e valores inválidos", () => {
    assert.match((settlePayments(9000, [pay("PIX", 9000, 2)], fees) as { error: string }).error, /Só o Crédito pode ser parcelado/);
    assert.match((settlePayments(9000, [pay("CREDIT", 9000, 13)], fees) as { error: string }).error, /Parcelas devem ser de 1 a 12/);
    assert.match((settlePayments(9000, [pay("CREDIT", 9000, 0)], fees) as { error: string }).error, /Parcelas/);
    assert.match((settlePayments(9000, [pay("PIX", 9000), pay("CASH", 0)], fees) as { error: string }).error, /maior que zero/);
    assert.match((settlePayments(9000, [pay("PIX", 9000.5)], fees) as { error: string }).error, /maior que zero/);
  });

  test("de 1 a 4 pagamentos", () => {
    assert.deepEqual(settlePayments(4000, [], fees), { ok: false, error: "Informe a forma de pagamento" });
    const five = [pay("PIX", 800), pay("PIX", 800), pay("CASH", 800), pay("CASH", 800), pay("DEBIT", 800)];
    assert.deepEqual(settlePayments(4000, five, fees), { ok: false, error: "No máximo 4 pagamentos por comanda" });
    assert.equal(settlePayments(4000, five.slice(0, 4).map((p) => ({ ...p, amountCents: 1000 })), fees).ok, true);
  });

  test("total 0 (cortesia): lista vazia, recusa pagamento", () => {
    assert.deepEqual(settlePayments(0, [], fees), { ok: true, payments: [], feeCents: 0, netCents: 0 });
    assert.equal(settlePayments(0, [pay("PIX", 100)], fees).ok, false);
  });

  test("total inválido → erro", () => {
    assert.throws(() => settlePayments(-1, [], fees), /totalCents/);
  });
});

describe("clubCheckout", () => {
  const ativo = { active: true, cutsIncluded: 2, cutsUsedInCycle: 0 };

  test("assinante ativo com corte disponível: tudo a 0 e consome 1 corte", () => {
    assert.deepEqual(clubCheckout({ items: [servico(4000), servico(4000, { refId: "barba" })], subscription: ativo }), {
      ok: true,
      itemTotals: [0, 0],
      cutsUsedAfter: 1,
    });
    assert.deepEqual(clubCheckout({ items: [servico(4000)], subscription: { ...ativo, cutsUsedInCycle: 1 } }), {
      ok: true,
      itemTotals: [0],
      cutsUsedAfter: 2,
    });
  });

  test("sem assinatura, inativo ou sem corte", () => {
    assert.deepEqual(clubCheckout({ items: [servico(4000)], subscription: null }), { ok: false, error: "Cliente não é assinante do clube" });
    assert.deepEqual(clubCheckout({ items: [servico(4000)], subscription: { ...ativo, active: false } }), {
      ok: false,
      error: "Assinatura do clube inativa: finalize em outra forma",
    });
    assert.deepEqual(clubCheckout({ items: [servico(4000)], subscription: { ...ativo, cutsUsedInCycle: 2 } }), {
      ok: false,
      error: "Sem cortes disponíveis no ciclo: finalize em outra forma",
    });
    assert.equal(clubCheckout({ items: [servico(4000)], subscription: { ...ativo, cutsIncluded: 0 } }).ok, false);
  });

  test("com produto não entra no clube", () => {
    assert.deepEqual(clubCheckout({ items: [servico(4000), produto(3500)], subscription: ativo }), {
      ok: false,
      error: "Produto não entra no clube: finalize em outra forma",
    });
  });

  test("precisa de pelo menos 1 serviço", () => {
    assert.deepEqual(clubCheckout({ items: [], subscription: ativo }), { ok: false, error: "A comanda de clube precisa de pelo menos 1 serviço" });
  });

  test("assinatura inválida → erro", () => {
    assert.throws(() => clubCheckout({ items: [servico(4000)], subscription: { ...ativo, cutsUsedInCycle: -1 } }), /cutsUsedInCycle/);
  });
});

describe("canUndoClose", () => {
  test("só no mesmo dia", () => {
    assert.equal(canUndoClose("2026-11-04", "2026-11-04"), true);
    assert.equal(canUndoClose("2026-11-03", "2026-11-04"), false);
    assert.equal(canUndoClose("2026-11-05", "2026-11-04"), false);
  });

  test("dia inválido → erro", () => {
    assert.throws(() => canUndoClose("04/11/2026", "2026-11-04"), /Dia inválido/);
    assert.throws(() => canUndoClose("2026-11-04", "2026-02-31"), /Dia inválido/);
  });
});
