// Comissão contra um Postgres de verdade: congelada na comanda finalizada (só o barbeiro com regra; o
// dono nunca), regra nova vale a partir do mês dela, desfazer a finalização, clube pelo responsável,
// "Registrar pagamento" (despesa Comissão, PAGA, toque duplo) e o lucro dos Números sem contar duas vezes.
// ⚠️ APAGA o banco apontado por TEST_DATABASE_URL; só roda com host local (use `pnpm test:db`).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { periodOf } from "@/domain/periods";
import { toDbDate } from "@/lib/dates";
import { createSubscriber } from "./club-admin";
import { addComandaItem, ComandaError, createWalkIn, finalizeComanda, undoFinalize } from "./comanda";
import { CommissionError, getCommissionMonthView, getCommissionsOverview, hasCommission, registerCommissionPayout, saveCommissionRule } from "./commissions";
import { getNumbersView } from "./numbers";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

const TABLES = [
  "commissions", "commission_payouts", "commission_rules", "notifications",
  "appointment_payments", "appointment_items", "pending_confirmations", "appointments", "bookings", "schedule_blocks", "working_hours",
  "subscription_payments", "subscriptions", "plans", "profiles", "customers", "service_components", "price_rule_items", "price_rules",
  "import_batches", "cash_closings", "expenses", "recurring_expenses", "expense_categories", "goals", "unit_goals", "payment_fees", "products",
  "services", "barbers",
];

// Terças: 17/11/2026 e 15/12/2026, 13:00 em Brasília.
const NOV_NOW = new Date("2026-11-17T16:00:00Z");
const DEC_NOW = new Date("2026-12-15T16:00:00Z");

