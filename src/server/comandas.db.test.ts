// Lista de comandas (/b/comandas) contra um Postgres de verdade: as três origens (cliente no app,
// barbeiro, encaixe), finalizada e não veio, filtro por barbeiro, abertas de dias anteriores e o selo.
// ⚠️ APAGA o banco apontado por TEST_DATABASE_URL; só roda com host local (use `pnpm test:db`).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { comandaTotals, filterComandas } from "@/domain/comandas-list";
import { createWalkIn, finalizeComanda, markBookingNoShow, openComandaFromBooking } from "./comanda";
import { listComandas, openComandasCount } from "./comandas";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

const TABLES = [
  "appointment_payments", "appointment_items", "pending_confirmations", "appointments", "bookings", "schedule_blocks", "working_hours",
  "subscription_payments", "subscriptions", "plans", "profiles", "customers", "service_components", "price_rule_items", "price_rules",
  "import_batches", "cash_closings", "expenses", "recurring_expenses", "expense_categories", "goals", "payment_fees", "products", "services", "barbers",
];

// Terça, 15/12/2026. 13:00 em Brasília = 16:00 UTC.
const DAY = "2026-12-15";
const NOW = new Date("2026-12-15T16:00:00Z");
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00-03:00`);

describe("lista de comandas (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const ids = { paulo: "", luiz: "", corte: "", a: "", b: "", c: "", app: "", barber: "", walkIn: "", noShow: "", old: "" };

  const booking = (barberId: string, customerId: string, day: string, start: string, origin: "CLIENT_APP" | "BARBER") =>
    db.booking.create({
      data: { customerId, barberId, serviceId: ids.corte, startsAt: at(day, start), endsAt: new Date(at(day, start).getTime() + 45 * 60_000), priceCents: 5000, durationMin: 45, origin },
      select: { id: true },
    });

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
    ids.paulo = (await db.barber.create({ data: { name: "Paulo", appBarberCode: "PH", importsFromAppBarber: false } })).id;
    ids.luiz = (await db.barber.create({ data: { name: "Luiz", appBarberCode: "L.F" } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 5000, durationMin: 45 } })).id;
    await db.paymentFee.createMany({ data: [{ method: "PIX", feeBps: 100 }, { method: "CASH", feeBps: 0 }, { method: "DEBIT", feeBps: 199 }, { method: "CREDIT", feeBps: 498 }] });
    ids.a = (await db.customer.create({ data: { name: "Cliente A", whatsapp: "+5511900000011" } })).id;
    ids.b = (await db.customer.create({ data: { name: "Cliente B", whatsapp: "+5511900000012" } })).id;
    ids.c = (await db.customer.create({ data: { name: "Cliente C", whatsapp: "+5511900000013" } })).id;

    // Cliente pelo app (Luiz, 09:00) → finalizada no Pix.
    const app = await booking(ids.luiz, ids.a, DAY, "09:00", "CLIENT_APP");
    ids.app = await openComandaFromBooking(db, { bookingId: app.id, now: NOW });
    await finalizeComanda(db, { id: ids.app, requestId: randomUUID(), mode: { kind: "PAY", payments: [{ method: "PIX", installments: 1, amountCents: 5000 }] }, now: NOW });
    // Barbeiro marcou (Paulo, 10:00) → aberta.
    const byBarber = await booking(ids.paulo, ids.b, DAY, "10:00", "BARBER");
    ids.barber = await openComandaFromBooking(db, { bookingId: byBarber.id, now: NOW });
    // Encaixe agora (Luiz) → aberta, origem WALK_IN.
    const walkIn = await createWalkIn(db, { requestId: randomUUID(), barberId: ids.luiz, serviceId: ids.corte, customerName: "", customerWhatsapp: "(11) 90000-0013", dayKey: DAY, startMin: null, now: NOW });
    ids.walkIn = walkIn.kind === "comanda" ? walkIn.appointmentId : "";
    // Não veio (Paulo, 11:00).
    const noShow = await booking(ids.paulo, ids.a, DAY, "11:00", "CLIENT_APP");
    ids.noShow = noShow.id;
    await markBookingNoShow(db, { bookingId: noShow.id, now: NOW });
    // Aberta esquecida de ontem (Paulo).
    const old = await booking(ids.paulo, ids.c, "2026-12-12", "15:00", "CLIENT_APP");
    ids.old = await openComandaFromBooking(db, { bookingId: old.id, now: at("2026-12-12", "15:00") });
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("todos: origens, situações, totais e abertas de antes", async () => {
    const { rows, openBefore } = await listComandas(db, { dayKey: DAY, barberIds: [ids.paulo, ids.luiz] });
    const byId = new Map(rows.map((r) => [r.id, r]));
    assert.deepEqual([byId.get(ids.app)?.origin, byId.get(ids.app)?.status, byId.get(ids.app)?.payments], ["CLIENT_APP", "finalizada", ["PIX"]]);
    assert.deepEqual([byId.get(ids.barber)?.origin, byId.get(ids.barber)?.status], ["BARBER", "aberta"]);
    assert.deepEqual([byId.get(ids.walkIn)?.origin, byId.get(ids.walkIn)?.status], ["WALK_IN", "aberta"]);
    assert.deepEqual([byId.get(ids.noShow)?.origin, byId.get(ids.noShow)?.status], ["CLIENT_APP", "nao-veio"]);
    assert.equal(byId.has(ids.old), false, "a de ontem não entra no dia");
    assert.equal(openBefore, 1);
    assert.deepEqual(byId.get(ids.app)?.items, ["Corte"]);
    assert.deepEqual(comandaTotals(rows), { open: { count: 2, cents: 10000 }, closed: { count: 1, cents: 5000 }, noShow: 1 });
    assert.deepEqual(filterComandas(rows, "abertas").map((r) => r.id).sort(), [ids.barber, ids.walkIn].sort());
  });

  test("filtro por barbeiro", async () => {
    const luiz = await listComandas(db, { dayKey: DAY, barberIds: [ids.luiz] });
    assert.deepEqual(luiz.rows.map((r) => r.id).sort(), [ids.app, ids.walkIn].sort());
    assert.equal(luiz.openBefore, 0);
  });

  test("selo: abertas de qualquer dia, do barbeiro ou de todos", async () => {
    assert.equal(await openComandasCount(db, { barberIds: null }), 3);
    assert.equal(await openComandasCount(db, { barberIds: [ids.paulo] }), 2);
    assert.equal(await openComandasCount(db, { barberIds: [ids.luiz] }), 1);
  });
});
