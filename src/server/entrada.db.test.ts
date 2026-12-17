// Fase 6 (telas de entrada), no banco: horários, taxas por parcela, clube (mensalidade e um ACTIVE
// por cliente) e clientes sumidos. ⚠️ APAGA o banco de TEST_DATABASE_URL (só host local).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { dayBoundsBR, toDbDate } from "@/lib/dates";
import { ALREADY_SUBSCRIBED, cancelSubscription, clubStats, createSubscriber, listSubscribers, registerPayment } from "./club-admin";
import { findOrCreateCustomer, getCustomerDetail, listCustomers, updateCustomer } from "./customers";
import { getFeeTable, installmentOptions, saveFees } from "./fees";
import { feeFor } from "./payments";
import { addTimeOff, getWeek, listTimeOff, saveShopSettings, saveWeek, ScheduleError } from "./schedule";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

const MORNING = { start: 540, end: 720 };
const AFTERNOON = { start: 780, end: 1140 };

describe("telas de entrada (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const id = { luiz: "", paulo: "", corte: "", plan: "" };

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`
      TRUNCATE "barbers", "services", "products", "payment_fees", "expense_categories", "customers", "plans", "profiles",
        "appointments", "bookings", "subscriptions", "subscription_payments", "working_hours", "schedule_blocks" CASCADE`);
    id.luiz = (await db.barber.create({ data: { name: "Luiz" } })).id;
    id.paulo = (await db.barber.create({ data: { name: "Paulo", importsFromAppBarber: false } })).id;
    id.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 4000, durationMin: 45 } })).id;
    id.plan = (await db.plan.create({ data: { name: "2 cortes por mês", priceCents: 8900, cutsPerCycle: 2 } })).id;
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("horários: salvar a semana; faixas sobrepostas recusadas com mensagem (servidor e banco)", async () => {
    await saveWeek(db, id.paulo, [
      { weekday: 2, ranges: [MORNING, AFTERNOON] },
      { weekday: 0, ranges: [] },
    ]);
    const week = await getWeek(db, id.paulo);
    assert.deepEqual(week[2].ranges, [MORNING, AFTERNOON]);
    assert.deepEqual(week[0].ranges, []);

    await assert.rejects(
      saveWeek(db, id.paulo, [{ weekday: 3, ranges: [MORNING, { start: 700, end: 800 }] }]),
      (e: Error) => e instanceof ScheduleError && e.message === "Quarta: faixas 1 e 2 se sobrepõem.",
    );
    // A semana antiga continua (a transação não começou).
    assert.deepEqual((await getWeek(db, id.paulo))[2].ranges, [MORNING, AFTERNOON]);
    // Direto no banco a EXCLUDE recusa a sobreposição.
    await assert.rejects(db.workingHours.create({ data: { barberId: id.paulo, weekday: 2, startMin: 600, endMin: 660 } }), /working_hours_no_overlap|23P01|conflict/i);
  });

  test("folga de dias inteiros e configuração da agenda", async () => {
    await addTimeOff(db, { barberId: null, startKey: "2026-12-25", endKey: "2026-12-25", reason: "Natal" });
    await addTimeOff(db, { barberId: id.luiz, startKey: "2027-01-10", endKey: "2027-01-20", reason: "Férias" });
    const paulo = await listTimeOff(db, { barberId: id.paulo, now: new Date("2026-12-12T12:00:00Z") });
    assert.deepEqual(paulo.map((t) => [t.startKey, t.endKey, t.barberName]), [["2026-12-25", "2026-12-25", null]]);
    const block = await db.scheduleBlock.findFirstOrThrow({ where: { reason: "Natal" } });
    assert.equal(block.startsAt.getTime(), dayBoundsBR("2026-12-25").start.getTime());
    assert.equal(block.endsAt.getTime(), dayBoundsBR("2026-12-26").start.getTime());
    await assert.rejects(addTimeOff(db, { barberId: null, startKey: "2026-12-25", endKey: "2026-12-24", reason: null }), ScheduleError);

    await saveShopSettings(db, { name: "Barbearia PH", address: "Rua Fictícia, 1", whatsapp: "(11) 90000-0000", instagram: "@barbearia.teste", slotIntervalMin: 30, bookingHorizonDays: 45 });
    const saved = await db.shopSettings.findUniqueOrThrow({ where: { id: 1 }, select: { whatsapp: true, instagram: true } });
    assert.deepEqual(saved, { whatsapp: "5511900000000", instagram: "barbearia.teste" });
    await assert.rejects(
      saveShopSettings(db, { name: "X", address: null, whatsapp: "123", instagram: null, slotIntervalMin: 15, bookingHorizonDays: 30 }),
      /WhatsApp da barbearia inválido/,
    );
    assert.equal((await db.shopSettings.findUniqueOrThrow({ where: { id: 1 } })).slotIntervalMin, 30);
    await assert.rejects(saveShopSettings(db, { name: "X", address: null, whatsapp: null, instagram: null, slotIntervalMin: 7, bookingHorizonDays: 30 }), /Intervalo inválido/);
  });

  test("taxas: à vista e por parcela; desligar o parcelado guarda as taxas; parcela vazia sai", async () => {
    await saveFees(db, { base: { PIX: 0, DEBIT: 199, CREDIT: 498 }, acceptsInstallments: true, installments: { 2: 550, 3: 620, 4: null } });
    assert.equal(await feeFor(db, "CREDIT", 3), 620);
    assert.equal(await feeFor(db, "CREDIT", 1), 498);
    assert.deepEqual(await installmentOptions(db), [
      { installments: 2, feeBps: 550 },
      { installments: 3, feeBps: 620 },
    ]);
    await saveFees(db, { base: { DEBIT: 210 }, acceptsInstallments: false, installments: { 2: null } });
    assert.deepEqual(await installmentOptions(db), []);
    const table = await getFeeTable(db);
    assert.equal(table.acceptsInstallments, false);
    assert.equal(table.installments.find((i) => i.installments === 2)?.feeBps, 550);
    await saveFees(db, { base: {}, acceptsInstallments: true, installments: { 2: 560, 3: null } });
    assert.deepEqual(await installmentOptions(db), [{ installments: 2, feeBps: 560 }]);
    await assert.rejects(saveFees(db, { base: {}, acceptsInstallments: true, installments: { 2: null } }), /pelo menos uma parcela/);
  });

  test("clube: novo assinante com a 1ª mensalidade, um ACTIVE por cliente, toque duplo", async () => {
    await db.paymentFee.upsert({ where: { method_installments: { method: "DEBIT", installments: 1 } }, create: { method: "DEBIT", feeBps: 199 }, update: { feeBps: 199 } });
    const now = new Date("2026-12-12T15:00:00Z");
    const requestId = randomUUID();
    const first = await createSubscriber(db, { customer: { name: "Cliente Clube", whatsapp: "(11) 90000-1111" }, planId: id.plan, responsibleBarberId: id.luiz, method: "DEBIT", requestId, now });
    assert.equal(first.repeated, false);
    const again = await createSubscriber(db, { customer: { name: "Cliente Clube", whatsapp: "(11) 90000-1111" }, planId: id.plan, responsibleBarberId: id.luiz, method: "DEBIT", requestId, now });
    assert.deepEqual(again, { subscriptionId: first.subscriptionId, repeated: true });
    assert.equal(await db.subscriptionPayment.count(), 1);

    const sub = await db.subscription.findUniqueOrThrow({ where: { id: first.subscriptionId }, include: { payments: true, customer: true } });
    assert.equal(sub.customer.whatsapp, "+5511900001111");
    assert.equal(sub.cycleStart.toISOString().slice(0, 10), "2026-12-12");
    assert.equal(sub.dueDate.toISOString().slice(0, 10), "2027-01-12");
    assert.deepEqual([sub.payments[0].amountCents, sub.payments[0].feeBps, sub.payments[0].feeCents, sub.payments[0].netCents], [8900, 199, 177, 8723]);

    // O mesmo cliente (pelo WhatsApp) não pode ter duas ativas.
    await assert.rejects(
      createSubscriber(db, { customer: { name: "Outro nome", whatsapp: "11900001111" }, planId: id.plan, responsibleBarberId: id.luiz, method: "PIX", requestId: randomUUID(), now }),
      (e: Error) => e.message === ALREADY_SUBSCRIBED,
    );
    // O banco garante mesmo sem passar pelo servidor (índice parcial).
    await assert.rejects(
      db.subscription.create({ data: { customerId: sub.customerId, planId: id.plan, cycleStart: toDbDate("2026-12-12"), dueDate: toDbDate("2027-01-12") } }),
      /subscriptions_one_active_per_customer|Unique constraint/,
    );
  });

  test("clube: mensalidade com ciclo novo e taxa congelada; atrasada começa no dia; cancelar", async () => {
    const customerId = await findOrCreateCustomer(db, { name: "Atrasado", whatsapp: null });
    const sub = await db.subscription.create({ data: { customerId, planId: id.plan, cycleStart: toDbDate("2026-11-05"), dueDate: toDbDate("2026-12-05") } });
    const [row] = (await listSubscribers(db, "2026-12-12")).filter((s) => s.id === sub.id);
    assert.equal(row.label, "Atrasado");

    await db.paymentFee.upsert({ where: { method_installments: { method: "CREDIT", installments: 1 } }, create: { method: "CREDIT", feeBps: 498 }, update: { feeBps: 498 } });
    const requestId = randomUUID();
    const paid = await registerPayment(db, sub.id, { method: "CREDIT", requestId, now: new Date("2026-12-12T15:00:00Z") });
    assert.deepEqual(paid, { dueKey: "2027-01-12", repeated: false });
    // Toque duplo (ao mesmo tempo): um registro só.
    const twice = await Promise.all([
      registerPayment(db, sub.id, { method: "CREDIT", requestId, now: new Date() }),
      registerPayment(db, sub.id, { method: "CREDIT", requestId, now: new Date() }),
    ]);
    assert.ok(twice.every((r) => r.repeated));
    const payments = await db.subscriptionPayment.findMany({ where: { subscriptionId: sub.id } });
    assert.equal(payments.length, 1);
    assert.deepEqual([payments[0].feeBps, payments[0].feeCents], [498, 443]);

    // Taxa muda depois: a mensalidade paga continua com a taxa do dia.
    await db.paymentFee.update({ where: { method_installments: { method: "CREDIT", installments: 1 } }, data: { feeBps: 300 } });
    assert.equal((await db.subscriptionPayment.findFirstOrThrow({ where: { subscriptionId: sub.id } })).feeBps, 498);

    // Paga antes de vencer: o ciclo continua do vencimento.
    const early = await registerPayment(db, sub.id, { method: "PIX", requestId: randomUUID(), now: new Date("2027-01-10T15:00:00Z") });
    assert.equal(early.dueKey, "2027-02-12");
    const updated = await db.subscription.findUniqueOrThrow({ where: { id: sub.id } });
    assert.equal(updated.cycleStart.toISOString().slice(0, 10), "2027-01-12");

    const stats = await clubStats(db, "2026-12-12");
    assert.equal(stats.paymentsMonthCents, 8900 * 2);

    // "Pago em" num dia passado: o ciclo da atrasada e a Recorrência usam o dia em que pagou.
    const lateCustomer = await findOrCreateCustomer(db, { name: "Pagou ontem", whatsapp: null });
    const late = await db.subscription.create({ data: { customerId: lateCustomer, planId: id.plan, cycleStart: toDbDate("2026-11-05"), dueDate: toDbDate("2026-12-05") } });
    const payLate = (paidDayKey: string) => registerPayment(db, late.id, { method: "PIX", requestId: randomUUID(), now: new Date("2026-12-12T15:00:00Z"), paidDayKey });
    await assert.rejects(payLate("2026-12-13"), /futuro/);
    await assert.rejects(payLate("2026-11-04"), /antes do ciclo/);
    assert.equal((await payLate("2026-12-10")).dueKey, "2027-01-10");
    const latePayment = await db.subscriptionPayment.findFirstOrThrow({ where: { subscriptionId: late.id } });
    assert.equal(latePayment.paidAt.toISOString(), "2026-12-10T15:00:00.000Z");

    await cancelSubscription(db, sub.id, new Date());
    await assert.rejects(registerPayment(db, sub.id, { method: "PIX", requestId: randomUUID(), now: new Date() }), /cancelada/);
    await assert.rejects(cancelSubscription(db, sub.id, new Date()), /já cancelada/);
  });

  test("clientes: sumidos 60+ dias, novos no mês, busca e editar WhatsApp", async () => {
    const visit = (customerId: string, performedAt: string, totalCents = 4000) =>
      db.appointment.create({
        data: { customerId, performedAt: new Date(performedAt), barberId: id.luiz, paymentMethod: "PIX", feeBps: 0, totalCents, feeCents: 0, netCents: totalCents, status: "CLOSED" },
      });
    const gone = await findOrCreateCustomer(db, { name: "Sumido Silva", whatsapp: "11900002222" });
    const regular = await findOrCreateCustomer(db, { name: "Frequente Souza", whatsapp: "11900003333" });
    const edge = await findOrCreateCustomer(db, { name: "Quase Sumido", whatsapp: null });
    await visit(gone, "2026-09-01T15:00:00Z");
    await visit(gone, "2026-10-13T15:00:00Z"); // 60 dias antes de 12/12
    await visit(regular, "2026-12-10T15:00:00Z");
    await visit(regular, "2026-11-10T15:00:00Z", 8000);
    await visit(edge, "2026-10-14T15:00:00Z"); // 59 dias
    // Comanda aberta não conta como visita.
    await db.appointment.create({ data: { customerId: edge, performedAt: new Date("2026-12-12T15:00:00Z"), barberId: id.luiz, paymentMethod: "PIX", feeBps: 0, totalCents: 0, feeCents: 0, netCents: 0, status: "OPEN" } });

    const missing = await listCustomers(db, { filter: "sumidos", todayKey: "2026-12-12" });
    assert.deepEqual(missing.rows.map((r) => r.name), ["Sumido Silva"]);
    assert.equal(missing.missingCount, 1);
    assert.deepEqual([missing.rows[0].visitCount, missing.rows[0].lastVisitKey, missing.rows[0].totalCents], [2, "2026-10-13", 8000]);

    const all = await listCustomers(db, { todayKey: "2026-12-12" });
    assert.equal(all.rows[0].name, "Frequente Souza");
    assert.deepEqual((await listCustomers(db, { query: "souza", todayKey: "2026-12-12" })).rows.map((r) => r.name), ["Frequente Souza"]);
    assert.deepEqual((await listCustomers(db, { query: "3333", todayKey: "2026-12-12" })).rows.map((r) => r.name), ["Frequente Souza"]);
    assert.ok((await listCustomers(db, { filter: "assinantes", todayKey: "2026-12-12" })).rows.every((r) => r.subscriber));

    const detail = await getCustomerDetail(db, regular);
    assert.equal(detail?.visitCount, 2);
    assert.equal(detail?.comandas.length, 2);

    await updateCustomer(db, regular, { name: "Frequente S.", whatsapp: "(11) 90000-4444" });
    assert.equal((await db.customer.findUniqueOrThrow({ where: { id: regular } })).whatsapp, "+5511900004444");
    await assert.rejects(updateCustomer(db, regular, { name: "X", whatsapp: "11900002222" }), /outro cliente/);
    await assert.rejects(updateCustomer(db, regular, { name: "X", whatsapp: "123" }), /WhatsApp inválido/);
  });
});
