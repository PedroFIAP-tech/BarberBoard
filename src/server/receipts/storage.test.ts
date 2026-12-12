import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { getReceiptStorage, LocalDiskReceiptStorage, receiptStorageKind, type ReceiptStorage } from "./storage";

test("receiptStorageKind: Supabase com a chave secreta; disco só fora de produção e da Vercel", () => {
  assert.equal(receiptStorageKind({ SUPABASE_SECRET_KEY: "x", NEXT_PUBLIC_SUPABASE_URL: "https://x.supabase.co", NODE_ENV: "production" }), "supabase");
  assert.equal(receiptStorageKind({ NODE_ENV: "development" }), "local");
  assert.equal(receiptStorageKind({ NODE_ENV: "production" }), "off");
  assert.equal(receiptStorageKind({ NODE_ENV: "development", VERCEL: "1" }), "off");
  assert.equal(receiptStorageKind({ NODE_ENV: "development", VERCEL_ENV: "preview" }), "off");
  assert.equal(receiptStorageKind({ NODE_ENV: "development", SUPABASE_SECRET_KEY: "x" }), "local");
  assert.equal(getReceiptStorage({ NODE_ENV: "production" }), null);
});

test("LocalDiskReceiptStorage: grava, lê, não sobrescreve e apaga; recusa caminho estranho", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "receipts-"));
  try {
    const storage: ReceiptStorage = new LocalDiskReceiptStorage(root);
    const receipt = "2026/12/123e4567-e89b-42d3-a456-426614174000.pdf";
    await storage.save(receipt, new Uint8Array([1, 2, 3]), "application/pdf");
    const opened = await storage.open(receipt);
    assert.ok(opened && "bytes" in opened);
    assert.deepEqual([...opened.bytes], [1, 2, 3]);
    await assert.rejects(storage.save(receipt, new Uint8Array([9]), "application/pdf"));
    await storage.remove(receipt);
    assert.equal(await storage.open(receipt), null);
    await assert.rejects(storage.save("../fora.pdf", new Uint8Array([1]), "application/pdf"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