describe("comissão (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const ids = { paulo: "", luiz: "", corte: "", pomada: "", plan: "", novComanda: "", decComanda: "", pauloComanda: "" };

  /** Encaixe sem cliente, itens extras e finalização com um pagamento. */
  async function comanda(input: { barberId: string; now: Date; productIds?: string[]; method: "PIX" | "CASH" | "DEBIT"; amountCents: number }) {
    const dayKey = input.now.toISOString().slice(0, 10);
    const r = await createWalkIn(db, { requestId: randomUUID(), barberId: input.barberId, serviceId: ids.corte, customerName: "", customerWhatsapp: "", dayKey, startMin: null, now: input.now });
    assert.equal(r.kind, "comanda");
    const id = r.kind === "comanda" ? r.appointmentId : "";
    for (const productId of input.productIds ?? []) await addComandaItem(db, { id, kind: "PRODUCT", refId: productId });
    await finalizeComanda(db, { id, requestId: randomUUID(), mode: { kind: "PAY", payments: [{ method: input.method, installments: 1, amountCents: input.amountCents }] }, now: input.now });
    return id;
  }

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
    await db.$executeRawUnsafe(`DELETE FROM auth.users`);
    await db.shopSettings.update({ where: { id: 1 }, data: { acceptsInstallments: false } });

    ids.paulo = (await db.barber.create({ data: { name: "Paulo", appBarberCode: "PH", importsFromAppBarber: false } })).id;
    ids.luiz = (await db.barber.create({ data: { name: "Luiz", appBarberCode: "L.F" } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 5000, durationMin: 45 } })).id;
    ids.pomada = (await db.product.create({ data: { name: "Pomada (teste)", priceCents: 3600, costCents: 1800 } })).id;
    await db.paymentFee.createMany({ data: [{ method: "PIX", feeBps: 100 }, { method: "CASH", feeBps: 0 }, { method: "DEBIT", feeBps: 200 }, { method: "CREDIT", feeBps: 498 }] });
    await db.expenseCategory.create({ data: { name: "Comissão", kind: "COMMISSION" } });
    await db.workingHours.createMany({
      data: [ids.paulo, ids.luiz].map((barberId) => ({ barberId, weekday: 2, startMin: 9 * 60, endMin: 19 * 60 })),
    });
    ids.plan = (await db.plan.create({ data: { name: "2 cortes por mês", priceCents: 8900, cutsPerCycle: 2 } })).id;

    // Paulo entra como OWNER; Luiz como BARBER.
    const paulo = randomUUID();
    const luiz = randomUUID();
    await db.$executeRaw`INSERT INTO auth.users (id, email) VALUES (${paulo}::uuid, 'paulo@exemplo.com'), (${luiz}::uuid, 'luiz@exemplo.com')`;
    await db.profile.create({ data: { id: paulo, role: "OWNER", barberId: ids.paulo } });
    await db.profile.create({ data: { id: luiz, role: "BARBER", barberId: ids.luiz } });

    // Luiz: 60% serviços e 10% produtos desde novembro.
    await saveCommissionRule(db, { barberId: ids.luiz, monthKey: "2026-11", serviceBps: 6000, productBps: 1000, deductProductCost: true });
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("regra: o dono e o administrador nunca têm comissão", async () => {
    await assert.rejects(
      saveCommissionRule(db, { barberId: ids.paulo, monthKey: "2026-11", serviceBps: 5000, productBps: 0, deductProductCost: true }),
      CommissionError,
    );
    assert.equal(await hasCommission(db, ids.luiz, "BARBER"), true);
    assert.equal(await hasCommission(db, ids.paulo, "OWNER"), false);
    assert.equal(await hasCommission(db, null, "ADMIN"), false);
  });

  test("comanda do Luiz: base líquida com taxa rateada e custo do produto, congelada PENDENTE", async () => {
    // Corte R$ 50 + Pomada R$ 36 no Pix (1%): taxa R$ 0,86 = 0,50 do serviço + 0,36 do produto.
    ids.novComanda = await comanda({ barberId: ids.luiz, now: NOV_NOW, productIds: [ids.pomada], method: "PIX", amountCents: 8600 });
    const c = await db.commission.findUniqueOrThrow({ where: { appointmentId: ids.novComanda } });
    assert.equal(c.kind, "COMANDA");
    assert.equal(c.status, "PENDING");
    assert.deepEqual([c.serviceGrossCents, c.serviceNetCents, c.serviceCommissionCents], [5000, 4950, 2970]);
    // Produto: 3600 − 36 de taxa − 1800 de custo = 1764 → 10% = 176.
    assert.deepEqual([c.productGrossCents, c.productNetCents, c.productCommissionCents], [3600, 1764, 176]);
    assert.equal(c.amountCents, 3146);
    assert.equal(toDbDate("2026-11-17").toISOString(), c.date.toISOString());
  });

  test("regra nova vale a partir do mês dela; a comissão já congelada não muda", async () => {
    await saveCommissionRule(db, { barberId: ids.luiz, monthKey: "2026-12", serviceBps: 5000, productBps: 1000, deductProductCost: true });
    ids.decComanda = await comanda({ barberId: ids.luiz, now: DEC_NOW, method: "CASH", amountCents: 5000 });
    assert.equal((await db.commission.findUniqueOrThrow({ where: { appointmentId: ids.decComanda } })).amountCents, 2500);
    // Mudar a regra de novembro depois não mexe no que já foi congelado.
    await saveCommissionRule(db, { barberId: ids.luiz, monthKey: "2026-11", serviceBps: 7000, productBps: 1000, deductProductCost: true });
    assert.equal((await db.commission.findUniqueOrThrow({ where: { appointmentId: ids.novComanda } })).amountCents, 3146);
  });

  test("Paulo (OWNER): nunca gera comissão, nem com regra gravada direto no banco", async () => {
    await db.commissionRule.create({ data: { barberId: ids.paulo, validFrom: toDbDate("2026-12-01"), serviceBps: 5000, productBps: 1000 } });
    ids.pauloComanda = await comanda({ barberId: ids.paulo, now: new Date("2026-12-15T17:30:00Z"), method: "PIX", amountCents: 5000 });
    assert.equal(await db.commission.count({ where: { barberId: ids.paulo } }), 0);
    await db.commissionRule.deleteMany({ where: { barberId: ids.paulo } });
  });

  test("desfazer a finalização apaga a pendente; finalizar de novo congela de novo", async () => {
    await undoFinalize(db, { id: ids.decComanda, now: DEC_NOW });
    assert.equal(await db.commission.count({ where: { appointmentId: ids.decComanda } }), 0);
    await finalizeComanda(db, { id: ids.decComanda, requestId: randomUUID(), mode: { kind: "PAY", payments: [{ method: "CASH", installments: 1, amountCents: 5000 }] }, now: DEC_NOW });
    assert.equal((await db.commission.findUniqueOrThrow({ where: { appointmentId: ids.decComanda } })).amountCents, 2500);
  });

  test("clube: comissão por assinante, para o responsável; responsável Paulo não gera", async () => {
    // Débito 2%: 8900 − 178 = 8722 → 50% (regra de dezembro) = 4361.
    await createSubscriber(db, { customer: { name: "Assinante A", whatsapp: "(11) 90000-0001" }, planId: ids.plan, responsibleBarberId: ids.luiz, method: "DEBIT", requestId: randomUUID(), now: DEC_NOW });
    await createSubscriber(db, { customer: { name: "Assinante B", whatsapp: "(11) 90000-0002" }, planId: ids.plan, responsibleBarberId: ids.paulo, method: "DEBIT", requestId: randomUUID(), now: DEC_NOW });
    const club = await db.commission.findMany({ where: { kind: "CLUB" } });
    assert.equal(club.length, 1);
    assert.deepEqual([club[0]!.barberId, club[0]!.serviceGrossCents, club[0]!.serviceNetCents, club[0]!.amountCents], [ids.luiz, 8900, 8722, 4361]);

    const view = await getCommissionMonthView(db, { barberId: ids.luiz, monthKey: "2026-12", today: "2026-12-15" });
    assert.ok(view);
    assert.equal(view.summary.totalCents, 2500 + 4361);
    assert.equal(view.summary.pendingCents, 2500 + 4361);
    assert.equal(view.summary.club.commissionCents, 4361);
    assert.equal(view.summary.services.commissionCents, 2500);
  });

  test("Registrar pagamento: despesa Comissão, tudo PAGO, toque duplo devolve o mesmo, desfazer recusado", async () => {
    const requestId = randomUUID();
    const r = await registerCommissionPayout(db, { barberId: ids.luiz, monthKey: "2026-12", method: "PIX", requestId, now: DEC_NOW });
    assert.deepEqual([r.amountCents, r.count, r.repeated], [6861, 2, false]);
    assert.deepEqual(await registerCommissionPayout(db, { barberId: ids.luiz, monthKey: "2026-12", method: "PIX", requestId, now: DEC_NOW }), { ...r, repeated: true });
    await assert.rejects(registerCommissionPayout(db, { barberId: ids.luiz, monthKey: "2026-12", method: "PIX", requestId: randomUUID(), now: DEC_NOW }), /Nada pendente/);

    const payout = await db.commissionPayout.findUniqueOrThrow({ where: { id: r.payoutId }, include: { expense: { include: { category: true } } } });
    assert.equal(payout.expense?.amountCents, 6861);
    assert.equal(payout.expense?.barberId, ids.luiz);
    assert.equal(payout.expense?.category.kind, "COMMISSION");
    assert.equal(await db.commission.count({ where: { barberId: ids.luiz, status: "PAID", payoutId: r.payoutId } }), 2);
    // Novembro continua pendente.
    assert.equal((await db.commission.findUniqueOrThrow({ where: { appointmentId: ids.novComanda } })).status, "PENDING");

    await assert.rejects(undoFinalize(db, { id: ids.decComanda, now: DEC_NOW }), (e: unknown) => e instanceof ComandaError && /já foi paga/.test(e.message));

    const overview = await getCommissionsOverview(db, { monthKey: "2026-12" });
    const luiz = overview.find((o) => o.barberId === ids.luiz)!;
    assert.deepEqual([luiz.totalCents, luiz.paidCents, luiz.pendingCents], [6861, 6861, 0]);
    assert.equal(overview.find((o) => o.barberId === ids.paulo)?.neverEarns, true);
  });

  test("Números: o lucro tira a comissão do mês uma vez só (a despesa do pagamento fica fora)", async () => {
    const v = await getNumbersView(db, { period: periodOf("mes", "2026-12-15"), barberId: null, today: "2026-12-15" });
    const c = v.current;
    assert.equal(c.commissionsCents, 6861);
    assert.equal(c.expensesCents, 0);
    assert.equal(c.profitCents, c.totalCents - c.feesCents - c.productCostCents - 6861);
  });
});
