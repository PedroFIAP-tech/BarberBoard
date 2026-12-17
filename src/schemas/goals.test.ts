import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { goalSchema } from "./goals";

const form = (overrides: Record<string, string> = {}) => ({
  barberId: "abc123",
  month: "2026-12",
  total: "4.000",
  service: "3.000",
  extra: "300",
  product: "200,50",
  workDays: "",
  ...overrides,
});

describe("goalSchema", () => {
  test("converte reais em centavos; dias vazios = pelos Horários", () => {
    assert.deepEqual(goalSchema.parse(form()), {
      barberId: "abc123",
      month: "2026-12",
      total: 400000,
      service: 300000,
      extra: 30000,
      product: 20050,
      workDays: null,
    });
  });

  test("valor vazio vale 0 e dias ajustados à mão", () => {
    const r = goalSchema.parse(form({ extra: "", workDays: " 20 " }));
    assert.equal(r.extra, 0);
    assert.equal(r.workDays, 20);
  });

  test("recusa valor inválido, dias fora de 1 a 31 e mês inválido", () => {
    assert.equal(goalSchema.safeParse(form({ service: "abc" })).success, false);
    assert.equal(goalSchema.safeParse(form({ service: "2.000.000" })).success, false);
    assert.equal(goalSchema.safeParse(form({ workDays: "0" })).success, false);
    assert.equal(goalSchema.safeParse(form({ workDays: "32" })).success, false);
    assert.equal(goalSchema.safeParse(form({ workDays: "2,5" })).success, false);
    assert.equal(goalSchema.safeParse(form({ month: "2026-13" })).success, false);
    // A meta geral é obrigatória e maior que zero.
    assert.equal(goalSchema.safeParse(form({ total: "" })).success, false);
    assert.equal(goalSchema.safeParse(form({ total: "0" })).success, false);
    assert.equal(goalSchema.safeParse(form({ barberId: "x'; drop" })).success, false);
  });
});
