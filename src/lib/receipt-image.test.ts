import assert from "node:assert/strict";
import { test } from "node:test";
import { fitWithin, isPdf, RECEIPT_MAX_BYTES, receiptSizeError } from "./receipt-image";

test("fitWithin: lado maior até 1600 px, proporção mantida, nunca aumenta", () => {
  assert.deepEqual(fitWithin(4032, 3024), { width: 1600, height: 1200 });
  assert.deepEqual(fitWithin(3024, 4032), { width: 1200, height: 1600 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
  assert.deepEqual(fitWithin(10000, 10), { width: 1600, height: 2 });
  assert.throws(() => fitWithin(0, 100));
});

test("receiptSizeError: PDF acima do limite tem mensagem própria", () => {
  assert.equal(receiptSizeError({ type: "application/pdf", name: "nota.pdf", size: RECEIPT_MAX_BYTES }), null);
  assert.match(receiptSizeError({ type: "application/pdf", name: "nota.pdf", size: RECEIPT_MAX_BYTES + 1 }) ?? "", /PDF passa de 4 MB/);
  assert.match(receiptSizeError({ type: "image/heic", name: "foto.heic", size: 9_000_000 }) ?? "", /foto passa de 4 MB/);
  assert.equal(isPdf({ type: "", name: "NOTA.PDF" }), true);
});
