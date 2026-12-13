import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFeesForm } from "./fees";

test("parseFeesForm: percentuais em bps; parcela vazia = não oferecida", () => {
  const parsed = parseFeesForm({ pix: "", debit: "1,99", credit: "4,98%", acceptsInstallments: true, installments: { 2: "5,5", 3: "", 12: "15" } });
  assert.deepEqual(parsed, { ok: true, base: { PIX: 0, DEBIT: 199, CREDIT: 498 }, acceptsInstallments: true, installments: { 2: 550, 3: null, 12: 1500 } });
});

test("parseFeesForm: parcelado desligado ignora as parcelas; erro com o nome da forma", () => {
  const off = parseFeesForm({ pix: "0", debit: "1", credit: "2", acceptsInstallments: false, installments: { 2: "abc" } });
  assert.ok(off.ok);
  assert.deepEqual(off.installments, {});
  assert.deepEqual(parseFeesForm({ pix: "0", debit: "x", credit: "2", acceptsInstallments: false, installments: {} }), {
    ok: false,
    error: "Taxa do Débito inválida: use, por exemplo, 1,99 (entre 0 e 100).",
  });
  const bad = parseFeesForm({ pix: "0", debit: "1", credit: "2", acceptsInstallments: true, installments: { 4: "101" } });
  assert.equal(bad.ok, false);
});
