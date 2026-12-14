// Agenda em grade contra um Postgres de verdade: vários dias de uma vez, lotação dos dias e remarcar
// pelo arrastar (permissão por papel, expediente, bloqueio, conflito, toque duplo e Desfazer).
// ⚠️ APAGA o banco apontado por TEST_DATABASE_URL; só roda com host local (use `pnpm test:db`).

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getAgendaDays, getDaysLoad, moveBookingByStaff } from "./agenda";
import { ComandaError, openComandaFromBooking } from "./comanda";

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

// Terça, 15/12/2026, 13:00 em Brasília. Quarta 16 é futuro; segunda 14 é passado (e fechado).
const NOW = new Date("2026-12-15T16:00:00Z");
const WED = "2026-12-16";
const at = (day: string, hhmm: string) => new Date(`${day}T${hhmm}:00-03:00`);
const H = (h: number, m = 0) => h * 60 + m;

async function rejectsWith(fn: () => Promise<unknown>, pattern: RegExp) {
  await assert.rejects(fn, (e: unknown) => {
    assert.ok(e instanceof ComandaError, `esperava ComandaError, veio ${String(e)}`);
    assert.match(e.message, pattern);
    return true;
  });
}

describe("agenda em grade (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const ids = { paulo: "", luiz: "", corte: "", a: "", b: "" };
  const owner = () => ({ role: "OWNER" as const, barberId: ids.paulo });
  const luiz = () => ({ role: "BARBER" as const, barberId: ids.luiz });

  const book = async (customerId: string, barberId: string, day: string, hhmm: string, minutes = 45) =>
    (
      await db.booking.create({
        data: {
          customerId,
          barberId,
          serviceId: ids.corte,
          startsAt: at(day, hhmm),
          endsAt: new Date(at(day, hhmm).getTime() + minutes * 60_000),
          priceCents: 5000,
          durationMin: minutes,
          origin: "CLIENT_APP",
        },
      })
    ).id;

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
    ids.paulo = (await db.barber.create({ data: { name: "Paulo", appBarberCode: "PH", importsFromAppBarber: false } })).id;
    ids.luiz = (await db.barber.create({ data: { name: "Luiz", appBarberCode: "L.F" } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 5000, durationMin: 45 } })).id;
    await db.service.create({ data: { name: "Sobrancelha", category: "EXTRA", defaultPriceCents: 1000, durationMin: 15 } });
    // Terça a sábado, 09–12 e 13–19, os dois.
    await db.workingHours.createMany({
      data: [ids.paulo, ids.luiz].flatMap((barberId) =>
        [2, 3, 4, 5, 6].flatMap((weekday) => [
          { barberId, weekday, startMin: H(9), endMin: H(12) },
          { barberId, weekday, startMin: H(13), endMin: H(19) },
        ]),
      ),
    });
    ids.a = (await db.customer.create({ data: { name: "Cliente A", whatsapp: "+5511900000001" } })).id;
    ids.b = (await db.customer.create({ data: { name: "Cliente B" } })).id;
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("getAgendaDays: cada agendamento no seu dia, com categoria e WhatsApp; bloqueio recortado por dia", async () => {
    const bk = await book(ids.a, ids.paulo, WED, "10:00");
    await db.scheduleBlock.create({ data: { barberId: ids.paulo, kind: "TIME_OFF", startsAt: at("2026-12-17", "00:00"), endsAt: at("2026-12-19", "00:00"), reason: "Férias" } });
    const days = await getAgendaDays(db, { dayKeys: [WED, "2026-12-17", "2026-12-18"], barberIds: [ids.paulo], now: NOW });
    assert.deepEqual(days.map((d) => d.inputs.bookings.length), [1, 0, 0]);
    const row = days[0].inputs.bookings[0];
    assert.equal(row.id, bk);
    assert.equal(row.serviceCategory, "MAIN");
    assert.equal(row.customerWhatsapp, "+5511900000001");
    assert.deepEqual(days.slice(1).map((d) => d.inputs.blocks.map((b) => [b.startMin, b.endMin])), [[[0, 1440]], [[0, 1440]]]);
    assert.equal(days[0].moment.kind, "future");
    await db.booking.delete({ where: { id: bk } });
    await db.scheduleBlock.deleteMany({});
  });

  test("lotação: segunda fechada, dia vazio com vaga, cheio quando não cabe o serviço mais curto, passado sem lotação", async () => {
    // Quinta 17: Paulo e Luiz lotados de 09–12 e 13–19 (sem buraco).
    const thu = "2026-12-17";
    for (const barberId of [ids.paulo, ids.luiz]) {
      await book(ids.b, barberId, thu, "09:00", 180);
      await book(ids.b, barberId, thu, "13:00", 360);
    }
    // Sexta 18: 75% ocupado no Paulo, Luiz bloqueado o dia todo → quase cheio.
    await book(ids.b, ids.paulo, "2026-12-18", "09:00", 180);
    await book(ids.b, ids.paulo, "2026-12-18", "13:00", 225);
    await db.scheduleBlock.create({ data: { barberId: ids.luiz, kind: "BLOCK", startsAt: at("2026-12-18", "09:00"), endsAt: at("2026-12-18", "19:00") } });
    const load = await getDaysLoad(db, { dayKeys: ["2026-12-13", "2026-12-21", WED, thu, "2026-12-18"], barberIds: [ids.paulo, ids.luiz], now: NOW });
    // Domingo 13 já passou (NOW é terça 15): fica de fora, sem lotação.
    assert.deepEqual(load, { "2026-12-21": "fechado", [WED]: "vaga", [thu]: "lotado", "2026-12-18": "quase" });
    // Só o Paulo na sexta também é quase cheio; só o Luiz, fechado (bloqueio do dia todo).
    assert.equal((await getDaysLoad(db, { dayKeys: ["2026-12-18"], barberIds: [ids.luiz], now: NOW }))["2026-12-18"], "fechado");
    await db.booking.deleteMany({});
    await db.scheduleBlock.deleteMany({});
  });

  test("remarcar: mesmo barbeiro, outro barbeiro (dono), com os dados do aviso e do Desfazer", async () => {
    const bk = await book(ids.a, ids.paulo, WED, "10:00");
    const moved = await moveBookingByStaff(db, { bookingId: bk, barberId: ids.paulo, dayKey: WED, startMin: H(14, 30), expectedStartsAt: at(WED, "10:00"), actor: owner(), now: NOW });
    assert.deepEqual(moved.from, { barberId: ids.paulo, dayKey: WED, startMin: H(10), startsAt: at(WED, "10:00").toISOString() });
    assert.deepEqual(moved.to, { barberId: ids.paulo, dayKey: WED, startMin: H(14, 30), startsAt: at(WED, "14:30").toISOString() });
    assert.equal(moved.customerName, "Cliente A");
    assert.equal(moved.customerWhatsapp, "+5511900000001");
    assert.equal(moved.shopName, "Barbearia PH");
    const row = await db.booking.findUniqueOrThrow({ where: { id: bk } });
    assert.equal(row.endsAt.getTime(), at(WED, "15:15").getTime());

    const other = await moveBookingByStaff(db, { bookingId: bk, barberId: ids.luiz, dayKey: "2026-12-17", startMin: H(9), expectedStartsAt: at(WED, "14:30"), actor: owner(), now: NOW });
    assert.equal(other.barberName, "Luiz");
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: bk } })).barberId, ids.luiz);

    // Desfazer: volta para onde estava.
    await moveBookingByStaff(db, { bookingId: bk, barberId: ids.paulo, dayKey: WED, startMin: H(14, 30), expectedStartsAt: at("2026-12-17", "09:00"), actor: owner(), undo: true, now: NOW });
    const back = await db.booking.findUniqueOrThrow({ where: { id: bk } });
    assert.equal(back.barberId, ids.paulo);
    assert.equal(back.startsAt.getTime(), at(WED, "14:30").getTime());
    await db.booking.delete({ where: { id: bk } });
  });

  test("remarcar: recusa com o motivo (conflito, bloqueio, fora do expediente, segunda, passado, passo)", async () => {
    const bk = await book(ids.a, ids.paulo, WED, "10:00");
    await book(ids.b, ids.paulo, WED, "15:00", 40);
    await db.scheduleBlock.create({ data: { barberId: ids.paulo, kind: "BLOCK", startsAt: at(WED, "17:00"), endsAt: at(WED, "18:00"), reason: "Dentista" } });
    const move = (dayKey: string, startMin: number) =>
      moveBookingByStaff(db, { bookingId: bk, barberId: ids.paulo, dayKey, startMin, expectedStartsAt: at(WED, "10:00"), actor: owner(), now: NOW });
    await rejectsWith(() => move(WED, H(14, 30)), /^Choca com Cliente \(15:00–15:40\)\.$/);
    await rejectsWith(() => move(WED, H(17)), /^Bloqueado · Dentista\.$/);
    await rejectsWith(() => move(WED, H(11, 30)), /^Fora do expediente\.$/);
    await rejectsWith(() => move("2026-12-21", H(10)), /^Fechado \(segunda\)\.$/);
    await rejectsWith(() => move("2026-12-15", H(10)), /já passou/);
    await rejectsWith(() => move(WED, H(14, 10)), /15 em 15/);
    // Nada mudou.
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: bk } })).startsAt.getTime(), at(WED, "10:00").getTime());
    await db.booking.deleteMany({});
    await db.scheduleBlock.deleteMany({});
  });

  test("remarcar: barbeiro só move os próprios; comanda aberta não move; tela desatualizada não move", async () => {
    const pauloBk = await book(ids.a, ids.paulo, WED, "10:00");
    const luizBk = await book(ids.b, ids.luiz, WED, "10:00");
    await rejectsWith(
      () => moveBookingByStaff(db, { bookingId: pauloBk, barberId: ids.paulo, dayKey: WED, startMin: H(14), expectedStartsAt: at(WED, "10:00"), actor: luiz(), now: NOW }),
      /Só o dono/,
    );
    await moveBookingByStaff(db, { bookingId: luizBk, barberId: ids.luiz, dayKey: WED, startMin: H(14), expectedStartsAt: at(WED, "10:00"), actor: luiz(), now: NOW });

    // Segundo envio com o horário antigo (toque duplo / outra tela): recusa, não move de novo.
    await rejectsWith(
      () => moveBookingByStaff(db, { bookingId: luizBk, barberId: ids.luiz, dayKey: WED, startMin: H(16), expectedStartsAt: at(WED, "10:00"), actor: luiz(), now: NOW }),
      /mudou enquanto você mexia/,
    );
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: luizBk } })).startsAt.getTime(), at(WED, "14:00").getTime());

    // Comanda aberta (hoje): não arrasta.
    const today = await book(ids.a, ids.paulo, "2026-12-15", "13:00");
    await openComandaFromBooking(db, { bookingId: today, now: NOW });
    await rejectsWith(
      () => moveBookingByStaff(db, { bookingId: today, barberId: ids.paulo, dayKey: WED, startMin: H(16), expectedStartsAt: at("2026-12-15", "13:00"), actor: owner(), now: NOW }),
      /Atendimento em andamento/,
    );
  });
});
