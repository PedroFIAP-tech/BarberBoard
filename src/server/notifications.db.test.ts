// Notificações no banco: o que o cliente faz pelo app avisa as pessoas certas, o que a equipe faz não
// avisa ninguém, e o contador e o "marcar como lida" só mexem nas de cada um. O RLS da tabela está em
// ecosystem.db.test.ts. Só roda com TEST_DATABASE_URL local (pnpm test:db).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { moveBookingByStaff } from "./agenda";
import { cancelBooking, createBooking, rescheduleBooking, type CreateBookingInput } from "./booking";
import { accessFrom, newAccessToken } from "./booking-access";
import { FEED_SIZE, getNotificationFeed, markAllNotificationsRead, markNotificationRead } from "./notifications";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

const H = (h: number, m = 0) => h * 60 + m;
const NOW = new Date("2027-03-15T15:00:00Z"); // segunda ao meio-dia
const TUESDAY = "2027-03-16";

describe("notificações (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const ids = { luiz: "", paulo: "", ze: "", corte: "" };
  const who = { paulo: randomUUID(), luiz: randomUUID(), ze: randomUUID(), admin: randomUUID(), cliente: randomUUID() };
  const token = newAccessToken();
  const access = accessFrom(token, null);

  const input = (over: Partial<CreateBookingInput> = {}): CreateBookingInput => ({
    requestId: randomUUID(),
    serviceId: ids.corte,
    barberId: ids.luiz,
    anyBarber: false,
    dayKey: TUESDAY,
    startMin: H(10),
    name: "João",
    whatsapp: "(11) 90000-0101",
    remindMe: false,
    accountCustomerId: null,
    accessToken: token,
    ...over,
  });
  /** Nomes de quem recebeu, em ordem. */
  const received = async () => {
    const rows = await db.notification.findMany({ select: { profileId: true } });
    return rows.map((r) => Object.entries(who).find(([, id]) => id === r.profileId)![0]).sort();
  };

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE "barbers", "services", "customers", "profiles", "bookings", "schedule_blocks", "working_hours" CASCADE`);
    await db.$executeRawUnsafe(`UPDATE "shop_settings" SET "slot_interval_min" = 15, "booking_horizon_days" = 30 WHERE id = 1`);
    ids.luiz = (await db.barber.create({ data: { name: "Luiz" } })).id;
    ids.paulo = (await db.barber.create({ data: { name: "Paulo" } })).id;
    ids.ze = (await db.barber.create({ data: { name: "Zé" } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 4000, durationMin: 45 } })).id;
    for (const barberId of [ids.luiz, ids.paulo, ids.ze]) await db.workingHours.create({ data: { barberId, weekday: 2, startMin: H(9), endMin: H(19) } });
    for (const id of Object.values(who)) await db.$executeRawUnsafe(`INSERT INTO auth.users (id) VALUES ($1::uuid)`, id);
    await db.profile.createMany({
      data: [
        { id: who.paulo, role: "OWNER", barberId: ids.paulo },
        { id: who.luiz, role: "BARBER", barberId: ids.luiz },
        { id: who.ze, role: "BARBER", barberId: ids.ze },
        { id: who.admin, role: "ADMIN" },
        { id: who.cliente, role: "CLIENT" },
      ],
    });
  });

  beforeEach(async () => {
    await db.booking.deleteMany(); // leva os avisos junto
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("cliente agenda: barbeiro do horário, dono e administrador; toque duplo não repete", async () => {
    const data = input();
    const { id } = await createBooking(db, data, NOW);
    await createBooking(db, data, NOW);
    assert.deepEqual(await received(), ["admin", "luiz", "paulo"]);
    const feed = await getNotificationFeed(db, who.luiz, NOW);
    assert.equal(feed.unread, 1);
    const { title, text, when, dayKey, barberId, read } = feed.items[0];
    assert.deepEqual(
      { title, text, when, dayKey, barberId, read },
      { title: "Novo agendamento pelo cliente", text: "João reservou Corte com Luiz para ter 16/03, 10:00", when: "hoje 12:00", dayKey: TUESDAY, barberId: ids.luiz, read: false },
    );
    assert.equal((await db.notification.findFirstOrThrow()).bookingId, id);
  });

  test("cliente remarca para outro barbeiro: os dois barbeiros, o dono e o administrador; recusado não avisa", async () => {
    const { id } = await createBooking(db, input(), NOW);
    await createBooking(db, input({ barberId: ids.ze, startMin: H(15), whatsapp: "11900000202" }), NOW);
    await db.notification.deleteMany();
    const move = (startMin: number) => rescheduleBooking(db, { bookingId: id, access, barberId: ids.ze, anyBarber: false, dayKey: TUESDAY, startMin }, NOW);
    await assert.rejects(move(H(15)));
    assert.deepEqual(await received(), []);
    await move(H(11));
    assert.deepEqual(await received(), ["admin", "luiz", "paulo", "ze"]);
    const item = (await getNotificationFeed(db, who.ze, NOW)).items[0];
    assert.equal(item.text, "João remarcou Corte de ter 16/03, 10:00 com Luiz para ter 16/03, 11:00 com Zé");
    assert.equal(item.barberId, ids.ze);
  });

  test("cliente cancela: avisa uma vez só", async () => {
    const { id } = await createBooking(db, input({ barberId: ids.paulo }), NOW);
    await db.notification.deleteMany();
    await cancelBooking(db, { bookingId: id, access }, NOW);
    await assert.rejects(cancelBooking(db, { bookingId: id, access }, NOW));
    assert.deepEqual(await received(), ["admin", "paulo"]);
    assert.equal((await db.notification.findFirstOrThrow()).text, "João cancelou Corte com Paulo de ter 16/03, 10:00");
  });

  test("ação da equipe não avisa: arrastar na Agenda e usar a tela do cliente logado como equipe", async () => {
    const { id } = await createBooking(db, input({ actor: "STAFF" }), NOW);
    await rescheduleBooking(db, { bookingId: id, access, barberId: ids.luiz, anyBarber: false, dayKey: TUESDAY, startMin: H(11), actor: "STAFF" }, NOW);
    const { startsAt } = await db.booking.findUniqueOrThrow({ where: { id } });
    await moveBookingByStaff(db, { bookingId: id, barberId: ids.luiz, dayKey: TUESDAY, startMin: H(14), expectedStartsAt: startsAt, actor: { role: "OWNER", barberId: ids.paulo }, now: NOW });
    await cancelBooking(db, { bookingId: id, access, actor: "STAFF" }, NOW);
    assert.deepEqual(await received(), []);
  });

  test("contador: só as de cada um, inclusive as que não cabem na lista; marcar uma e todas", async () => {
    const { id: bookingId } = await createBooking(db, input(), NOW);
    const at = (min: number) => new Date(NOW.getTime() + min * 60_000);
    const total = FEED_SIZE + 5;
    await db.notification.createMany({
      data: Array.from({ length: total - 1 }, (_, i) => ({ profileId: who.luiz, bookingId, kind: "BOOKED" as const, text: `aviso ${i + 1}`, createdAt: at(i + 1) })),
    });
    const feed = await getNotificationFeed(db, who.luiz, at(60));
    assert.deepEqual([feed.unread, feed.items.length, feed.items[0].text], [total, FEED_SIZE, `aviso ${total - 1}`]);

    await markNotificationRead(db, who.paulo, feed.items[0].id); // de outra pessoa: não muda nada
    assert.equal((await getNotificationFeed(db, who.luiz, at(60))).unread, total);
    await markNotificationRead(db, who.luiz, feed.items[0].id);
    assert.equal((await getNotificationFeed(db, who.luiz, at(60))).unread, total - 1);

    await db.notification.create({ data: { profileId: who.luiz, bookingId, kind: "CANCELLED", text: "chegou depois", createdAt: at(50) } });
    await markAllNotificationsRead(db, who.luiz, new Date(feed.items[0].createdAt));
    const rest = await getNotificationFeed(db, who.luiz, at(60));
    assert.deepEqual([rest.unread, rest.items[0].text, rest.items[0].read], [1, "chegou depois", false]);
    assert.equal((await getNotificationFeed(db, who.paulo, at(60))).unread, 1);
  });
});
