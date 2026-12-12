import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { periodTickets } from "./indicators";
import { MONTHLY_LINES, monthlyTable, type MonthlyIndicators } from "./monthly";

/** Indicadores de um mês a partir dos totais (em reais, como no canvas), com os TMs da regra. */
function month(rec: number, avulso: number, extra: number, produto: number, clients: number, occupancyPercent: number | null): MonthlyIndicators {
  const totals = {
    recurrenceCents: rec * 100,
    avulsoCents: avulso * 100,
    extraCents: extra * 100,
    productCents: produto * 100,
    totalCents: (rec + avulso + extra + produto) * 100,
  };
  return { ...totals, clients, occupancyPercent, tm: periodTickets(totals, clients) };
}

// Exemplo do canvas: setembro a novembro fechados, dezembro é o mês corrente.
const canvas = [
  { monthKey: "2026-12", indicators: month(1958, 6290, 920, 630, 148, 64) },
  { monthKey: "2026-09", indicators: month(0, 6300, 620, 410, 140, 58) },
  { monthKey: "2026-11", indicators: month(640, 6180, 650, 440, 151, 61) },
  { monthKey: "2026-10", indicators: month(0, 6020, 600, 395, 133, 55) },
];

describe("monthlyTable", () => {
  test("canvas: meses em ordem cronológica, Total e TMs de cada mês", () => {
    const t = monthlyTable(canvas, "2026-12");
    assert.deepEqual(t.months.map((m) => [m.monthKey, m.closed]), [
      ["2026-09", true],
      ["2026-10", true],
      ["2026-11", true],
      ["2026-12", false],
    ]);
    assert.deepEqual(t.months.map((m) => m.totalCents), [733000, 701500, 791000, 979800]);
    assert.deepEqual(t.months.map((m) => m.tmGeneralCents), [5236, 5274, 5238, 6620]);
    const dez = t.months[3];
    assert.equal(dez.tmServicesCents, 5573);
    assert.equal(dez.tmExtraCents, 622);
    assert.equal(dez.tmProductCents, 426);
    assert.equal(dez.occupancyPercent, 64);
  });

  test("canvas: média só dos meses fechados (dezembro fica fora)", () => {
    const t = monthlyTable(canvas, "2026-12");
    assert.equal(t.closedCount, 3);
    assert.deepEqual(t.average, {
      recurrenceCents: 21333, // (0 + 0 + 640) / 3 = 213,33
      avulsoCents: 616667,
      extraCents: 62333,
      productCents: 41500,
      totalCents: 741833,
      clients: 141,
      occupancyPercent: 58,
      tmGeneralCents: 5249,
      // O canvas mostra 45,15, mas pela regra (média dos TMs mensais já arredondados:
      // 45,00 / 45,26 / 45,17) dá 135,43 / 3 = 45,143 → 45,14. O canvas é só exemplo.
      tmServicesCents: 4514,
      tmExtraCents: 441,
      tmProductCents: 294,
    });
  });

  test("sem mês fechado: média null", () => {
    const t = monthlyTable([canvas[0]], "2026-12");
    assert.equal(t.average, null);
    assert.equal(t.closedCount, 0);
    assert.equal(t.months.length, 1);
    assert.deepEqual(monthlyTable([], "2026-12"), { months: [], average: null, closedCount: 0 });
  });

  test("mês futuro também fica fora da média", () => {
    const t = monthlyTable([...canvas, { monthKey: "2027-01", indicators: month(0, 0, 0, 0, 0, null) }], "2026-12");
    assert.equal(t.months.at(-1)!.monthKey, "2027-01");
    assert.equal(t.months.at(-1)!.closed, false);
    assert.equal(t.closedCount, 3);
  });

  test("ocupação: mês sem agenda aberta (null) fica fora da média da ocupação", () => {
    const t = monthlyTable(
      [
        { monthKey: "2026-09", indicators: month(0, 100, 0, 0, 2, 50) },
        { monthKey: "2026-10", indicators: month(0, 100, 0, 0, 2, null) },
      ],
      "2026-12",
    );
    assert.equal(t.average!.occupancyPercent, 50);
    const semAgenda = monthlyTable([{ monthKey: "2026-10", indicators: month(0, 100, 0, 0, 2, null) }], "2026-12");
    assert.equal(semAgenda.average!.occupancyPercent, null);
  });

  test("linhas na ordem da planilha", () => {
    assert.deepEqual(MONTHLY_LINES.map((l) => l.label), [
      "Recorrência",
      "Avulso",
      "Extra",
      "Produto",
      "Total",
      "Clientes",
      "Ocupação",
      "TM geral",
      "TM serviços",
      "TM extra",
      "TM produto",
    ]);
  });

  test("entradas inválidas", () => {
    assert.throws(() => monthlyTable([], "2026-13"), /currentMonthKey/);
    assert.throws(() => monthlyTable([{ monthKey: "2026-9", indicators: month(0, 1, 0, 0, 1, null) }], "2026-12"), /Mês inválido/);
    assert.throws(() => monthlyTable([canvas[1], canvas[1]], "2026-12"), /Mês repetido/);
    assert.throws(
      () => monthlyTable([{ monthKey: "2026-09", indicators: { ...month(0, 1, 0, 0, 1, null), clients: -1 } }], "2026-12"),
      /clients/,
    );
  });
});
