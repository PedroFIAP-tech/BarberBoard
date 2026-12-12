import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { cashCheck, expectedCash, isClosingStale, summarizeDay, type ClosingVisit } from "./closing";
import type { PaymentMethodValue } from "./payments";
import type { ReportItem } from "./reports";

const corte: ReportItem = { serviceId: "corte", productId: null, serviceCategory: "MAIN", quantity: 1, totalCents: 4000, unitCostCents: null };
const sobrancelha: ReportItem = { serviceId: "sobrancelha", productId: null, serviceCategory: "EXTRA", quantity: 1, totalCents: 1000, unitCostCents: null };
const pomada: ReportItem = { serviceId: null, productId: "pomada", serviceCategory: null, quantity: 1, totalCents: 3500, unitCostCents: 1750 };

/** Visita de uma forma só (o pagamento sai do total); `payments` explícito para comanda dividida. */
const visit = ({ paymentMethod = "PIX", ...overrides }: Partial<ClosingVisit> & { paymentMethod?: PaymentMethodValue } = {}): ClosingVisit => {
  const base = { barberId: "luiz", totalCents: 4000, feeCents: 0, netCents: 4000, classification: "CLASSIFIED" as const, items: [corte], ...overrides };
  const single = base.subscriptionVisit || base.totalCents === 0
    ? []
    : [{ method: paymentMethod, amountCents: base.totalCents, feeCents: base.feeCents, netCents: base.netCents }];
  return { ...base, payments: overrides.payments ?? single };
};

describe("summarizeDay", () => {
  test("dia vazio: tudo zero, 4 formas de pagamento zeradas", () => {
    const s = summarizeDay([]);
    assert.equal(s.visitCount, 0);
    assert.equal(s.groups.grossCents, 0);
    assert.equal(s.tickets.generalCents, 0);
    assert.deepEqual(s.byPayment.map((p) => [p.method, p.count]), [["PIX", 0], ["CASH", 0], ["DEBIT", 0], ["CREDIT", 0]]);
    assert.deepEqual(s.byBarber, []);
    assert.equal(s.cashSalesCents, 0);
  });

  test("grupos, taxas, líquido e ticket", () => {
    const s = summarizeDay([
      visit({ totalCents: 5000, netCents: 5000, items: [corte, sobrancelha] }),
      visit({ paymentMethod: "CREDIT", totalCents: 7500, feeCents: 374, netCents: 7126, items: [corte, pomada] }),
    ]);
    assert.deepEqual(s.groups, { serviceCents: 8000, extraCents: 1000, productCents: 3500, unclassifiedCents: 0, grossCents: 12500 });
    assert.equal(s.feeCents, 374);
    assert.equal(s.netCents, 12126);
    assert.equal(s.tickets.generalCents, 6250);
  });

  test("só visitas a classificar: entram no bruto como A classificar", () => {
    const s = summarizeDay([
      visit({ classification: "PENDING", items: [], totalCents: 6500, netCents: 6500 }),
      visit({ classification: "PENDING", items: [], totalCents: 4500, netCents: 4500 }),
    ]);
    assert.equal(s.groups.unclassifiedCents, 11000);
    assert.equal(s.groups.grossCents, 11000);
    assert.equal(s.groups.serviceCents, 0);
    assert.equal(s.pendingCount, 2);
  });

  test("cortesia R$ 0 conta como visita e puxa o ticket para baixo", () => {
    const s = summarizeDay([visit(), visit({ totalCents: 0, netCents: 0, classification: "PENDING", items: [] })]);
    assert.equal(s.visitCount, 2);
    assert.equal(s.groups.grossCents, 4000);
    assert.equal(s.tickets.generalCents, 2000);
  });

  test("visita só com produto", () => {
    const s = summarizeDay([visit({ totalCents: 3500, netCents: 3500, items: [pomada] })]);
    assert.deepEqual([s.groups.productCents, s.groups.serviceCents, s.visitCount], [3500, 0, 1]);
  });

  test("várias formas de pagamento e base do caixa em dinheiro", () => {
    const s = summarizeDay([
      visit({ paymentMethod: "CASH" }),
      visit({ paymentMethod: "CASH", totalCents: 5000, netCents: 5000, items: [corte, sobrancelha] }),
      visit({ paymentMethod: "DEBIT", feeCents: 80, netCents: 3920 }),
    ]);
    const cash = s.byPayment.find((p) => p.method === "CASH")!;
    const debit = s.byPayment.find((p) => p.method === "DEBIT")!;
    assert.deepEqual([cash.count, cash.grossCents], [2, 9000]);
    assert.deepEqual([debit.count, debit.feeCents, debit.netCents], [1, 80, 3920]);
    assert.equal(s.cashSalesCents, 9000);
    assert.equal(s.byPayment.reduce((sum, p) => sum + p.grossCents, 0), s.groups.grossCents);
  });

  test("por barbeiro, quem faturou mais primeiro", () => {
    const s = summarizeDay([visit({ barberId: "paulo" }), visit({ barberId: "luiz", totalCents: 9000, netCents: 9000, items: [corte, corte, sobrancelha] })]);
    assert.deepEqual(s.byBarber.map((b) => [b.barberId, b.grossCents]), [["luiz", 9000], ["paulo", 4000]]);
  });

  test("ticket arredonda para o centavo", () => {
    const s = summarizeDay([visit(), visit(), visit({ totalCents: 5000, netCents: 5000, items: [corte, sobrancelha] })]);
    assert.equal(s.tickets.generalCents, 4333); // 13000 / 3
  });
});

