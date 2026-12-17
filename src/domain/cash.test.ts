import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { carriedOpeningCents, drawerCheck, drawerExpected, paidTicket } from "./cash";

describe("drawerExpected", () => {
  test("troco + dinheiro recebido", () => {
    assert.equal(drawerExpected({ openingCashCents: 10000, cashPaymentsCents: 12000, cashExpensesCents: 0 }), 22000);
  });

  test("troco com despesa paga em dinheiro", () => {
    assert.equal(drawerExpected({ openingCashCents: 10000, cashPaymentsCents: 12000, cashExpensesCents: 3500 }), 18500);
  });

  test("pode dar negativo", () => {
    assert.equal(drawerExpected({ openingCashCents: 0, cashPaymentsCents: 1000, cashExpensesCents: 3000 }), -2000);
  });

  test("entradas inválidas → erro", () => {
    assert.throws(() => drawerExpected({ openingCashCents: -1, cashPaymentsCents: 0, cashExpensesCents: 0 }), /openingCashCents/);
    assert.throws(() => drawerExpected({ openingCashCents: 0, cashPaymentsCents: 1.5, cashExpensesCents: 0 }), /cashPaymentsCents/);
    assert.throws(() => drawerExpected({ openingCashCents: 0, cashPaymentsCents: 0, cashExpensesCents: -100 }), /cashExpensesCents/);
  });
});

describe("drawerCheck", () => {
  const base = { openingCashCents: 10000, cashPaymentsCents: 12000, cashExpensesCents: 3500 };

  test("bateu", () => {
    assert.deepEqual(drawerCheck({ ...base, countedCashCents: 18500 }), { expectedCents: 18500, differenceCents: 0, status: "OK" });
  });

  test("faltou", () => {
    assert.deepEqual(drawerCheck({ ...base, countedCashCents: 18000 }), { expectedCents: 18500, differenceCents: -500, status: "SHORT" });
  });

  test("sobrou", () => {
    assert.deepEqual(drawerCheck({ ...base, countedCashCents: 18510 }), { expectedCents: 18500, differenceCents: 10, status: "OVER" });
  });

  test("contado inválido → erro", () => {
    assert.throws(() => drawerCheck({ ...base, countedCashCents: -1 }), /countedCashCents/);
  });
});

describe("paidTicket", () => {
  test("entrou ÷ clientes que pagaram, arredondado", () => {
    assert.equal(paidTicket(12000, 3), 4000);
    assert.equal(paidTicket(10000, 3), 3333);
    assert.equal(paidTicket(10001, 2), 5001); // 5000,5 → 5001
  });

  test("0 sem clientes pagantes", () => {
    assert.equal(paidTicket(0, 0), 0);
  });

  test("entradas inválidas → erro", () => {
    assert.throws(() => paidTicket(-1, 1), /entrouCents/);
    assert.throws(() => paidTicket(100, 1.5), /paidClients/);
  });
});

describe("carriedOpeningCents (a gaveta não é esvaziada)", () => {
  test("o troco de hoje é o que foi contado no último fechamento", () => {
    assert.equal(carriedOpeningCents({ lastCountedCents: 35_000, cashSinceCents: 0, cashExpensesSinceCents: 0 }), 35_000);
  });
  test("dias sem fechamento no meio: soma o dinheiro que entrou e tira as despesas em dinheiro", () => {
    assert.equal(carriedOpeningCents({ lastCountedCents: 35_000, cashSinceCents: 12_000, cashExpensesSinceCents: 2_000 }), 45_000);
  });
  test("sem fechamento anterior, 0; nunca negativo", () => {
    assert.equal(carriedOpeningCents({ lastCountedCents: null, cashSinceCents: 5_000, cashExpensesSinceCents: 0 }), 0);
    assert.equal(carriedOpeningCents({ lastCountedCents: 1_000, cashSinceCents: 0, cashExpensesSinceCents: 5_000 }), 0);
  });
});
