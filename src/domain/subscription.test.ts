import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { addMonthsToDayKey, cutsLeft, nextCycle, paymentDayLimits, savingsCents, situationLabel, subscriptionSituation } from "./subscription";

describe("addMonthsToDayKey", () => {
  test("mesma data no mês seguinte", () => {
    assert.equal(addMonthsToDayKey("2026-11-04", 1), "2026-12-04");
    assert.equal(addMonthsToDayKey("2026-12-15", 1), "2027-01-15");
    assert.equal(addMonthsToDayKey("2026-11-04", 0), "2026-11-04");
    assert.equal(addMonthsToDayKey("2026-11-04", 14), "2028-01-04");
    assert.equal(addMonthsToDayKey("2026-03-31", -1), "2026-02-28");
  });

  test("31/01 + 1 mês → último dia de fevereiro", () => {
    assert.equal(addMonthsToDayKey("2026-01-31", 1), "2026-02-28");
    assert.equal(addMonthsToDayKey("2028-01-31", 1), "2028-02-29");
    assert.equal(addMonthsToDayKey("2026-03-31", 1), "2026-04-30");
    assert.equal(addMonthsToDayKey("2026-01-30", 1), "2026-02-28");
  });

  test("entradas inválidas → erro", () => {
    assert.throws(() => addMonthsToDayKey("2026-02-31", 1), /dayKey/);
    assert.throws(() => addMonthsToDayKey("31/01/2026", 1), /dayKey/);
    assert.throws(() => addMonthsToDayKey("2026-01-31", 1.5), /inteiro/);
  });
});

describe("subscriptionSituation / situationLabel", () => {
  const due = "2026-11-10";
  const label = (today: string) => situationLabel(subscriptionSituation(due, today), due);

  test("vence hoje, amanhã, em N dias", () => {
    assert.deepEqual(subscriptionSituation(due, "2026-11-10"), { kind: "DUE_SOON", daysLeft: 0 });
    assert.equal(label("2026-11-10"), "Vence hoje");
    assert.equal(label("2026-11-09"), "Vence amanhã");
    assert.equal(label("2026-11-08"), "Vence em 2 dias");
    assert.deepEqual(subscriptionSituation(due, "2026-11-07"), { kind: "DUE_SOON", daysLeft: 3 });
    assert.equal(label("2026-11-07"), "Vence em 3 dias");
  });

  test("em dia acima de 3 dias", () => {
    assert.deepEqual(subscriptionSituation(due, "2026-11-06"), { kind: "OK", daysLeft: 4 });
    assert.equal(label("2026-11-06"), "Em dia");
    assert.equal(label("2026-10-10"), "Em dia");
  });

  test("atrasado depois do vencimento", () => {
    assert.deepEqual(subscriptionSituation(due, "2026-11-11"), { kind: "OVERDUE", daysLeft: -1 });
    assert.equal(label("2026-11-11"), "Atrasado");
    assert.deepEqual(subscriptionSituation(due, "2026-12-10"), { kind: "OVERDUE", daysLeft: -30 });
  });

  test("conta os dias certo na virada do mês e do ano", () => {
    assert.deepEqual(subscriptionSituation("2027-01-02", "2026-12-31"), { kind: "DUE_SOON", daysLeft: 2 });
    assert.deepEqual(subscriptionSituation("2026-03-01", "2026-02-28"), { kind: "DUE_SOON", daysLeft: 1 });
  });

  test("dia inválido → erro", () => {
    assert.throws(() => subscriptionSituation("2026-13-01", "2026-11-01"), /dueDayKey/);
    assert.throws(() => subscriptionSituation(due, "ontem"), /todayDayKey/);
  });
});

describe("paymentDayLimits", () => {
  test("renovação: do início do ciclo até hoje", () => {
    assert.deepEqual(paymentDayLimits("2026-11-05", "2026-12-12"), { min: "2026-11-05", max: "2026-12-12" });
  });
  test("já pagou adiantado (ciclo no futuro): só hoje", () => {
    assert.deepEqual(paymentDayLimits("2027-01-12", "2027-01-11"), { min: "2027-01-11", max: "2027-01-11" });
  });
  test("assinatura nova: até 1 mês atrás", () => {
    assert.deepEqual(paymentDayLimits(null, "2026-12-31"), { min: "2026-11-30", max: "2026-12-31" });
  });
});

describe("nextCycle", () => {
  test("primeira mensalidade: começa no dia do pagamento", () => {
    assert.deepEqual(nextCycle({ currentDueDayKey: null, paidDayKey: "2026-01-31" }), { cycleStart: "2026-01-31", dueDate: "2026-02-28" });
  });

  test("paga antes ou no vencimento: começa no vencimento atual", () => {
    assert.deepEqual(nextCycle({ currentDueDayKey: "2026-11-10", paidDayKey: "2026-11-07" }), {
      cycleStart: "2026-11-10",
      dueDate: "2026-12-10",
    });
    assert.deepEqual(nextCycle({ currentDueDayKey: "2026-11-10", paidDayKey: "2026-11-10" }), {
      cycleStart: "2026-11-10",
      dueDate: "2026-12-10",
    });
  });

  test("paga atrasada: começa no dia do pagamento", () => {
    assert.deepEqual(nextCycle({ currentDueDayKey: "2026-11-10", paidDayKey: "2026-11-15" }), {
      cycleStart: "2026-11-15",
      dueDate: "2026-12-15",
    });
  });

  test("dia inválido → erro", () => {
    assert.throws(() => nextCycle({ currentDueDayKey: "2026-11-31", paidDayKey: "2026-11-15" }), /currentDueDayKey/);
    assert.throws(() => nextCycle({ currentDueDayKey: null, paidDayKey: "" }), /paidDayKey/);
  });
});

describe("cutsLeft / savingsCents", () => {
  test("cortes restantes nunca negativos", () => {
    assert.equal(cutsLeft(2, 0), 2);
    assert.equal(cutsLeft(2, 2), 0);
    assert.equal(cutsLeft(2, 3), 0);
    assert.throws(() => cutsLeft(-1, 0), /cutsIncluded/);
  });

  test("economia do assinante", () => {
    assert.equal(savingsCents(8900, 2, 5000), 1100);
    assert.equal(savingsCents(12000, 2, 5000), -2000);
    assert.throws(() => savingsCents(8900, 2, 50.5), /singleCutPriceCents/);
  });
});
