import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { closedComandaColumns, clubOffer, itemsForMenuService, openComandaColumns, remainingCents } from "./comanda-flow";

describe("itemsForMenuService", () => {
  test("serviço comum vira ele mesmo, com o preço informado", () => {
    assert.deepEqual(itemsForMenuService({ id: "corte", category: "MAIN", priceCents: 4000, components: [] }), [
      { kind: "SERVICE", refId: "corte", category: "MAIN", quantity: 1, unitPriceCents: 4000, unitCostCents: null },
    ]);
  });

  test("combo vira os componentes, com o preço e a categoria de cada um", () => {
    const items = itemsForMenuService({
      id: "combo",
      category: "COMBO",
      priceCents: 5000,
      components: [
        { serviceId: "corte", category: "MAIN", priceCents: 4000 },
        { serviceId: "sobrancelha", category: "EXTRA", priceCents: 1000 },
      ],
    });
    assert.deepEqual(
      items.map((i) => [i.refId, i.category, i.unitPriceCents]),
      [
        ["corte", "MAIN", 4000],
        ["sobrancelha", "EXTRA", 1000],
      ],
    );
  });

  test("combo sem componentes ou com componente combo → erro", () => {
    assert.throws(() => itemsForMenuService({ id: "c", category: "COMBO", priceCents: 0, components: [] }), /sem componentes/);
    assert.throws(
      () => itemsForMenuService({ id: "c", category: "COMBO", priceCents: 0, components: [{ serviceId: "x", category: "COMBO", priceCents: 1 }] }),
      /também é combo/,
    );
  });
});

describe("colunas antigas da visita", () => {
  test("comanda aberta: marcador Pix sem taxa", () => {
    assert.deepEqual(openComandaColumns(9500), { paymentMethod: "PIX", feeBps: 0, feeCents: 0, netCents: 9500 });
  });

  test("fechada: forma do maior pagamento, soma das taxas e taxa média", () => {
    const cols = closedComandaColumns(10000, [
      { method: "PIX", amountCents: 4000, feeCents: 0 },
      { method: "CREDIT", amountCents: 6000, feeCents: 299 },
    ]);
    assert.deepEqual(cols, { paymentMethod: "CREDIT", feeBps: 299, feeCents: 299, netCents: 9701 });
  });

  test("empate no maior pagamento: o primeiro", () => {
    assert.equal(
      closedComandaColumns(8000, [
        { method: "CASH", amountCents: 4000, feeCents: 0 },
        { method: "PIX", amountCents: 4000, feeCents: 0 },
      ]).paymentMethod,
      "CASH",
    );
  });

  test("total 0 (clube): Pix de preenchimento e taxa 0", () => {
    assert.deepEqual(closedComandaColumns(0, []), { paymentMethod: "PIX", feeBps: 0, feeCents: 0, netCents: 0 });
  });

  test("pagamentos que não fecham com o total → erro", () => {
    assert.throws(() => closedComandaColumns(5000, [{ method: "PIX", amountCents: 4000, feeCents: 0 }]), /não fecham/);
  });
});

describe("remainingCents", () => {
  test("falta, sobra e campos vazios", () => {
    assert.equal(remainingCents(9500, [5000, null]), 4500);
    assert.equal(remainingCents(9500, [5000, 4500]), 0);
    assert.equal(remainingCents(9500, [10000]), -500);
  });
});

describe("clubOffer", () => {
  const sub = { cutsIncluded: 2, cutsUsed: 0, cycleStartKey: "2026-12-01", dueKey: "2026-12-31" };

  test("não assinante: null (o botão não aparece)", () => {
    assert.equal(clubOffer(null, "2026-12-12", false), null);
  });

  test("corte disponível: 'Corte 1 de 2' e depois 'Corte 2 de 2'", () => {
    assert.deepEqual(clubOffer(sub, "2026-12-12", false), { eligible: true, label: "Corte 1 de 2" });
    assert.deepEqual(clubOffer({ ...sub, cutsUsed: 1 }, "2026-12-12", false), { eligible: true, label: "Corte 2 de 2" });
  });

  test("sem corte, atrasado, antes do ciclo ou com produto: motivo", () => {
    assert.deepEqual(clubOffer({ ...sub, cutsUsed: 2 }, "2026-12-12", false), { eligible: false, reason: "Já usou os 2 cortes do ciclo" });
    assert.deepEqual(clubOffer(sub, "2027-01-01", false), { eligible: false, reason: "Mensalidade do clube atrasada" });
    assert.equal(clubOffer(sub, "2026-11-30", false)?.eligible, false);
    assert.deepEqual(clubOffer(sub, "2026-12-12", true), { eligible: false, reason: "Produto não entra no clube" });
  });

  test("o dia do vencimento ainda vale", () => {
    assert.equal(clubOffer(sub, "2026-12-31", false)?.eligible, true);
  });
});
