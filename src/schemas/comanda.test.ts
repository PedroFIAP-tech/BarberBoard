import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { blockSchema, finalizeSchema, walkInSchema } from "./comanda";

const uuid = "4f1c2a3b-1d2e-4f5a-8b9c-0d1e2f3a4b5c";

describe("finalizeSchema", () => {
  test("pagamento dividido válido", () => {
    const r = finalizeSchema.safeParse({
      id: "abc123",
      requestId: uuid,
      mode: { kind: "PAY", payments: [{ method: "PIX", installments: 1, amountCents: 5000 }, { method: "CASH", installments: 1, amountCents: 2500 }] },
    });
    assert.equal(r.success, true);
  });

  test("clube não leva pagamentos", () => {
    assert.equal(finalizeSchema.safeParse({ id: "abc", requestId: uuid, mode: { kind: "CLUB" } }).success, true);
  });

  test("mais de 4 pagamentos, valor zero ou toque sem uuid → recusado", () => {
    const p = { method: "PIX", installments: 1, amountCents: 100 };
    assert.equal(finalizeSchema.safeParse({ id: "a", requestId: uuid, mode: { kind: "PAY", payments: [p, p, p, p, p] } }).success, false);
    assert.equal(finalizeSchema.safeParse({ id: "a", requestId: uuid, mode: { kind: "PAY", payments: [{ ...p, amountCents: 0 }] } }).success, false);
    assert.equal(finalizeSchema.safeParse({ id: "a", requestId: "x", mode: { kind: "CLUB" } }).success, false);
  });
});

describe("walkInSchema e blockSchema", () => {
  test("encaixe agora sem cliente", () => {
    const r = walkInSchema.safeParse({ requestId: uuid, barberId: "b1", serviceId: "s1", customerName: "  ", customerWhatsapp: "", dayKey: "2026-12-15", startMin: null });
    assert.equal(r.success, true);
    assert.equal(r.success && r.data.customerName, "");
  });

  test("bloqueio com fim antes do início → recusado com mensagem", () => {
    const r = blockSchema.safeParse({ barberId: "b1", dayKey: "2026-12-15", startMin: 600, endMin: 540, reason: "" });
    assert.equal(r.success, false);
    assert.match(r.success ? "" : r.error.issues[0].message, /depois do início/);
  });
});
