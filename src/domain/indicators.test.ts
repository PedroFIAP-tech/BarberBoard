import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { changePercent, computeIndicators, periodTickets, type IndicatorComanda, type IndicatorItem, type IndicatorsInput } from "./indicators";

const corte: IndicatorItem = { group: "SERVICE", refId: "corte", name: "Corte", quantity: 1, totalCents: 4000, unitCostCents: null };
const barba: IndicatorItem = { group: "SERVICE", refId: "barba", name: "Barba", quantity: 1, totalCents: 4000, unitCostCents: null };
const sobrancelha: IndicatorItem = { group: "EXTRA", refId: "sobrancelha", name: "Sobrancelha", quantity: 1, totalCents: 1000, unitCostCents: null };
const selagem: IndicatorItem = { group: "EXTRA", refId: "selagem", name: "Selagem", quantity: 1, totalCents: 6000, unitCostCents: null };
const pomada: IndicatorItem = { group: "PRODUCT", refId: "pomada", name: "Pomada", quantity: 2, totalCents: 7000, unitCostCents: 1750 };
const oleo: IndicatorItem = { group: "PRODUCT", refId: "oleo", name: "Óleo", quantity: 1, totalCents: 3000, unitCostCents: null };

const comanda = (overrides: Partial<IndicatorComanda> = {}): IndicatorComanda => ({
  barberId: "luiz",
  dayKey: "2026-12-01", // terça
  totalCents: 4000,
  feeCents: 0,
  subscriptionVisit: false,
  unclassifiedCents: 0,
  menuItemName: "Corte",
  items: [corte],
  ...overrides,
});

const input = (overrides: Partial<IndicatorsInput> = {}): IndicatorsInput => ({
  comandas: [],
  recurrence: [],
  expensesCents: 0,
  openMinutes: 0,
  attendedMinutes: 0,
  barberId: null,
  ...overrides,
});

// Um período pequeno com tudo: Luiz (3 pagas, 1 de clube, 1 a classificar) e Paulo (1 paga).
const comandas: IndicatorComanda[] = [
  comanda({ totalCents: 5000, feeCents: 100, menuItemName: "Corte e sobrancelha", items: [corte, sobrancelha] }),
  comanda({ dayKey: "2026-12-02", totalCents: 11000, feeCents: 220, menuItemName: "Corte", items: [corte, pomada] }),
  comanda({
    dayKey: "2026-12-05",
    totalCents: 0,
    subscriptionVisit: true,
    menuItemName: "Corte e sobrancelha",
    items: [{ ...corte, totalCents: 0 }, { ...sobrancelha, totalCents: 0 }],
  }),
  comanda({ dayKey: "2026-12-05", totalCents: 6500, unclassifiedCents: 6500, menuItemName: null, items: [] }),
  comanda({ dayKey: "2026-12-06", totalCents: 13000, feeCents: 300, menuItemName: "Selagem", items: [barba, selagem, oleo] }),
  comanda({ barberId: "paulo", dayKey: "2026-12-04", totalCents: 5000, feeCents: 50, menuItemName: "Corte e sobrancelha", items: [corte, sobrancelha] }),
];

