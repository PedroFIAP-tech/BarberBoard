import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { MonthlyValues } from "./monthly";
import { monthChangeNotes } from "./monthly-note";

const month = (overrides: Partial<MonthlyValues> = {}): MonthlyValues => ({
  recurrenceCents: 0,
  avulsoCents: 0,
  extraCents: 0,
  productCents: 0,
  totalCents: 0,
  clients: 0,
  occupancyPercent: null,
  tmGeneralCents: 0,
  tmServicesCents: 0,
  tmExtraCents: 0,
  tmProductCents: 0,
  ...overrides,
});

describe("monthChangeNotes", () => {
  test("exemplo do canvas: novembro 7.910 / 151 clientes → dezembro 9.798 / 148", () => {
    const nov = month({ totalCents: 791000, clients: 151, recurrenceCents: 64000, tmGeneralCents: 5238 });
    const dez = month({ totalCents: 979800, clients: 148, recurrenceCents: 195800, tmGeneralCents: 6620 });
    assert.deepEqual(monthChangeNotes(dez, nov), [
      "Entrou 24% a mais que no mês anterior.",
      "A recorrência do clube é 20% do que entrou.",
      "O ticket geral subiu de R$ 52 pra R$ 66.",
    ]);
  });

  test("queda, ticket igual e sem mês anterior", () => {
    const a = month({ totalCents: 100000, clients: 20, tmGeneralCents: 5000 });
    const b = month({ totalCents: 90000, clients: 18, tmGeneralCents: 5000 });
    assert.deepEqual(monthChangeNotes(b, a), ["Entrou 10% a menos que no mês anterior.", "O ticket geral ficou em R$ 50."]);
    assert.deepEqual(monthChangeNotes(b, null), []);
    assert.deepEqual(monthChangeNotes(month(), a), []);
  });

  test("ticket caiu", () => {
    const a = month({ totalCents: 100000, clients: 20, tmGeneralCents: 5000 });
    const b = month({ totalCents: 100000, clients: 25, tmGeneralCents: 4000 });
    assert.deepEqual(monthChangeNotes(b, a), ["Entrou o mesmo que no mês anterior.", "O ticket geral caiu de R$ 50 pra R$ 40."]);
  });
});
