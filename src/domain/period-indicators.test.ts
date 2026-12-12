import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { IndicatorComanda } from "./indicators";
import { dayOccupancy, indicatorsInRange, type PeriodDataset } from "./period-indicators";

const corte = (cents: number) => ({ group: "SERVICE" as const, refId: "corte", name: "Corte", quantity: 1, totalCents: cents, unitCostCents: null });

const comanda = (barberId: string, dayKey: string, totalCents: number, feeCents = 0): IndicatorComanda => ({
  barberId,
  dayKey,
  totalCents,
  feeCents,
  subscriptionVisit: false,
  unclassifiedCents: 0,
  menuItemName: "Corte",
  items: [corte(totalCents)],
});

const data: PeriodDataset = {
  comandas: [comanda("luiz", "2026-11-28", 4000, 100), comanda("luiz", "2026-12-01", 5000, 50), comanda("paulo", "2026-12-02", 4000)],
  recurrence: [
    { dayKey: "2026-11-30", amountCents: 8900, feeCents: 0 },
    { dayKey: "2026-12-03", amountCents: 8900, feeCents: 177 },
  ],
  expenses: [
    { dayKey: "2026-11-05", amountCents: 1000 },
    { dayKey: "2026-12-05", amountCents: 2000 },
  ],
  occupancy: [
    { barberId: "luiz", dayKey: "2026-12-01", openMinutes: 540, attendedMinutes: 270 },
    { barberId: "paulo", dayKey: "2026-12-01", openMinutes: 540, attendedMinutes: 0 },
    { barberId: "luiz", dayKey: "2026-11-28", openMinutes: 540, attendedMinutes: 540 },
  ],
};

describe("indicatorsInRange", () => {
  test("Unidade no mês: só o que está dentro do intervalo, com recorrência e despesas", () => {
    const r = indicatorsInRange(data, { start: "2026-12-01", end: "2026-12-31" }, null);
    assert.equal(r.clients, 2);
    assert.equal(r.recurrenceCents, 8900);
    assert.equal(r.totalCents, 5000 + 4000 + 8900);
    assert.equal(r.feesCents, 50 + 177);
    assert.equal(r.expensesCents, 2000);
    assert.equal(r.profitCents, 17900 - 227 - 2000);
    assert.equal(r.occupancyPercent, 25); // 270 de 1080
  });

  test("barbeiro: só as comandas e a agenda dele; sem recorrência nem lucro", () => {
    const r = indicatorsInRange(data, { start: "2026-12-01", end: "2026-12-31" }, "luiz");
    assert.equal(r.clients, 1);
    assert.equal(r.recurrenceCents, 0);
    assert.equal(r.totalCents, 5000);
    assert.equal(r.profitCents, null);
    assert.equal(r.occupancyPercent, 50);
  });

  test("limites inclusivos e intervalo invertido", () => {
    assert.equal(indicatorsInRange(data, { start: "2026-11-28", end: "2026-11-28" }, null).clients, 1);
    assert.throws(() => indicatorsInRange(data, { start: "2026-12-02", end: "2026-12-01" }, null));
  });
});

describe("dayOccupancy", () => {
  const work = [
    { start: 540, end: 720 },
    { start: 780, end: 1140 },
  ]; // 09–12 e 13–19 = 540 min

  test("sem bloqueio: aberto = faixas; atendido = interseção com as faixas", () => {
    // 11:30–12:30 só conta até 12:00; 13:00–13:45 conta inteiro.
    assert.deepEqual(dayOccupancy({ workRanges: work, blocks: [], attended: [{ start: 690, end: 750 }, { start: 780, end: 825 }] }), {
      openMinutes: 540,
      attendedMinutes: 75,
    });
  });

  test("bloqueio sai do aberto e o atendimento no bloqueio não conta (nunca passa de 100%)", () => {
    const r = dayOccupancy({ workRanges: work, blocks: [{ start: 540, end: 720 }], attended: [{ start: 600, end: 660 }, { start: 780, end: 840 }] });
    assert.deepEqual(r, { openMinutes: 360, attendedMinutes: 60 });
  });

  test("folga do dia inteiro: nada aberto", () => {
    assert.deepEqual(dayOccupancy({ workRanges: work, blocks: [{ start: 0, end: 1440 }], attended: [] }), { openMinutes: 0, attendedMinutes: 0 });
  });

  test("atendimentos sobrepostos contam uma vez", () => {
    assert.equal(dayOccupancy({ workRanges: work, blocks: [], attended: [{ start: 540, end: 600 }, { start: 570, end: 630 }] }).attendedMinutes, 90);
  });
});
