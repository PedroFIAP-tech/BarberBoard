import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { bookingMarks, clampKey, dayText, disabledReason, monthLimits, monthsOfYear, moveDay, moveMonth, shiftMonthOfDay, withinLimits, type DayRules } from "./date-picker";

describe("disabledReason", () => {
  const rules: DayRules = { min: "2026-12-15", max: "2027-01-13" };
  it("limites são inclusivos", () => {
    assert.equal(disabledReason("2026-12-14", rules), "antes");
    assert.equal(disabledReason("2026-12-15", rules), null);
    assert.equal(disabledReason("2027-01-13", rules), null);
    assert.equal(disabledReason("2027-01-14", rules), "depois");
  });
  it("sem limites, qualquer dia pode", () => {
    assert.equal(disabledReason("2020-01-01", {}), null);
    assert.equal(disabledReason("2030-01-01", { min: "2026-12-15" }), null);
    assert.equal(disabledReason("2020-01-01", { max: "2026-12-15" }), null);
  });
  it("fechado só desabilita quando a tela pede; nas de consulta só é marcado", () => {
    const marks = { "2026-12-21": "fechado" } as const;
    assert.equal(disabledReason("2026-12-21", { ...rules, marks, disableClosed: true }), "fechado");
    assert.equal(disabledReason("2026-12-21", { ...rules, marks }), null);
  });
  it("sem horário livre desabilita; as outras lotações não", () => {
    const marks = { "2026-12-16": "sem-horario", "2026-12-17": "livre", "2026-12-18": "lotado" } as const;
    assert.equal(disabledReason("2026-12-16", { ...rules, marks }), "sem-horario");
    assert.equal(disabledReason("2026-12-17", { ...rules, marks }), null);
    assert.equal(disabledReason("2026-12-18", { ...rules, marks, disableClosed: true }), null);
  });
  it("fora do limite vale mais que a marca", () => {
    assert.equal(disabledReason("2026-12-14", { ...rules, marks: { "2026-12-14": "livre" } }), "antes");
  });
});

describe("limites", () => {
  it("clampKey e withinLimits servem para dia e mês", () => {
    assert.equal(clampKey("2026-12-01", { min: "2026-12-15" }), "2026-12-15");
    assert.equal(clampKey("2027-03", { max: "2026-12" }), "2026-12");
    assert.equal(clampKey("2026-12-20", {}), "2026-12-20");
    assert.equal(withinLimits("2026-12", { min: "2026-12", max: "2026-12" }), true);
    assert.equal(withinLimits("2027-01", { max: "2026-12" }), false);
  });
  it("monthLimits", () => {
    assert.deepEqual(monthLimits({ min: "2026-12-15", max: "2027-01-13" }), { min: "2026-12", max: "2027-01" });
    assert.deepEqual(monthLimits({}), { min: undefined, max: undefined });
  });
  it("mudar de mês usa o último dia do mês curto e para no limite", () => {
    assert.equal(shiftMonthOfDay("2026-01-31", 1, {}), "2026-02-28");
    assert.equal(shiftMonthOfDay("2026-12-20", 1, { max: "2027-01-13" }), "2027-01-13");
    assert.equal(shiftMonthOfDay("2027-01-10", -1, { min: "2026-12-15" }), "2026-12-15");
  });
});

describe("teclado", () => {
  it("dias: setas, semana e mês", () => {
    const day = "2026-12-15"; // terça
    assert.equal(moveDay(day, "ArrowLeft", {}), "2026-12-14");
    assert.equal(moveDay(day, "ArrowRight", {}), "2026-12-16");
    assert.equal(moveDay(day, "ArrowUp", {}), "2026-12-08");
    assert.equal(moveDay(day, "ArrowDown", {}), "2026-12-22");
    assert.equal(moveDay(day, "Home", {}), "2026-12-13");
    assert.equal(moveDay(day, "End", {}), "2026-12-19");
    assert.equal(moveDay(day, "PageDown", {}), "2027-01-15");
    assert.equal(moveDay(day, "PageUp", {}), "2026-11-15");
    assert.equal(moveDay(day, "Enter", {}), null);
  });
  it("dias: não sai dos limites", () => {
    const limits = { min: "2026-12-15", max: "2026-12-18" };
    assert.equal(moveDay("2026-12-15", "ArrowLeft", limits), "2026-12-15");
    assert.equal(moveDay("2026-12-15", "ArrowDown", limits), "2026-12-18");
  });
  it("meses", () => {
    assert.equal(moveMonth("2026-12", "ArrowUp", {}), "2026-09");
    assert.equal(moveMonth("2026-12", "ArrowRight", {}), "2027-01");
    assert.equal(moveMonth("2026-12", "ArrowRight", { max: "2026-12" }), "2026-12");
    assert.equal(moveMonth("2026-05", "Home", {}), "2026-01");
    assert.equal(moveMonth("2026-05", "End", { max: "2026-10" }), "2026-10");
    assert.equal(moveMonth("2026-05", "PageUp", {}), "2025-05");
    assert.equal(moveMonth("2026-05", "a", {}), null);
    assert.deepEqual(monthsOfYear("2026").slice(0, 2), ["2026-01", "2026-02"]);
    assert.equal(monthsOfYear("2026").length, 12);
  });
});

describe("textos e marcas do Agendar", () => {
  it("o estado do dia vem escrito, não só na cor", () => {
    assert.equal(dayText("2026-12-15", "2026-12-15", "vaga", null), "Hoje, ter 15 de dez: com vaga");
    assert.equal(dayText("2026-12-16", "2026-12-15", "livre", null), "qua 16 de dez: tem horário livre");
    assert.equal(dayText("2026-12-21", "2026-12-15", "fechado", "fechado"), "seg 21 de dez: fechado");
    assert.equal(dayText("2026-12-14", "2026-12-15", undefined, "antes"), "seg 14 de dez: indisponível");
    assert.equal(dayText("2026-12-16", "2026-12-15", undefined, null), "qua 16 de dez");
  });
  it("bookingMarks", () => {
    const days = [{ dayKey: "a", open: false }, { dayKey: "b", open: true }, { dayKey: "c", open: true }];
    assert.deepEqual(bookingMarks(days, new Set(["a", "c"])), { a: "fechado", b: "sem-horario", c: "livre" });
  });
});
