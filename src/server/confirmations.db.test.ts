// Tela Lançar contra um Postgres de verdade: confirmar comandas a confirmar (pagamento, clube, não veio,
// lote, desfazer, dois toques simultâneos) e lançamento rápido com toque duplo.
// ⚠️ APAGA o banco de TEST_DATABASE_URL (só host local). Obs sempre sintética.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getDayClosingView } from "./closing";
import { ConfirmationError, confirmPending, markNoShow, resolveMany, undoConfirmation } from "./confirmations";
import { getLaunchView } from "./launch";
import { createQuickVisit, deleteManualVisit } from "./manual-visits";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

const TABLES = [
  "pending_confirmations", "appointment_items", "appointments", "price_rule_items", "price_rules", "import_batches",
  "cash_closings", "expenses", "expense_categories", "payment_fees", "products", "services", "barbers",
];

const DAY = "2026-11-03";
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00-03:00`);
const now = new Date("2026-11-03T22:00:00Z");

describe("Lançar (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const id = { paulo: "", luiz: "", corte: "", barba: "", sobrancelha: "", ruleCorte: "", ruleCB: "" };
  let seq = 0;

  const pending = async (valueCents: number, extra: { notes?: string; hint?: "PIX" | "CASH" | "DEBIT" | "CREDIT"; time?: string } = {}) =>
    (
      await db.pendingConfirmation.create({
        data: {
          externalId: String(900000 + ++seq),
          barberId: id.paulo,
          scheduledAt: at(extra.time ?? "10:00"),
          valueCents,
          notes: extra.notes ?? null,
          paymentMethodHint: extra.hint ?? null,
        },
      })
    ).id;

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
    id.paulo = (await db.barber.create({ data: { name: "Paulo", appBarberCode: "PH", importsFromAppBarber: false } })).id;
    id.luiz = (await db.barber.create({ data: { name: "Luiz", appBarberCode: "L.F" } })).id;
    id.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 4000, sortOrder: 0 } })).id;
    id.barba = (await db.service.create({ data: { name: "Barba", category: "MAIN", defaultPriceCents: 4000, sortOrder: 1 } })).id;
    id.sobrancelha = (await db.service.create({ data: { name: "Sobrancelha", category: "EXTRA", defaultPriceCents: 1000, sortOrder: 2 } })).id;
    await db.paymentFee.createMany({
      data: [
        { method: "PIX", feeBps: 0 },
        { method: "CASH", feeBps: 0 },
        { method: "DEBIT", feeBps: 199 },
        { method: "CREDIT", feeBps: 498 },
      ],
    });
    id.ruleCorte = (
      await db.priceRule.create({
        data: { label: "Corte", amountCents: 4000, sortOrder: 0, items: { create: [{ serviceId: id.corte, unitPriceCents: 4000 }] } },
      })
    ).id;
    id.ruleCB = (
      await db.priceRule.create({
        data: {
          label: "Corte e barba",
          amountCents: 8000,
          sortOrder: 1,
          items: { create: [{ serviceId: id.corte, unitPriceCents: 4000, sortOrder: 0 }, { serviceId: id.barba, unitPriceCents: 4000, sortOrder: 1 }] },
        },
      })
    ).id;
  });

  beforeEach(async () => {
    await db.pendingConfirmation.deleteMany();
    await db.appointment.deleteMany();
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("confirmar com pagamento: visita APP_BARBER da comanda, horário da comanda, itens pela regra, taxa congelada", async () => {
    const pcId = await pending(8000, { time: "14:30" });
    const r = await confirmPending(db, { id: pcId, payment: "CREDIT", now });
    const pc = await db.pendingConfirmation.findUniqueOrThrow({ where: { id: pcId } });
    const v = await db.appointment.findUniqueOrThrow({ where: { id: r.appointmentId }, include: { items: { orderBy: { totalCents: "asc" } } } });
    assert.deepEqual([pc.status, pc.appointmentId, pc.resolvedAt?.toISOString()], ["CONFIRMED", v.id, now.toISOString()]);
    assert.deepEqual(
      [v.source, v.externalId, v.performedAt.toISOString(), v.barberId, v.paymentMethod, v.totalCents, v.feeBps, v.feeCents, v.netCents],
      ["APP_BARBER", pc.externalId, at("14:30").toISOString(), id.paulo, "CREDIT", 8000, 498, 398, 7602],
    );
    assert.deepEqual([v.classification, v.priceRuleId, v.subscriptionVisit], ["CLASSIFIED", id.ruleCB, false]);
    assert.equal(v.items.reduce((s, i) => s + i.totalCents, 0), 8000);
    assert.equal(r.ruleLabel, "Corte e barba");
  });

  test("confirmar valor sem regra: visita a classificar (sem itens)", async () => {
    const r = await confirmPending(db, { id: await pending(6500), payment: "PIX", now });
    const v = await db.appointment.findUniqueOrThrow({ where: { id: r.appointmentId }, include: { items: true } });
    assert.deepEqual([v.classification, v.totalCents, v.items.length], ["PENDING", 6500, 0]);
  });

  test("clube: status CLUB, visita de total 0 e subscriptionVisit, itens da regra a preço 0", async () => {
    const pcId = await pending(8000, { notes: "club", hint: "CASH" });
    const r = await confirmPending(db, { id: pcId, payment: "CLUB", now });
    const pc = await db.pendingConfirmation.findUniqueOrThrow({ where: { id: pcId } });
    const v = await db.appointment.findUniqueOrThrow({ where: { id: r.appointmentId }, include: { items: true } });
    assert.equal(pc.status, "CLUB");
    assert.deepEqual([v.totalCents, v.feeCents, v.netCents, v.subscriptionVisit, v.classification], [0, 0, 0, true, "CLASSIFIED"]);
    assert.deepEqual(v.items.map((i) => [i.unitPriceCents, i.totalCents]), [[0, 0], [0, 0]]);
    assert.deepEqual(new Set(v.items.map((i) => i.serviceId)), new Set([id.corte, id.barba]));
  });

  test("não veio: NO_SHOW sem visita; confirmar depois é recusado", async () => {
    const pcId = await pending(4000);
    await markNoShow(db, { id: pcId, now });
    assert.equal((await db.pendingConfirmation.findUniqueOrThrow({ where: { id: pcId } })).status, "NO_SHOW");
    assert.equal(await db.appointment.count(), 0);
    await assert.rejects(confirmPending(db, { id: pcId, payment: "PIX", now }), ConfirmationError);
  });

  test("desfazer: confirmação, clube e não veio voltam para a confirmar (a visita some)", async () => {
    const a = await pending(4000);
    const b = await pending(8000);
    const c = await pending(4000);
    await confirmPending(db, { id: a, payment: "PIX", now });
    await confirmPending(db, { id: b, payment: "CLUB", now });
    await markNoShow(db, { id: c, now });
    for (const pcId of [a, b, c]) await undoConfirmation(db, { id: pcId });
    const rows = await db.pendingConfirmation.findMany({ where: { id: { in: [a, b, c] } } });
    assert.ok(rows.every((r) => r.status === "PENDING" && r.appointmentId === null && r.resolvedAt === null));
    assert.equal(await db.appointment.count(), 0);
    assert.equal(await db.appointmentItem.count(), 0);
    // E pode ser confirmada de novo.
    await confirmPending(db, { id: a, payment: "CASH", now });
    assert.equal(await db.appointment.count(), 1);
  });

  test("desfazer duas vezes não quebra; cancelada no App Barber não volta", async () => {
    const a = await pending(4000);
    await undoConfirmation(db, { id: a });
    const cancelled = await db.pendingConfirmation.update({ where: { id: await pending(4000) }, data: { status: "CANCELLED" } });
    await assert.rejects(undoConfirmation(db, { id: cancelled.id }), ConfirmationError);
  });

  test("duas confirmações simultâneas da mesma comanda: só uma visita", async () => {
    const pcId = await pending(4000);
    const results = await Promise.allSettled([
      confirmPending(db, { id: pcId, payment: "PIX", now }),
      confirmPending(db, { id: pcId, payment: "CASH", now }),
      confirmPending(db, { id: pcId, payment: "CLUB", now }),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    for (const r of results) if (r.status === "rejected") assert.ok(r.reason instanceof ConfirmationError, String(r.reason));
    assert.equal(await db.appointment.count(), 1);
  });

  test("lote: mesma forma para várias, pulando as já resolvidas; lote de não veio", async () => {
    const ids = [await pending(4000, { time: "09:00" }), await pending(8000, { time: "10:00" }), await pending(6500, { time: "11:00" })];
    await markNoShow(db, { id: ids[1], now });
    const r = await resolveMany(db, { ids, choice: "DEBIT", now });
    assert.deepEqual(r, { done: 2, skipped: 1 });
    const visits = await db.appointment.findMany({ orderBy: { performedAt: "asc" } });
    assert.deepEqual(visits.map((v) => [v.paymentMethod, v.totalCents, v.feeCents]), [["DEBIT", 4000, 80], ["DEBIT", 6500, 129]]);

    const more = [await pending(4000), await pending(4000)];
    assert.deepEqual(await resolveMany(db, { ids: more, choice: "NO_SHOW", now }), { done: 2, skipped: 0 });
    assert.equal(await db.pendingConfirmation.count({ where: { status: "NO_SHOW" } }), 3);
  });

  test("lote simultâneo com confirmação individual: nenhuma comanda vira duas visitas", async () => {
    const ids = await Promise.all([1, 2, 3, 4].map(() => pending(4000)));
    await Promise.allSettled([resolveMany(db, { ids, choice: "PIX", now }), confirmPending(db, { id: ids[2], payment: "CASH", now })]);
    assert.equal(await db.appointment.count(), 4);
    assert.equal(await db.pendingConfirmation.count({ where: { status: "CONFIRMED" } }), 4);
  });

  test("lançamento rápido: visita MANUAL classificada pela regra, taxa congelada", async () => {
    const r = await createQuickVisit(db, {
      requestId: randomUUID(),
      barberId: id.paulo,
      optionKey: `rule:${id.ruleCB}`,
      payment: "DEBIT",
      performedAt: at("16:00"),
      performedAtApproximate: false,
    });
    const v = await db.appointment.findUniqueOrThrow({ where: { id: r.visitId }, include: { items: true } });
    assert.deepEqual([v.source, v.classification, v.totalCents, v.feeCents, v.priceRuleId, v.items.length], ["MANUAL", "CLASSIFIED", 8000, 159, id.ruleCB, 2]);
    assert.equal(r.duplicate, false);
  });

  test("lançamento rápido: serviço sem regra (Barba), clube e horário aproximado", async () => {
    const barba = await createQuickVisit(db, {
      requestId: randomUUID(),
      barberId: id.paulo,
      optionKey: `service:${id.barba}`,
      payment: "CASH",
      performedAt: at("12:00"),
      performedAtApproximate: true,
    });
    const v = await db.appointment.findUniqueOrThrow({ where: { id: barba.visitId } });
    assert.deepEqual([v.totalCents, v.performedAtApproximate, v.subscriptionVisit], [4000, true, false]);

    const club = await createQuickVisit(db, {
      requestId: randomUUID(),
      barberId: id.paulo,
      optionKey: `rule:${id.ruleCorte}`,
      payment: "CLUB",
      performedAt: at("13:00"),
      performedAtApproximate: false,
    });
    const c = await db.appointment.findUniqueOrThrow({ where: { id: club.visitId }, include: { items: true } });
    assert.deepEqual([c.totalCents, c.subscriptionVisit, c.classification, c.items[0].unitPriceCents], [0, true, "CLASSIFIED", 0]);
  });

  test("toque duplo: o mesmo requestId (em sequência ou simultâneo) cria UMA visita e devolve sucesso", async () => {
    const data = {
      requestId: randomUUID(),
      barberId: id.paulo,
      optionKey: `rule:${id.ruleCorte}`,
      payment: "PIX" as const,
      performedAt: at("17:00"),
      performedAtApproximate: false,
    };
    const results = await Promise.all([createQuickVisit(db, data), createQuickVisit(db, data), createQuickVisit(db, data)]);
    const again = await createQuickVisit(db, data);
    assert.equal(new Set([...results, again].map((r) => r.visitId)).size, 1);
    assert.equal(results.filter((r) => !r.duplicate).length, 1);
    assert.equal(again.duplicate, true);
    assert.equal(await db.appointment.count(), 1);
    // Desfazer apaga a visita.
    await deleteManualVisit(db, again.visitId);
    assert.equal(await db.appointment.count(), 0);
  });

  test("opção que não existe mais é recusada", async () => {
    await assert.rejects(
      createQuickVisit(db, {
        requestId: randomUUID(),
        barberId: id.paulo,
        optionKey: "rule:naoexiste",
        payment: "PIX",
        performedAt: at("17:00"),
        performedAtApproximate: false,
      }),
      /não está mais disponível/,
    );
  });

  test("tela e fechamento: clube conta em clientes mas fica fora do ticket e da barra; pendências não somam", async () => {
    await confirmPending(db, { id: await pending(8000, { time: "09:00" }), payment: "PIX", now });
    await confirmPending(db, { id: await pending(4000, { time: "10:00" }), payment: "CLUB", now });
    await pending(5000, { time: "15:00" }); // ainda a confirmar: não soma
    await markNoShow(db, { id: await pending(4000, { time: "16:00" }), now });

    const view = (await getLaunchView(db, { dayKey: DAY }))!;
    assert.equal(view.barber.id, id.paulo, "padrão: o primeiro barbeiro que não fecha comanda");
    assert.deepEqual([view.summary.visitCount, view.summary.clubVisitCount, view.summary.groups.grossCents, view.summary.tickets.generalCents], [2, 1, 8000, 8000]);
    assert.deepEqual(view.pending.map((p) => [p.valueCents, p.ruleLabel]), [[5000, null]]);
    assert.deepEqual(view.launched.map((l) => (l.kind === "visit" ? [l.kind, l.payment, l.totalCents] : [l.kind, l.valueCents])), [
      ["visit", "PIX", 8000],
      ["visit", "CLUB", 0],
      ["noShow", 4000],
    ]);

    const closing = await getDayClosingView(db, { dayKey: DAY });
    assert.deepEqual([closing.summary.visitCount, closing.summary.paidVisitCount, closing.summary.tickets.generalCents], [2, 1, 8000]);
    assert.deepEqual(closing.summary.byPayment.map((p) => [p.method, p.count]), [["PIX", 1], ["CASH", 0], ["DEBIT", 0], ["CREDIT", 0]]);
    assert.deepEqual(closing.toConfirm.map((t) => [t.count, t.totalCents]), [[1, 5000]]);
  });
});
