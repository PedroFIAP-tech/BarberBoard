import assert from "node:assert/strict";
import { test } from "node:test";
import { poleSegments, type PoleInput } from "./pole";
import { PAYMENT_METHODS } from "./payments";

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

test("3 partes iguais: somam 100 e o resto vai para a primeira na ordem fixa", () => {
  const segs = poleSegments([
    { method: "PIX", cents: 4000 },
    { method: "CASH", cents: 4000 },
    { method: "CREDIT", cents: 4000 },
  ]);
  assert.deepEqual(segs.map((s) => [s.method, s.percent]), [["PIX", 34], ["CASH", 33], ["CREDIT", 33]]);
  assert.equal(sum(segs.map((s) => s.percent)), 100);
  for (const s of segs) assert.ok(Math.abs(s.fraction - 1 / 3) < 1e-12);
});

test("uma só forma = 100%", () => {
  assert.deepEqual(poleSegments([{ method: "DEBIT", cents: 1 }]), [{ method: "DEBIT", cents: 1, fraction: 1, percent: 100 }]);
});

test("valor minúsculo ao lado de enorme nunca mostra 0%", () => {
  const segs = poleSegments([
    { method: "PIX", cents: 1 },
    { method: "CASH", cents: 10_000_000 },
  ]);
  assert.deepEqual(segs.map((s) => s.percent), [1, 99]);
  assert.ok(segs[0].fraction > 0 && segs[0].fraction < 0.001);
});

test("três minúsculos e um enorme: cada um 1%, o enorme fica com o resto", () => {
  const segs = poleSegments([
    { method: "CREDIT", cents: 1 },
    { method: "PIX", cents: 1 },
    { method: "DEBIT", cents: 1 },
    { method: "CASH", cents: 999_999 },
  ]);
  assert.deepEqual(segs.map((s) => [s.method, s.percent]), [["PIX", 1], ["CASH", 97], ["DEBIT", 1], ["CREDIT", 1]]);
});

test("a ordem de entrada não importa: sai sempre Pix, Dinheiro, Débito, Crédito", () => {
  const a = poleSegments([
    { method: "CREDIT", cents: 300 },
    { method: "CASH", cents: 200 },
    { method: "PIX", cents: 100 },
    { method: "DEBIT", cents: 400 },
  ]);
  const b = poleSegments([
    { method: "PIX", cents: 100 },
    { method: "DEBIT", cents: 400 },
    { method: "CASH", cents: 200 },
    { method: "CREDIT", cents: 300 },
  ]);
  assert.deepEqual(a, b);
  assert.deepEqual(a.map((s) => s.method), ["PIX", "CASH", "DEBIT", "CREDIT"]);
  assert.deepEqual(a.map((s) => s.percent), [10, 20, 40, 30]);
});

test("forma zerada não aparece; dia vazio = lista vazia; clube nunca entra", () => {
  assert.deepEqual(poleSegments([]), []);
  assert.deepEqual(poleSegments(PAYMENT_METHODS.map((method) => ({ method, cents: 0 }))), []);
  assert.deepEqual(poleSegments([{ method: "CLUB", cents: 4000 }]), []);
  const segs = poleSegments([
    { method: "PIX", cents: 0 },
    { method: "CLUB", cents: 9000 },
    { method: "CASH", cents: 5000 },
  ]);
  assert.deepEqual(segs.map((s) => [s.method, s.percent]), [["CASH", 100]]);
});

test("mesma forma repetida é somada", () => {
  const segs = poleSegments([
    { method: "PIX", cents: 100 },
    { method: "PIX", cents: 100 },
    { method: "CASH", cents: 200 },
  ]);
  assert.deepEqual(segs.map((s) => [s.method, s.cents, s.percent]), [["PIX", 200, 50], ["CASH", 200, 50]]);
});

test("valor negativo ou fracionado é erro", () => {
  assert.throws(() => poleSegments([{ method: "PIX", cents: -1 }]), /inteiro/);
  assert.throws(() => poleSegments([{ method: "PIX", cents: 10.5 }]), /inteiro/);
  assert.throws(() => poleSegments([{ method: "PIX", cents: Number.NaN }]), /inteiro/);
  assert.throws(() => poleSegments([{ method: "CLUB", cents: -1 }]), /inteiro/);
});

test("1000 combinações aleatórias: soma 100, ninguém com 0%, ordem fixa, frações somam 1", () => {
  let seed = 42;
  const rand = () => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed / 2_147_483_648;
  };
  for (let n = 0; n < 1000; n++) {
    const input: PoleInput[] = [];
    for (const method of [...PAYMENT_METHODS, "CLUB" as const]) {
      const r = rand();
      if (r < 0.3) continue;
      const scale = rand() < 0.2 ? 1 : rand() < 0.5 ? 100_000 : 10_000_000;
      input.push({ method, cents: Math.floor(rand() * scale) });
    }
    input.sort(() => rand() - 0.5);
    const segs = poleSegments(input);
    const expected = PAYMENT_METHODS.filter((m) => input.some((i) => i.method === m && i.cents > 0));
    assert.deepEqual(segs.map((s) => s.method), expected);
    if (segs.length === 0) continue;
    assert.equal(sum(segs.map((s) => s.percent)), 100);
    assert.ok(segs.every((s) => s.percent >= 1 && s.cents > 0));
    assert.ok(Math.abs(sum(segs.map((s) => s.fraction)) - 1) < 1e-9);
    // Cada porcentagem fica perto da fração real (no máximo o ajuste de arredondamento e do mínimo de 1%).
    for (const s of segs) assert.ok(Math.abs(s.percent - s.fraction * 100) < segs.length + 1, `${s.percent} vs ${s.fraction}`);
  }
});
