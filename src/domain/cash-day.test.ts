import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cashDayTotals } from "./cash-day";

const pay = (method: "PIX" | "CASH" | "DEBIT" | "CREDIT", amountCents: number, feeCents = 0) => ({ method, amountCents, feeCents, netCents: amountCents - feeCents });

describe("cashDayTotals", () => {
  test("dia vazio", () => {
    const t = cashDayTotals([]);
    assert.equal(t.entrouCents, 0);
    assert.equal(t.ticketCents, 0);
    assert.equal(t.byMethod.length, 4);
    assert.deepEqual(t.byBarber, []);
  });

  test("entrou = soma dos pagamentos; ticket de quem pagou deixa o clube fora", () => {
    const t = cashDayTotals([
      { barberId: "paulo", subscriptionVisit: false, payments: [pay("PIX", 5000), pay("CASH", 4500)] },
      { barberId: "paulo", subscriptionVisit: true, payments: [] },
      { barberId: "luiz", subscriptionVisit: false, payments: [pay("DEBIT", 4000, 80)] },
    ]);
    assert.equal(t.entrouCents, 13500);
    assert.equal(t.clients, 3);
    assert.equal(t.paidClients, 2);
    assert.equal(t.clubClients, 1);
    assert.equal(t.ticketCents, 6750);
    assert.equal(t.feeCents, 80);
    assert.equal(t.netCents, 13420);
    assert.equal(t.cashCents, 4500);
    assert.deepEqual(
      t.byMethod.map((m) => [m.method, m.count, m.grossCents]),
      [
        ["PIX", 1, 5000],
        ["CASH", 1, 4500],
        ["DEBIT", 1, 4000],
        ["CREDIT", 0, 0],
      ],
    );
    assert.deepEqual(t.byBarber, [
      { barberId: "paulo", entrouCents: 9500, clients: 2, paidClients: 1, ticketCents: 9500 },
      { barberId: "luiz", entrouCents: 4000, clients: 1, paidClients: 1, ticketCents: 4000 },
    ]);
  });

  test("cortesia de R$ 0 conta em clientes, mas não em quem pagou", () => {
    const t = cashDayTotals([
      { barberId: "a", subscriptionVisit: false, payments: [] },
      { barberId: "a", subscriptionVisit: false, payments: [pay("PIX", 4000)] },
    ]);
    assert.equal(t.clients, 2);
    assert.equal(t.paidClients, 1);
    assert.equal(t.ticketCents, 4000);
  });

  test("ticket arredondado ao centavo", () => {
    const t = cashDayTotals([
      { barberId: "a", subscriptionVisit: false, payments: [pay("PIX", 1000)] },
      { barberId: "a", subscriptionVisit: false, payments: [pay("PIX", 1000)] },
      { barberId: "a", subscriptionVisit: false, payments: [pay("PIX", 1001)] },
    ]);
    assert.equal(t.ticketCents, 1000);
  });

  test("pagamento inválido → erro", () => {
    assert.throws(() => cashDayTotals([{ barberId: "a", subscriptionVisit: false, payments: [pay("PIX", -1)] }]), /amountCents/);
  });
});