describe("computeIndicators", () => {
  test("período vazio: zeros, sem ocupação, sem lucro negativo inventado", () => {
    const r = computeIndicators(input());
    assert.equal(r.totalCents, 0);
    assert.equal(r.clients, 0);
    assert.deepEqual(r.tm, { generalCents: 0, servicesCents: 0, extraCents: 0, productCents: 0 });
    assert.deepEqual(r.paid, { count: 0, medianCents: 0, minCents: 0, maxCents: 0 });
    assert.equal(r.occupancyBps, null);
    assert.equal(r.occupancyPercent, null);
    assert.equal(r.profitCents, 0);
    assert.deepEqual(r.sources.map((s) => [s.key, s.percent]), [["AVULSO", 0], ["RECURRENCE", 0], ["EXTRA", 0], ["PRODUCT", 0]]);
    assert.deepEqual(r.weekdays, [0, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(r.extrasByType, []);
    assert.deepEqual(r.topMenuItems, []);
  });

  test("Unidade: grupos, Total com Recorrência e A classificar, clientes com clube", () => {
    const r = computeIndicators(
      input({
        comandas,
        recurrence: [
          { dayKey: "2026-12-01", amountCents: 8000, feeCents: 160 },
          { dayKey: "2026-12-10", amountCents: 8000, feeCents: 0 },
        ],
        expensesCents: 10000,
      }),
    );
    assert.equal(r.recurrenceCents, 16000);
    assert.equal(r.avulsoCents, 4000 * 3 + 0 + 4000); // 3 cortes pagos + 1 de clube (R$ 0) + barba
    assert.equal(r.extraCents, 1000 + 0 + 6000 + 1000);
    assert.equal(r.productCents, 7000 + 3000);
    assert.equal(r.unclassifiedCents, 6500);
    assert.equal(r.totalCents, 16000 + 16000 + 8000 + 10000 + 6500);
    assert.equal(r.clients, 6);
    assert.equal(r.paidClients, 5);
    assert.equal(r.clubVisits, 1);
  });

  test("TMs divididos por Clientes (inclusive clube), TM Serviços soma a Recorrência", () => {
    const r = computeIndicators(input({ comandas, recurrence: [{ dayKey: "2026-12-01", amountCents: 16000, feeCents: 0 }] }));
    // Total 56.500 / 6 = 9.416,7 · (16.000 + 16.000) / 6 = 5.333,3 · 8.000 / 6 = 1.333,3 · 10.000 / 6 = 1.666,7
    assert.deepEqual(r.tm, { generalCents: 9417, servicesCents: 5333, extraCents: 1333, productCents: 1667 });
  });

  test("taxas, custo dos produtos (sem custo fica fora) e lucro", () => {
    const r = computeIndicators(
      input({ comandas, recurrence: [{ dayKey: "2026-12-01", amountCents: 8000, feeCents: 160 }], expensesCents: 10000 }),
    );
    assert.equal(r.feesCents, 100 + 220 + 300 + 50 + 160);
    assert.equal(r.productCostCents, 2 * 1750); // óleo sem custo fica fora
    assert.equal(r.expensesCents, 10000);
    assert.equal(r.profitCents, r.totalCents - 830 - 3500 - 10000);
  });

  test("comandas pagas: fora clube e R$ 0; mediana par = média dos dois do meio", () => {
    const r = computeIndicators(input({ comandas: [...comandas, comanda({ totalCents: 0, unclassifiedCents: 0, items: [{ ...corte, totalCents: 0 }] })] }));
    // Pagas: 5.000, 11.000, 6.500, 13.000, 5.000 → ordenadas 5.000, 5.000, 6.500, 11.000, 13.000
    assert.deepEqual(r.paid, { count: 5, medianCents: 6500, minCents: 5000, maxCents: 13000 });

    const par = computeIndicators(input({ comandas: [comanda({ totalCents: 4000 }), comanda({ totalCents: 5001, items: [{ ...corte, totalCents: 5001 }] })] }));
    assert.equal(par.paid.medianCents, 4501); // (4.000 + 5.001) / 2 = 4.500,5 → 4.501
  });

  test("recorte por barbeiro: só as comandas dele, sem Recorrência, despesa e lucro", () => {
    const r = computeIndicators(
      input({
        comandas,
        recurrence: [{ dayKey: "2026-12-01", amountCents: 8000, feeCents: 160 }],
        expensesCents: 10000,
        barberId: "paulo",
      }),
    );
    assert.equal(r.recurrenceCents, 0);
    assert.equal(r.clients, 1);
    assert.equal(r.totalCents, 5000);
    assert.equal(r.feesCents, 50); // a taxa da mensalidade é da Unidade
    assert.equal(r.expensesCents, null);
    assert.equal(r.profitCents, null);
    assert.deepEqual(r.tm, { generalCents: 5000, servicesCents: 4000, extraCents: 1000, productCents: 0 });
  });

  test("barbeiro sem comandas no período: tudo zero", () => {
    const r = computeIndicators(input({ comandas, barberId: "outro" }));
    assert.equal(r.clients, 0);
    assert.equal(r.totalCents, 0);
  });

  test("ocupação em basis points e em percentual", () => {
    const r = computeIndicators(input({ openMinutes: 3000, attendedMinutes: 1742 }));
    assert.equal(r.occupancyBps, 5807); // 58,066…%
    assert.equal(r.occupancyPercent, 58);
    assert.equal(computeIndicators(input({ openMinutes: 0, attendedMinutes: 30 })).occupancyBps, null);
  });

  test("De onde veio: exemplo do canvas pelo maior resto (64, 20, 9, 7)", () => {
    const r = computeIndicators(
      input({
        comandas: [
          comanda({ totalCents: 629000, items: [{ ...corte, totalCents: 629000 }] }),
          comanda({ totalCents: 92000, items: [{ ...sobrancelha, totalCents: 92000 }] }),
          comanda({ totalCents: 63000, items: [{ ...oleo, totalCents: 63000 }] }),
        ],
        recurrence: [{ dayKey: "2026-12-01", amountCents: 195800, feeCents: 0 }],
      }),
    );
    assert.equal(r.totalCents, 979800);
    assert.deepEqual(r.sources.map((s) => [s.key, s.cents, s.percent]), [
      ["AVULSO", 629000, 64],
      ["RECURRENCE", 195800, 20],
      ["EXTRA", 92000, 9],
      ["PRODUCT", 63000, 7],
    ]);
  });

  test("De onde veio: A classificar só aparece quando > 0; parte minúscula nunca 0%; soma 100", () => {
    const r = computeIndicators(input({ comandas }));
    assert.deepEqual(r.sources.map((s) => s.key), ["AVULSO", "RECURRENCE", "EXTRA", "PRODUCT", "UNCLASSIFIED"]);
    assert.equal(r.sources.reduce((sum, s) => sum + s.percent, 0), 100);
    assert.equal(r.sources.find((s) => s.key === "RECURRENCE")!.percent, 0);

    const tiny = computeIndicators(
      input({
        comandas: [
          comanda({ totalCents: 1_000_000, items: [{ ...corte, totalCents: 1_000_000 }] }),
          comanda({ totalCents: 1, items: [{ ...sobrancelha, totalCents: 1 }] }),
        ],
      }),
    );
    assert.deepEqual(tiny.sources.map((s) => s.percent), [99, 0, 1, 0]);
  });

  test("extras por tipo somam quantidades (clube incluso), do mais vendido ao menos", () => {
    assert.deepEqual(computeIndicators(input({ comandas })).extrasByType, [
      { refId: "sobrancelha", name: "Sobrancelha", count: 3 },
      { refId: "selagem", name: "Selagem", count: 1 },
    ]);
    const mais = computeIndicators(input({ comandas: [...comandas, comanda({ totalCents: 18000, items: [{ ...selagem, quantity: 3, totalCents: 18000 }] })] }));
    assert.deepEqual(mais.extrasByType.map((e) => [e.name, e.count]), [["Selagem", 4], ["Sobrancelha", 3]]);
    const empate = computeIndicators(input({ comandas: [...comandas, comanda({ totalCents: 12000, items: [{ ...selagem, quantity: 2, totalCents: 12000 }] })] }));
    assert.deepEqual(empate.extrasByType.map((e) => [e.name, e.count]), [["Selagem", 3], ["Sobrancelha", 3]]);
  });

  test("Mais pedidos: decrescente, empate por nome, ignora sem nome", () => {
    const r = computeIndicators(input({ comandas }));
    assert.deepEqual(r.topMenuItems, [
      { name: "Corte e sobrancelha", count: 3 },
      { name: "Corte", count: 1 },
      { name: "Selagem", count: 1 },
    ]);
  });

  test("clientes por dia da semana (0 = domingo), inclusive clube", () => {
    const r = computeIndicators(input({ comandas }));
    // 01/12 ter, 02/12 qua, 04/12 sex, 05/12 sáb (2), 06/12 dom
    assert.deepEqual(r.weekdays, [1, 0, 1, 1, 0, 1, 2]);
  });

  test("entradas inválidas", () => {
    assert.throws(() => computeIndicators(input({ expensesCents: -1 })), /expensesCents/);
    assert.throws(() => computeIndicators(input({ openMinutes: 1.5 })), /openMinutes/);
    assert.throws(() => computeIndicators(input({ comandas: [comanda({ dayKey: "2026-02-31" })] })), /dayKey/);
    assert.throws(() => computeIndicators(input({ comandas: [comanda({ totalCents: 5000 })] })), /diferem do total/);
    assert.throws(
      () => computeIndicators(input({ comandas: [comanda({ subscriptionVisit: true, totalCents: 4000 })] })),
      /clube deve ter total 0/,
    );
    assert.throws(
      () => computeIndicators(input({ comandas: [comanda({ totalCents: 8000, unclassifiedCents: 4000 })] })),
      /a classificar não pode ter itens/,
    );
    assert.throws(() => computeIndicators(input({ recurrence: [{ dayKey: "2026-12-01", amountCents: -5, feeCents: 0 }] })), /amountCents/);
    assert.throws(() => computeIndicators(input({ barberId: "" })), /barberId/);
  });
});

describe("periodTickets", () => {
  test("0 sem clientes; arredonda ao centavo", () => {
    const totals = { recurrenceCents: 0, avulsoCents: 1000, extraCents: 0, productCents: 0, totalCents: 1000 };
    assert.deepEqual(periodTickets(totals, 0), { generalCents: 0, servicesCents: 0, extraCents: 0, productCents: 0 });
    assert.equal(periodTickets(totals, 3).generalCents, 333);
  });
});

describe("changePercent", () => {
  test("exemplo do canvas: 9.798 vs 7.910 → 24", () => {
    assert.equal(changePercent(979800, 791000), 24);
  });
  test("queda, sem mudança e anterior zero", () => {
    assert.equal(changePercent(791000, 979800), -19);
    assert.equal(changePercent(500, 500), 0);
    assert.equal(changePercent(500, 0), null);
  });
  test("anterior negativo (lucro): subir é positivo", () => {
    assert.equal(changePercent(-500, -1000), 50);
  });
  test("meio arredonda para longe do zero nos dois sentidos", () => {
    assert.equal(changePercent(1005, 1000), 1); // 0,5% → 1
    assert.equal(changePercent(995, 1000), -1); // −0,5% → −1
  });
});
