import assert from "node:assert/strict";
import { test } from "node:test";
import { expenseFormSchema, expenseSchema, recurringSchema } from "./expenses";

test("expenseSchema", () => {
  assert.deepEqual(expenseSchema.parse({ date: "2026-11-05", categoryId: "cat1", amount: "1.500,00", description: " Aluguel ", barberId: "" }), {
    date: "2026-11-05",
    categoryId: "cat1",
    amount: 150000,
    description: "Aluguel",
    barberId: null,
  });
  for (const bad of [
    { date: "05/11/2026", categoryId: "cat1", amount: "10", description: "", barberId: "" },
    { date: "2026-11-05", categoryId: "", amount: "10", description: "", barberId: "" },
    { date: "2026-11-05", categoryId: "cat1", amount: "0", description: "", barberId: "" },
    { date: "2026-11-05", categoryId: "cat1", amount: "", description: "", barberId: "" },
  ]) assert.equal(expenseSchema.safeParse(bad).success, false, JSON.stringify(bad));
});

test("expenseFormSchema: forma de pagamento obrigatória e repetir", () => {
  const base = { date: "2026-12-10", categoryId: "cat1", amount: "220,00", description: "", barberId: "" };
  const ok = expenseFormSchema.parse({ ...base, paymentMethod: "CASH", repeat: "on" });
  assert.equal(ok.paymentMethod, "CASH");
  assert.equal(ok.repeat, true);
  assert.equal(expenseFormSchema.parse({ ...base, paymentMethod: "PIX", repeat: "" }).repeat, false);
  const missing = expenseFormSchema.safeParse({ ...base, paymentMethod: "", repeat: "" });
  assert.equal(missing.success, false);
  assert.equal(missing.error?.issues[0]?.message, "Escolha como pagou.");
});

test("recurringSchema: dia do mês de 1 a 31", () => {
  assert.deepEqual(recurringSchema.parse({ amount: "1.500", dayOfMonth: "31", paymentMethod: "", description: " Aluguel " }), {
    amount: 150000,
    dayOfMonth: 31,
    paymentMethod: null,
    description: "Aluguel",
  });
  for (const day of ["0", "32", "x", ""]) assert.equal(recurringSchema.safeParse({ amount: "10", dayOfMonth: day, paymentMethod: "", description: "" }).success, false);
});