describe("visitas de clube e ticket por barbeiro", () => {
  const club = (barberId = "paulo") =>
    visit({ barberId, totalCents: 0, netCents: 0, subscriptionVisit: true, items: [{ ...corte, totalCents: 0 }] });

  test("visita de clube conta em clientes, mas fica FORA do ticket médio", () => {
    const s = summarizeDay([visit(), visit({ totalCents: 8000, netCents: 8000, items: [corte, { ...corte, totalCents: 4000 }] }), club(), club()]);
    assert.equal(s.visitCount, 4);
    assert.equal(s.paidVisitCount, 2);
    assert.equal(s.clubVisitCount, 2);
    assert.equal(s.groups.grossCents, 12000);
    assert.equal(s.tickets.generalCents, 6000); // 12000 / 2 visitas pagas (não / 4)
    assert.equal(s.tickets.serviceCents, 6000);
  });

  test("só visitas de clube: ticket 0, sem dividir por zero", () => {
    const s = summarizeDay([club(), club()]);
    assert.equal(s.visitCount, 2);
    assert.equal(s.paidVisitCount, 0);
    assert.equal(s.tickets.generalCents, 0);
  });

  test("comanda dividida em duas formas entra em cada forma pelo valor pago nela", () => {
    const s = summarizeDay([
      visit({
        totalCents: 9000,
        feeCents: 100,
        netCents: 8900,
        items: [corte, { ...corte, totalCents: 5000 }],
        payments: [
          { method: "CASH", amountCents: 4000, feeCents: 0, netCents: 4000 },
          { method: "DEBIT", amountCents: 5000, feeCents: 100, netCents: 4900 },
        ],
      }),
    ]);
    const cash = s.byPayment.find((p) => p.method === "CASH")!;
    const debit = s.byPayment.find((p) => p.method === "DEBIT")!;
    assert.deepEqual([cash.count, cash.grossCents, debit.count, debit.grossCents, debit.feeCents], [1, 4000, 1, 5000, 100]);
    assert.equal(s.cashSalesCents, 4000);
    assert.equal(s.visitCount, 1);
    assert.equal(s.feeCents, 100);
  });

  test("visita de clube não entra nas formas de pagamento (nem na contagem)", () => {
    const s = summarizeDay([visit({ paymentMethod: "CASH", totalCents: 4000, netCents: 4000 }), club()]);
    const cash = s.byPayment.find((p) => p.method === "CASH")!;
    assert.equal(cash.count, 1);
    assert.equal(cash.grossCents, 4000);
    assert.equal(s.cashSalesCents, 4000);
  });

  test("ticket por barbeiro = bruto dele / visitas pagas dele", () => {
    const s = summarizeDay([
      visit({ barberId: "luiz" }),
      visit({ barberId: "luiz", totalCents: 5000, netCents: 5000, items: [corte, sobrancelha] }),
      visit({ barberId: "paulo", totalCents: 8000, netCents: 8000, items: [corte, { ...corte, totalCents: 4000 }] }),
      club("paulo"),
    ]);
    const luiz = s.byBarber.find((b) => b.barberId === "luiz")!;
    const paulo = s.byBarber.find((b) => b.barberId === "paulo")!;
    assert.deepEqual([luiz.count, luiz.paidCount, luiz.clubCount, luiz.grossCents, luiz.ticketCents], [2, 2, 0, 9000, 4500]);
    assert.deepEqual([paulo.count, paulo.paidCount, paulo.clubCount, paulo.grossCents, paulo.ticketCents], [2, 1, 1, 8000, 8000]);
  });
});

describe("conferência de caixa", () => {
  test("esperado = fundo de troco + dinheiro do dia", () => {
    assert.equal(expectedCash(10000, 9000), 19000);
  });

  test("diferença = contado − esperado", () => {
    assert.deepEqual(cashCheck({ openingCashCents: 10000, cashSalesCents: 9000, countedCashCents: 18000 }), {
      expectedCashCents: 19000,
      differenceCents: -1000,
    });
    assert.equal(cashCheck({ openingCashCents: 0, cashSalesCents: 0, countedCashCents: 500 }).differenceCents, 500);
  });

  test("valores inválidos disparam erro", () => {
    assert.throws(() => cashCheck({ openingCashCents: -1, cashSalesCents: 0, countedCashCents: 0 }));
    assert.throws(() => cashCheck({ openingCashCents: 0, cashSalesCents: 0, countedCashCents: 10.5 }));
  });

  test("fechamento desatualizado quando o dinheiro do dia muda", () => {
    const saved = { openingCashCents: 10000, expectedCashCents: 19000 };
    assert.equal(isClosingStale(saved, 9000), false);
    assert.equal(isClosingStale(saved, 13000), true);
  });
});
