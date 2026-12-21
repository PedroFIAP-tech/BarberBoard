// Avisos no celular no banco: o aviso vai só para quem deve (barbeiro do horário, dono e administrador),
// o que a equipe faz não avisa, a inscrição expirada (404/410) é apagada, outro erro fica registrado e
// falha no push nunca quebra o agendamento. O entregador é falso (nada sai para a internet).
// Só roda com TEST_DATABASE_URL local (pnpm test:db).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, beforeEach, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import type { PushPayload } from "@/domain/push";
import { cancelBooking, createBooking, rescheduleBooking, type CreateBookingInput } from "../booking";
import { accessFrom, newAccessToken } from "../booking-access";
import { sendPush } from "./send";
import { setPushSenderForTests, type DeliveryResult, type PushSender, type PushTarget } from "./sender";
import { hasPushSubscription, parseSubscription, removePushSubscription, savePushSubscription } from "./subscriptions";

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

/** Entregador falso: guarda o que foi enviado; `fail` decide a resposta por endpoint. */
class FakeSender implements PushSender {
  sent: { endpoint: string; payload: PushPayload }[] = [];
  fail: (endpoint: string) => DeliveryResult | "throw" | null = () => null;
  async send(target: PushTarget, payload: PushPayload): Promise<DeliveryResult> {
    const f = this.fail(target.endpoint);
    if (f === "throw") throw new Error("rede caiu");
    if (f) return f;
    this.sent.push({ endpoint: target.endpoint, payload });
    return { ok: true };
  }
}

const sub = (name: string) => parseSubscription({ endpoint: `https://push.exemplo.com/${name}`, keys: { p256dh: "BNcR1ZQ-abc_def", auth: "tBHI-tGh2A" } }, "iPhone");

