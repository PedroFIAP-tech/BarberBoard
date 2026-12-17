import assert from "node:assert/strict";
import { test } from "node:test";
import { newSubscriberSchema, planSchema } from "./club";

test("planSchema", () => {
  assert.deepEqual(planSchema.parse({ name: " 2 cortes por mês ", price: "89", cuts: "2", description: "" }), {
    name: "2 cortes por mês",
    price: 8900,
    cuts: 2,
    description: null,
  });
  assert.equal(planSchema.safeParse({ name: "X", price: "0", cuts: "2", description: "" }).success, false);
  assert.equal(planSchema.safeParse({ name: "X", price: "10", cuts: "0", description: "" }).success, false);
});

test("newSubscriberSchema: cliente novo precisa de nome", () => {
  const base = { whatsapp: "", planId: "p1", responsibleBarberId: "b1", method: "PIX", paidDay: "2026-12-15", requestId: "123e4567-e89b-42d3-a456-426614174000" };
  assert.equal(newSubscriberSchema.safeParse({ ...base, customerId: "c1", name: "" }).success, true);
  const missing = newSubscriberSchema.safeParse({ ...base, customerId: "novo", name: "" });
  assert.equal(missing.success, false);
  assert.equal(missing.error?.issues[0]?.message, "Informe o nome do cliente novo.");
  assert.equal(newSubscriberSchema.safeParse({ ...base, customerId: "", name: "" }).success, false);
  assert.equal(newSubscriberSchema.safeParse({ ...base, customerId: "c1", name: "", paidDay: "2026-02-30" }).success, false);
  // Assinante novo sempre tem barbeiro responsável.
  assert.equal(newSubscriberSchema.safeParse({ ...base, customerId: "c1", name: "", responsibleBarberId: "" }).success, false);
});
