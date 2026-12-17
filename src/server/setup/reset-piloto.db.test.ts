// pnpm reset:piloto contra um Postgres de verdade (local): conta quem sai e quem fica, apaga o movimento
// numa transação, mantém cadastros e TODAS as contas (OWNER, BARBER, ADMIN e CLIENT, que só perde o
// vínculo com o cliente), folga futura fica, tabela desconhecida para tudo, e rodar 2x não quebra.
// ⚠️ APAGA o banco de TEST_DATABASE_URL (só host local).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { toDbDate } from "@/lib/dates";
import { createSubscriber } from "../club-admin";
import { createWalkIn, finalizeComanda } from "../comanda";
import { saveCommissionRule } from "../commissions";
import { applyResetPiloto, DELETE_ALL, listAccounts, planResetPiloto, ResetPilotoError } from "./reset-piloto";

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

// Terça, 15/12/2026, 13:00 em Brasília.
const NOW = new Date("2026-12-15T16:00:00Z");

describe("reset do piloto (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const acc = { admin: randomUUID(), owner: randomUUID(), barber: randomUUID(), client: randomUUID() };
  const ids = { paulo: "", luiz: "", corte: "", customer: "", futureTimeOff: "" };

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
    await db.$executeRawUnsafe(`DELETE FROM auth.users`);
    await db.shopSettings.update({ where: { id: 1 }, data: { acceptsInstallments: false } });

    // Cadastros (ficam).
    ids.paulo = (await db.barber.create({ data: { name: "Paulo", appBarberCode: "PH", importsFromAppBarber: false } })).id;
    ids.luiz = (await db.barber.create({ data: { name: "Luiz", appBarberCode: "L.F" } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 5000, durationMin: 45 } })).id;
    await db.product.create({ data: { name: "Pomada (teste)", priceCents: 3600, costCents: 1800 } });
    await db.paymentFee.createMany({ data: [{ method: "PIX", feeBps: 100 }, { method: "CASH", feeBps: 0 }, { method: "DEBIT", feeBps: 200 }, { method: "CREDIT", feeBps: 498 }] });
    const commissionCategory = await db.expenseCategory.create({ data: { name: "Comissão", kind: "COMMISSION" } });
    await db.workingHours.createMany({ data: [ids.paulo, ids.luiz].map((barberId) => ({ barberId, weekday: 2, startMin: 9 * 60, endMin: 19 * 60 })) });
    const plan = await db.plan.create({ data: { name: "2 cortes por mês", priceCents: 8900, cutsPerCycle: 2 } });
    await db.priceRule.create({ data: { amountCents: 4000, label: "Corte", items: { create: [{ serviceId: ids.corte, unitPriceCents: 4000 }] } } });
    await saveCommissionRule(db, { barberId: ids.luiz, monthKey: "2026-12", serviceBps: 6000, productBps: 1000, deductProductCost: true });

    // Contas: ADMIN (sem barbeiro), OWNER Paulo, BARBER Luiz e um CLIENT ligado a um cliente.
    await db.$executeRaw`INSERT INTO auth.users (id, email) VALUES
      (${acc.admin}::uuid, 'admin@exemplo.com'), (${acc.owner}::uuid, 'paulo@exemplo.com'),
      (${acc.barber}::uuid, 'luiz@exemplo.com'), (${acc.client}::uuid, 'cliente@exemplo.com')`;
    ids.customer = (await db.customer.create({ data: { name: "Cliente A", whatsapp: "+5511900000001" } })).id;
    await db.profile.create({ data: { id: acc.admin, role: "ADMIN" } });
    await db.profile.create({ data: { id: acc.owner, role: "OWNER", barberId: ids.paulo } });
    await db.profile.create({ data: { id: acc.barber, role: "BARBER", barberId: ids.luiz } });
    await db.profile.create({ data: { id: acc.client, role: "CLIENT", customerId: ids.customer } });

    // Movimento (sai): agendamento com aviso, comanda finalizada com comissão, clube, importação,
    // a confirmar, caixa, despesa, metas e bloqueios.
    const booking = await db.booking.create({
      data: {
        customerId: ids.customer, barberId: ids.luiz, serviceId: ids.corte, priceCents: 5000, durationMin: 45, origin: "CLIENT_APP",
        startsAt: new Date("2026-12-16T13:00:00Z"), endsAt: new Date("2026-12-16T13:45:00Z"),
      },
    });
    await db.notification.create({ data: { profileId: acc.barber, kind: "BOOKED", bookingId: booking.id, text: "Novo agendamento" } });
    const walkIn = await createWalkIn(db, { requestId: randomUUID(), barberId: ids.luiz, serviceId: ids.corte, customerName: "", customerWhatsapp: "", dayKey: "2026-12-15", startMin: null, now: NOW });
    assert.equal(walkIn.kind, "comanda");
    await finalizeComanda(db, {
      id: walkIn.kind === "comanda" ? walkIn.appointmentId : "",
      requestId: randomUUID(),
      mode: { kind: "PAY", payments: [{ method: "CASH", installments: 1, amountCents: 5000 }] },
      now: NOW,
    });
    await createSubscriber(db, { customer: { id: ids.customer }, planId: plan.id, responsibleBarberId: ids.luiz, method: "PIX", requestId: randomUUID(), now: NOW });
    const batch = await db.importBatch.create({ data: { source: "APP_BARBER", fileName: "historico.xlsx" } });
    await db.appointment.create({
      data: {
        source: "APP_BARBER", externalId: "90001", importBatchId: batch.id, performedAt: new Date("2026-12-01T15:00:00Z"), barberId: ids.luiz,
        paymentMethod: "PIX", feeBps: 100, totalCents: 4000, feeCents: 40, netCents: 3960,
      },
    });
    await db.pendingConfirmation.create({ data: { externalId: "90002", barberId: ids.paulo, scheduledAt: new Date("2026-12-02T15:00:00Z"), valueCents: 4000 } });
    await db.cashClosing.create({ data: { date: toDbDate("2026-12-14"), expectedCashCents: 0, countedCashCents: 0, differenceCents: 0 } });
    await db.expense.create({ data: { date: toDbDate("2026-12-10"), categoryId: commissionCategory.id, amountCents: 1000, barberId: ids.luiz } });
    await db.goal.create({ data: { barberId: ids.luiz, month: toDbDate("2026-12-01"), totalCents: 500_000 } });
    await db.unitGoal.create({ data: { month: toDbDate("2026-12-01"), totalCents: 900_000 } });
    await db.scheduleBlock.createMany({
      data: [
        { barberId: ids.luiz, kind: "BLOCK", startsAt: new Date("2026-12-18T15:00:00Z"), endsAt: new Date("2026-12-18T16:00:00Z") },
        { barberId: ids.luiz, kind: "TIME_OFF", startsAt: new Date("2026-12-01T03:00:00Z"), endsAt: new Date("2026-12-02T03:00:00Z") },
      ],
    });
    ids.futureTimeOff = (
      await db.scheduleBlock.create({ data: { barberId: ids.paulo, kind: "TIME_OFF", startsAt: new Date("2026-12-24T03:00:00Z"), endsAt: new Date("2026-12-27T03:00:00Z") } })
    ).id;
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("planejar: conta quem sai e quem fica sem apagar nada", async () => {
    const plan = await planResetPiloto(db, NOW);
    assert.deepEqual(plan.unknown, []);
    const by = new Map(plan.tables.map((t) => [t.table, t]));
    assert.equal(by.get("appointments")!.leaves, 2); // a comanda e a visita do App Barber
    assert.equal(by.get("commissions")!.leaves, 2); // comanda + mensalidade do Luiz
    assert.equal(by.get("customers")!.leaves, 1);
    assert.equal(by.get("goals")!.leaves, 1);
    assert.equal(by.get("unit_goals")!.leaves, 1);
    assert.equal(by.get("notifications")!.leaves, 1);
    assert.deepEqual([by.get("schedule_blocks")!.leaves, by.get("schedule_blocks")!.stays], [2, 1]);
    assert.deepEqual([by.get("barbers")!.leaves, by.get("barbers")!.stays], [0, 2]);
    assert.equal(by.get("profiles")!.stays, 4);
    assert.equal(plan.profilesUnlinked, 1);
    // Só planejou.
    assert.equal(await db.appointment.count(), 2);
  });

  test("tabela desconhecida: para antes de apagar qualquer coisa", async () => {
    await db.$executeRawUnsafe(`CREATE TABLE "tabela_nova" (id int)`);
    try {
      assert.deepEqual((await planResetPiloto(db, NOW)).unknown, ["tabela_nova"]);
      await assert.rejects(applyResetPiloto(db, NOW), (e: unknown) => e instanceof ResetPilotoError && /tabela_nova/.test(e.message) && /Nada foi apagado/.test(e.message));
      assert.equal(await db.appointment.count(), 2);
      assert.equal(await db.customer.count(), 1);
    } finally {
      await db.$executeRawUnsafe(`DROP TABLE "tabela_nova"`);
    }
  });

  test("aplicar: zera o movimento, mantém cadastros e todas as contas", async () => {
    const r = await applyResetPiloto(db, NOW);
    for (const t of r.after) if (t.kind === "apaga") assert.equal(t.stays, 0, t.table);
    for (const { table } of DELETE_ALL) {
      const [{ n }] = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM "${table}"`);
      assert.equal(Number(n), 0, `${table} devia ficar vazia`);
    }
    // Folga futura fica; bloqueio e folga passada saem.
    assert.deepEqual((await db.scheduleBlock.findMany({ select: { id: true } })).map((b) => b.id), [ids.futureTimeOff]);
    // Cadastros.
    assert.equal(await db.barber.count(), 2);
    assert.equal(await db.service.count(), 1);
    assert.equal(await db.product.count(), 1);
    assert.equal(await db.paymentFee.count(), 4);
    assert.equal(await db.expenseCategory.count(), 1);
    assert.equal(await db.workingHours.count(), 2);
    assert.equal(await db.plan.count(), 1);
    assert.equal(await db.priceRule.count(), 1);
    assert.equal(await db.commissionRule.count(), 1);
    // Contas: todas ficam, com o papel e o barbeiro; o cliente só perde o vínculo.
    const profiles = await db.profile.findMany({ select: { id: true, role: true, barberId: true, customerId: true } });
    const byId = new Map(profiles.map((p) => [p.id, p]));
    assert.equal(profiles.length, 4);
    assert.deepEqual([byId.get(acc.admin)!.role, byId.get(acc.admin)!.barberId], ["ADMIN", null]);
    assert.deepEqual([byId.get(acc.owner)!.role, byId.get(acc.owner)!.barberId], ["OWNER", ids.paulo]);
    assert.deepEqual([byId.get(acc.barber)!.role, byId.get(acc.barber)!.barberId], ["BARBER", ids.luiz]);
    assert.deepEqual([byId.get(acc.client)!.role, byId.get(acc.client)!.customerId], ["CLIENT", null]);
    const [{ n: users }] = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*)::bigint AS n FROM auth.users`;
    assert.equal(Number(users), 4);

    const accounts = await listAccounts(db);
    assert.deepEqual(accounts.map((a) => [a.email, a.role]), [
      ["admin@exemplo.com", "ADMIN"],
      ["paulo@exemplo.com", "OWNER"],
      ["luiz@exemplo.com", "BARBER"],
      ["cliente@exemplo.com", "CLIENT"],
    ]);
  });

  test("rodar de novo: nada a apagar e não quebra", async () => {
    const plan = await planResetPiloto(db, NOW);
    assert.equal(plan.tables.reduce((sum, t) => sum + t.leaves, 0), 0);
    const r = await applyResetPiloto(db, NOW);
    assert.equal(r.before.tables.reduce((sum, t) => sum + t.leaves, 0), 0);
    assert.equal(await db.barber.count(), 2);
    assert.equal(await db.profile.count(), 4);
    assert.equal(await db.scheduleBlock.count(), 1);
  });
});