describe("avisos no celular (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  let sender: FakeSender;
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
    name: "João Pereira",
    whatsapp: "(11) 90000-0201",
    remindMe: false,
    accountCustomerId: null,
    accessToken: token,
    ...over,
  });
  /** Quem recebeu (pelo nome do endpoint), em ordem. */
  const receivers = () => sender.sent.map((s) => s.endpoint.split("/").pop()!).sort();

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE "barbers", "services", "customers", "profiles", "bookings", "schedule_blocks", "working_hours", "push_subscriptions" CASCADE`);
    await db.$executeRawUnsafe(`UPDATE "shop_settings" SET "slot_interval_min" = 15, "booking_horizon_days" = 30 WHERE id = 1`);
    ids.luiz = (await db.barber.create({ data: { name: "Luiz" } })).id;
    ids.paulo = (await db.barber.create({ data: { name: "Paulo" } })).id;
    ids.ze = (await db.barber.create({ data: { name: "Zé" } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 5000, durationMin: 45 } })).id;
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
    await db.booking.deleteMany();
    await db.pushSubscription.deleteMany();
    for (const [name, profileId] of Object.entries(who)) await savePushSubscription(db, { profileId, deviceKeyHash: null }, sub(name));
    sender = new FakeSender();
    setPushSenderForTests(sender);
  });

  afterEach(() => setPushSenderForTests(null));

  after(async () => {
    await db?.$disconnect();
  });

  test("cliente agenda: push para o barbeiro do horário, o dono e o administrador; tocar abre o dia na Agenda", async () => {
    await createBooking(db, input(), NOW);
    assert.deepEqual(receivers(), ["admin", "luiz", "paulo"]);
    const push = sender.sent.find((s) => s.endpoint.endsWith("/luiz"))!.payload;
    assert.equal(push.title, "Novo agendamento");
    assert.equal(push.body, "João, Corte com Luiz, ter 16/03 às 10:00");
    assert.equal(push.url, `/b/agenda?dia=${TUESDAY}&barbeiro=${ids.luiz}`);
  });

  test("remarcar para outro barbeiro avisa os dois; cancelar avisa o do horário", async () => {
    const { id } = await createBooking(db, input(), NOW);
    sender.sent = [];
    await rescheduleBooking(db, { bookingId: id, access, barberId: ids.ze, anyBarber: false, dayKey: TUESDAY, startMin: H(14) }, NOW);
    assert.deepEqual(receivers(), ["admin", "luiz", "paulo", "ze"]);
    sender.sent = [];
    await cancelBooking(db, { bookingId: id, access }, NOW);
    assert.deepEqual(receivers(), ["admin", "paulo", "ze"]);
    assert.equal(sender.sent[0].payload.title, "Horário cancelado");
  });

  test("ação da própria equipe não gera push", async () => {
    await createBooking(db, input({ actor: "STAFF" }), NOW);
    assert.equal(sender.sent.length, 0);
  });

  test("inscrição expirada (404/410) é apagada; outro erro fica em last_error", async () => {
    sender.fail = (endpoint) => (endpoint.endsWith("/luiz") ? { ok: false, status: 410, error: "HTTP 410" } : endpoint.endsWith("/paulo") ? { ok: false, status: 500, error: "HTTP 500" } : null);
    await createBooking(db, input(), NOW);
    assert.equal(await db.pushSubscription.count({ where: { profileId: who.luiz } }), 0);
    const paulo = await db.pushSubscription.findFirstOrThrow({ where: { profileId: who.paulo } });
    assert.equal(paulo.lastError, "HTTP 500");
    assert.deepEqual(receivers(), ["admin"]);
  });

  test("falha no push (entregador lança, banco das inscrições indisponível) nunca quebra o agendamento", async () => {
    sender.fail = () => "throw";
    const { id } = await createBooking(db, input(), NOW);
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id } })).status, "SCHEDULED");
    // O sendPush engole até erro de banco (ex.: client desconectado).
    const broken = new PrismaClient({ adapter: new PrismaPg({ connectionString: "postgresql://ninguem:x@127.0.0.1:1/nada" }) });
    const report = await sendPush(broken, { profileIds: [who.luiz] }, { title: "t", body: "b", url: "/" });
    assert.deepEqual(report, { sent: 0, removed: 0, failed: 0 });
    await broken.$disconnect().catch(() => undefined);
  });

  test("sem VAPID configurado ninguém recebe; inscrever de novo o mesmo aparelho troca o dono; desligar apaga", async () => {
    setPushSenderForTests(null);
    const saved = { ...process.env };
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
    try {
      assert.deepEqual(await sendPush(db, { profileIds: [who.luiz] }, { title: "t", body: "b", url: "/" }), { sent: 0, removed: 0, failed: 0 });
    } finally {
      Object.assign(process.env, saved);
    }
    const device = "a".repeat(64);
    await savePushSubscription(db, { profileId: null, deviceKeyHash: device }, sub("luiz"));
    const row = await db.pushSubscription.findUniqueOrThrow({ where: { endpoint: "https://push.exemplo.com/luiz" } });
    assert.deepEqual([row.profileId, row.deviceKeyHash], [null, device]);
    assert.equal(await hasPushSubscription(db, { profileId: null, deviceKeyHash: device }, row.endpoint), true);
    assert.equal(await hasPushSubscription(db, { profileId: who.luiz, deviceKeyHash: null }, row.endpoint), false);
    await removePushSubscription(db, row.endpoint);
    assert.equal(await db.pushSubscription.count({ where: { endpoint: row.endpoint } }), 0);
    assert.throws(() => parseSubscription({ endpoint: "http://inseguro.com/x", keys: { p256dh: "a", auth: "b" } }, null), /inválida/);
  });

  test("RLS: cada um só lê as próprias inscrições; ninguém grava direto", async () => {
    const asUser = (userId: string, sql: string) =>
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated`);
        await tx.$queryRawUnsafe(`SELECT set_config('request.jwt.claims', $1, true)`, JSON.stringify({ sub: userId, role: "authenticated" }));
        return tx.$queryRawUnsafe<{ profile_id: string }[]>(sql);
      });
    const mine = await asUser(who.luiz, `SELECT profile_id::text FROM push_subscriptions`);
    assert.deepEqual(mine.map((r) => r.profile_id), [who.luiz]);
    // Nem o dono lê as inscrições dos outros (as chaves são segredo do aparelho).
    assert.equal((await asUser(who.paulo, `SELECT profile_id::text FROM push_subscriptions`)).length, 1);
    // Sem policy de escrita: apagar direto não apaga nada (ou é recusado).
    const deleted = await asUser(who.luiz, `DELETE FROM push_subscriptions RETURNING profile_id::text`).catch(() => []);
    assert.equal(deleted.length, 0);
    assert.equal(await db.pushSubscription.count(), Object.keys(who).length);
  });

  test("banco recusa inscrição sem dono ou com endpoint que não é https", async () => {
    await assert.rejects(db.$executeRawUnsafe(`INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, updated_at) VALUES ('x1', 'https://a.b/c', 'k', 'a', now())`), /owner_check|23514/);
    await assert.rejects(
      db.$executeRawUnsafe(`INSERT INTO push_subscriptions (id, profile_id, endpoint, p256dh, auth, updated_at) VALUES ('x2', '${who.luiz}', 'http://a.b/c', 'k', 'a', now())`),
      /endpoint_check|23514/,
    );
  });
});
