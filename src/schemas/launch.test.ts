import assert from "node:assert/strict";
import { test } from "node:test";
import { confirmSchema, quickLaunchSchema, undoSchema } from "./launch";

const ok = {
  requestId: "3f1c2b8e-4d5a-4b6c-8d7e-9f0a1b2c3d4e",
  barberId: "cmabc123",
  option: "rule:cmrule1",
  payment: "PIX",
  dayKey: "2026-11-03",
  time: "",
};

test("lançamento rápido: aceita o toque válido, com ou sem hora", () => {
  assert.equal(quickLaunchSchema.safeParse(ok).success, true);
  assert.equal(quickLaunchSchema.safeParse({ ...ok, time: "14:30", payment: "CLUB", option: "service:abc" }).success, true);
});

test("lançamento rápido: recusa requestId, opção, pagamento, dia e hora inválidos", () => {
  for (const bad of [
    { requestId: "1" },
    { option: "regra:1" },
    { option: "rule:" },
    { payment: "BOLETO" },
    { dayKey: "2026-02-31" },
    { time: "25:00" },
    { barberId: "x'; drop" },
  ]) {
    assert.equal(quickLaunchSchema.safeParse({ ...ok, ...bad }).success, false, JSON.stringify(bad));
  }
});

test("confirmação: 1 a 100 comandas e escolha conhecida", () => {
  assert.equal(confirmSchema.safeParse({ ids: ["a1"], choice: "NO_SHOW" }).success, true);
  assert.equal(confirmSchema.safeParse({ ids: ["a1", "b2"], choice: "CLUB" }).success, true);
  assert.equal(confirmSchema.safeParse({ ids: [], choice: "PIX" }).success, false);
  assert.equal(confirmSchema.safeParse({ ids: Array.from({ length: 101 }, (_, i) => `c${i}`), choice: "PIX" }).success, false);
  assert.equal(confirmSchema.safeParse({ ids: ["a1"], choice: "FIADO" }).success, false);
});

test("desfazer: visita ou comanda", () => {
  assert.equal(undoSchema.safeParse({ kind: "visit", id: "abc" }).success, true);
  assert.equal(undoSchema.safeParse({ kind: "batch", id: "abc" }).success, false);
});
