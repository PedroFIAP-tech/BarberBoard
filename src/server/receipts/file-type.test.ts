import assert from "node:assert/strict";
import { test } from "node:test";
import { contentTypeOfPath, detectReceiptType, isReceiptPath, newReceiptPath } from "./file-type";

const pad = (head: number[] | string) => {
  const bytes = typeof head === "string" ? [...head].map((c) => c.charCodeAt(0)) : head;
  return new Uint8Array([...bytes, ...new Array(16).fill(0)]);
};

test("detectReceiptType: pelos primeiros bytes", () => {
  assert.equal(detectReceiptType(pad([0xff, 0xd8, 0xff, 0xe0]))?.ext, "jpg");
  assert.equal(detectReceiptType(pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))?.ext, "png");
  assert.equal(detectReceiptType(pad("RIFF\0\0\0\0WEBPVP8 "))?.ext, "webp");
  assert.equal(detectReceiptType(pad("%PDF-1.7"))?.contentType, "application/pdf");
  assert.equal(detectReceiptType(pad("\0\0\0\x18ftypheic"))?.ext, "heic");
  assert.equal(detectReceiptType(pad("<html><script>")), null);
  assert.equal(detectReceiptType(new Uint8Array([0xff, 0xd8])), null);
});

test("caminho do comprovante: só o formato gerado pelo app", () => {
  const uuid = "123e4567-e89b-42d3-a456-426614174000";
  const path = newReceiptPath("2026-12-10", uuid, "pdf");
  assert.equal(path, `2026/12/${uuid}.pdf`);
  assert.equal(isReceiptPath(path), true);
  assert.equal(isReceiptPath(`../2026/12/${uuid}.pdf`), false);
  assert.equal(isReceiptPath(`/2026/12/${uuid}.pdf`), false);
  assert.equal(isReceiptPath(`2026/12/${uuid}.exe`), false);
  assert.equal(contentTypeOfPath(path), "application/pdf");
});
