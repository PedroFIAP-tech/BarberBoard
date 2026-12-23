// Lista de espera no banco: entrar (exige avisos ligados e dia sem horário), ordem da fila, vez de 30 min,
// passar a vez ao recusar ou expirar, aceitar cria o agendamento, corrida de dois aceitando (só um ganha),
// regra dos 60 min, "não veio" não libera, dia que passou expira, falha no push não atrapalha, RLS e
// CHECKs da tabela. Entregador de push falso (nada sai para a internet).
// Só roda com TEST_DATABASE_URL local (pnpm test:db).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, afterEach, before, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import type { PushPayload } from "@/domain/push";
import { instantFromDayAndTime, toDbDate } from "@/lib/dates";
import { cancelBooking, createBooking } from "./booking";
import { accessFrom, newAccessToken } from "./booking-access";
import { markBookingNoShow } from "./comanda";
import { setPushSenderForTests, type DeliveryResult, type PushSender, type PushTarget } from "./push/sender";
import { savePushSubscription } from "./push/subscriptions";
import {
  WaitlistError,
  acceptOffer,
  declineOffer,
  joinWaitlist,
  leaveWaitlist,
  listClientWaitlist,
  listDayWaitlist,
  processDueOffers,
  releaseSlot,
  type WaitlistAccess,
} from "./waitlist";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

const NOW = new Date("2027-03-15T15:00:00Z"); // segunda ao meio-dia (Brasília)
const TUESDAY = "2027-03-16";
const WEDNESDAY = "2027-03-17";
const T = (day: string, hhmm: string) => instantFromDayAndTime(day, hhmm)!;
const plus = (d: Date, min: number) => new Date(d.getTime() + min * 60_000);

class FakeSender implements PushSender {
  sent: { endpoint: string; payload: PushPayload }[] = [];
  throws = false;
  async send(target: PushTarget, payload: PushPayload): Promise<DeliveryResult> {
    if (this.throws) throw new Error("rede caiu");
    this.sent.push({ endpoint: target.endpoint, payload });
    return { ok: true };
  }
  /** Quem recebeu (nome do endpoint) e o título. */
  log() {
    return this.sent.map((s) => `${s.endpoint.split("/").pop()}: ${s.payload.title}`).sort();
  }
}

describe("lista de espera (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  let sender: FakeSender;
  const ids = { luiz: "", paulo: "", corte: "", filler: "" };
  const staff = randomUUID();
  const token = newAccessToken();
  const bookingAccess = accessFrom(token, null);
  /** Clientes sem conta: cada um num aparelho (chave do aparelho = owner dos avisos). */
  const people = ["ana", "bia", "caio", "davi", "edu", "fabi"] as const;
  type Person = (typeof people)[number];
  const device = (p: Person) => p.padEnd(64, "0");
  const access = (p: Person): WaitlistAccess => ({ profileId: null, deviceKeyHash: device(p), customerId: null });
  const endpoint = (p: Person) => `https://push.exemplo.com/${p}`;
  const entryOf: Partial<Record<Person, string>> = {};
  const phones: Record<Person, string> = { ana: "11 90000-0301", bia: "11 90000-0302", caio: "11 90000-0303", davi: "11 90000-0304", edu: "11 90000-0305", fabi: "11 90000-0306" };

  const join = (p: Person, day: string, now: Date, over: { barberId?: string | null; endpoint?: string | null } = {}) =>
    joinWaitlist(
      db,
      {
        dayKey: day,
        serviceId: ids.corte,
        barberId: over.barberId ?? null,
        name: p,
        whatsapp: phones[p],
        accountCustomerId: null,
        owner: { profileId: null, deviceKeyHash: device(p) },
        pushEndpoint: over.endpoint === undefined ? endpoint(p) : over.endpoint,
      },
      now,
    );
  const status = async (p: Person) => (await db.waitlistEntry.findUniqueOrThrow({ where: { id: entryOf[p]! } })).status;
  /** Agendamento ocupando [from, to) direto no banco (o dia fica sem horário livre). */
  const fill = (barberId: string, day: string, from: string, to: string) =>
    db.booking.create({
      data: {
        customerId: ids.filler,
        barberId,
        serviceId: ids.corte,
        startsAt: T(day, from),
        endsAt: T(day, to),
        priceCents: 5000,
        durationMin: (T(day, to).getTime() - T(day, from).getTime()) / 60_000,
        origin: "BARBER",
      },
    });
  /** Agendamento do cliente pelo app (com o token do aparelho, para poder cancelar). */
  const clientBooking = async (day: string, hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return createBooking(
      db,
      {
        requestId: randomUUID(),
        serviceId: ids.corte,
        barberId: ids.luiz,
        anyBarber: false,
        dayKey: day,
        startMin: h * 60 + m,
        name: "Quem desmarca",
        whatsapp: "11 90000-0399",
        remindMe: false,
        accountCustomerId: null,
        accessToken: token,
      },
      NOW,
    );
  };

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(
      `TRUNCATE "barbers", "services", "customers", "profiles", "bookings", "schedule_blocks", "working_hours", "push_subscriptions", "waitlist_entries", "appointments" CASCADE`,
    );
    await db.$executeRawUnsafe(`UPDATE "shop_settings" SET "slot_interval_min" = 15, "booking_horizon_days" = 30 WHERE id = 1`);
    ids.luiz = (await db.barber.create({ data: { name: "Luiz" } })).id;
    ids.paulo = (await db.barber.create({ data: { name: "Paulo" } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 5000, durationMin: 45 } })).id;
    ids.filler = (await db.customer.create({ data: { name: "Ocupado", whatsapp: "+5511900000300" } })).id;
    for (const barberId of [ids.luiz, ids.paulo]) {
      for (const weekday of [2, 3]) await db.workingHours.create({ data: { barberId, weekday, startMin: 9 * 60, endMin: 19 * 60 } });
    }
    // Luiz entra no app (recebe o aviso de novo agendamento).
    await db.$executeRawUnsafe(`INSERT INTO auth.users (id) VALUES ($1::uuid)`, staff);
    await db.profile.create({ data: { id: staff, role: "BARBER", barberId: ids.luiz } });
    for (const p of people) {
      await savePushSubscription(db, { profileId: null, deviceKeyHash: device(p) }, { endpoint: endpoint(p), p256dh: "BNcR1ZQ", auth: "tBHI", device: "iPhone" });
    }
    sender = new FakeSender();
    setPushSenderForTests(sender);
  });

  afterEach(() => {
    sender.throws = false;
  });

  after(async () => {
    setPushSenderForTests(null);
    await db?.$disconnect();
  });

  test("entrar: exige avisos ligados, dia sem horário livre e um cliente por dia", async () => {
    // Terça ainda com horário livre: recusa e manda escolher um.
    await assert.rejects(join("ana", TUESDAY, NOW), (e: unknown) => e instanceof WaitlistError && e.code === "HAS_SLOTS");
    // Lota a terça: Luiz com um corte do cliente às 15:00 (para desmarcar depois), resto ocupado.
    await clientBooking(TUESDAY, "15:00");
    await fill(ids.luiz, TUESDAY, "09:00", "15:00");
    await fill(ids.luiz, TUESDAY, "15:45", "19:00");
    await fill(ids.paulo, TUESDAY, "09:00", "19:00");
    // Sem avisos neste aparelho: recusa.
    await assert.rejects(join("ana", TUESDAY, NOW, { endpoint: null }), (e: unknown) => e instanceof WaitlistError && e.code === "NEEDS_PUSH");
    await assert.rejects(join("ana", TUESDAY, NOW, { endpoint: endpoint("bia") }), (e: unknown) => e instanceof WaitlistError && e.code === "NEEDS_PUSH");

    entryOf.ana = (await join("ana", TUESDAY, NOW)).id;
    entryOf.bia = (await join("bia", TUESDAY, plus(NOW, 1))).id;
    entryOf.caio = (await join("caio", TUESDAY, plus(NOW, 2))).id;
    await assert.rejects(join("ana", TUESDAY, plus(NOW, 3)), (e: unknown) => e instanceof WaitlistError && e.code === "DUPLICATE");
    // Só com o Paulo: não cabe no horário do Luiz que vai vagar.
    entryOf.davi = (await join("davi", TUESDAY, plus(NOW, 3), { barberId: ids.paulo })).id;

    const bia = await listClientWaitlist(db, access("bia"), NOW);
    assert.deepEqual([bia[0].position, bia[0].text], [2, "Você é o 2º da fila. Avisamos no celular se liberar um horário."]);
  });

  test("horário vagou: quem cabe recebe o aviso e o 1º fica com a vez por 30 min", async () => {
    sender.sent = [];
    const booking = await db.booking.findFirstOrThrow({ where: { startsAt: T(TUESDAY, "15:00"), origin: "CLIENT_APP" } });
    await cancelBooking(db, { bookingId: booking.id, access: bookingAccess }, NOW);

    assert.deepEqual([await status("ana"), await status("bia"), await status("caio"), await status("davi")], ["OFFERED", "WAITING", "WAITING", "WAITING"]);
    const ana = await db.waitlistEntry.findUniqueOrThrow({ where: { id: entryOf.ana! } });
    assert.equal(ana.offerStartsAt?.getTime(), T(TUESDAY, "15:00").getTime());
    assert.equal(ana.offerExpiresAt?.getTime(), plus(NOW, 30).getTime());
    assert.equal(ana.offerMode, "QUEUE");
    // Davi (só Paulo) não recebe: o horário é do Luiz.
    assert.deepEqual(sender.log(), ["ana: Sua vez na lista de espera", "bia: Liberou horário", "caio: Liberou horário"]);
    assert.match(sender.sent.find((s) => s.endpoint.endsWith("/bia"))!.payload.body, /Liberou horário ter 16\/03 às 15:00\. Você é o 2º da fila: aguardando o 1º responder\./);

    const bia = (await listClientWaitlist(db, access("bia"), NOW))[0];
    assert.equal(bia.text, "Você é o 2º da fila — aguardando o 1º responder.");
    const anaView = (await listClientWaitlist(db, access("ana"), NOW))[0];
    assert.equal(anaView.text, "Sua vez! Você tem 30 min para aceitar.");
    // Outro aparelho não vê nem mexe na entrada da Ana.
    await assert.rejects(acceptOffer(db, { entryId: entryOf.ana!, access: access("bia") }, NOW), (e: unknown) => e instanceof WaitlistError && e.code === "NOT_FOUND");
    // A Agenda (Dia) vê a fila com a posição e quem está com a vez.
    const day = await listDayWaitlist(db, TUESDAY, NOW);
    assert.deepEqual(day.map((d) => [d.position, d.customerName, d.statusLabel]), [[1, "ana", "com a vez"], [2, "bia", "aguardando"], [3, "caio", "aguardando"], [4, "davi", "aguardando"]]);
  });

  test("recusou: a vez passa para o próximo, com novo prazo de 30 min", async () => {
    sender.sent = [];
    const later = plus(NOW, 10);
    await declineOffer(db, { entryId: entryOf.ana!, access: access("ana") }, later);
    assert.deepEqual([await status("ana"), await status("bia")], ["DECLINED", "OFFERED"]);
    const bia = await db.waitlistEntry.findUniqueOrThrow({ where: { id: entryOf.bia! } });
    assert.equal(bia.offerExpiresAt?.getTime(), plus(later, 30).getTime());
    assert.deepEqual(sender.log(), ["bia: Sua vez na lista de espera", "caio: Liberou horário"]);
  });

  test("passaram os 30 min: expira e a vez passa (sem cron: ao reavaliar)", async () => {
    sender.sent = [];
    const bia = await db.waitlistEntry.findUniqueOrThrow({ where: { id: entryOf.bia! } });
    // Antes do prazo, nada muda.
    assert.equal(await processDueOffers(db, plus(bia.offerExpiresAt!, -1)), 0);
    const late = plus(bia.offerExpiresAt!, 1);
    assert.equal(await processDueOffers(db, late), 1);
    assert.deepEqual([await status("bia"), await status("caio")], ["EXPIRED", "OFFERED"]);
    assert.deepEqual(sender.log(), ["caio: Sua vez na lista de espera"]);
    // Aceitar depois do prazo: recusado.
    await assert.rejects(acceptOffer(db, { entryId: entryOf.bia!, access: access("bia") }, late), (e: unknown) => e instanceof WaitlistError && e.code === "EXPIRED");
  });

  test("aceitar cria o agendamento na hora, avisa a equipe e libera o token do aparelho", async () => {
    const caio = await db.waitlistEntry.findUniqueOrThrow({ where: { id: entryOf.caio! } });
    const accepted = await acceptOffer(db, { entryId: entryOf.caio!, access: access("caio") }, plus(caio.offerExpiresAt!, -5));
    assert.equal(accepted.barberName, "Luiz");
    assert.ok(accepted.accessToken, "sem conta: token para Meus horários");
    const booking = await db.booking.findUniqueOrThrow({ where: { id: accepted.bookingId }, include: { customer: true } });
    assert.deepEqual([booking.startsAt.getTime(), booking.status, booking.origin, booking.customer.name], [T(TUESDAY, "15:00").getTime(), "SCHEDULED", "CLIENT_APP", "caio"]);
    assert.equal(await status("caio"), "ACCEPTED");
    assert.equal((await db.waitlistEntry.findUniqueOrThrow({ where: { id: entryOf.caio! } })).bookingId, booking.id);
    // O barbeiro do horário recebe o aviso de novo agendamento (sininho), como num agendamento do app.
    assert.equal(await db.notification.count({ where: { bookingId: booking.id, kind: "BOOKED", profileId: staff } }), 1);
    // Davi continua esperando (outro barbeiro); a fila do dia só tem ele.
    assert.deepEqual((await listDayWaitlist(db, TUESDAY, NOW)).map((d) => d.customerName), ["davi"]);
    await leaveWaitlist(db, { entryId: entryOf.davi!, access: access("davi") }, NOW);
    assert.equal(await status("davi"), "LEFT");
  });

  test("menos de 60 min: sem fila, dois aceitam ao mesmo tempo e só um ganha; 'não veio' não libera", async () => {
    // Quarta lotada: o cliente tem 9:00 (vai faltar) e 10:00 (vai desmarcar) com o Luiz.
    await clientBooking(WEDNESDAY, "09:00");
    const ten = await clientBooking(WEDNESDAY, "10:00");
    await fill(ids.luiz, WEDNESDAY, "09:45", "10:00");
    await fill(ids.luiz, WEDNESDAY, "10:45", "19:00");
    await fill(ids.paulo, WEDNESDAY, "09:00", "19:00");
    entryOf.edu = (await join("edu", WEDNESDAY, NOW)).id;
    entryOf.fabi = (await join("fabi", WEDNESDAY, plus(NOW, 1))).id;

    const morning = T(WEDNESDAY, "09:30"); // 30 min antes das 10:00
    const nine = await db.booking.findFirstOrThrow({ where: { startsAt: T(WEDNESDAY, "09:00"), origin: "CLIENT_APP" } });
    await markBookingNoShow(db, { bookingId: nine.id, now: morning });
    assert.deepEqual([await status("edu"), await status("fabi")], ["WAITING", "WAITING"]);

    sender.sent = [];
    await cancelBooking(db, { bookingId: ten.id, access: bookingAccess }, morning);
    assert.deepEqual([await status("edu"), await status("fabi")], ["OFFERED", "OFFERED"]);
    assert.equal((await db.waitlistEntry.findUniqueOrThrow({ where: { id: entryOf.fabi! } })).offerMode, "FIRST");
    assert.deepEqual(sender.log(), ["edu: Liberou horário", "fabi: Liberou horário"]);

    const results = await Promise.allSettled([
      acceptOffer(db, { entryId: entryOf.edu!, access: access("edu") }, plus(morning, 1)),
      acceptOffer(db, { entryId: entryOf.fabi!, access: access("fabi") }, plus(morning, 1)),
    ]);
    const won = results.filter((r) => r.status === "fulfilled");
    const lost = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    assert.equal(won.length, 1);
    assert.equal(lost.length, 1);
    assert.ok(lost[0].reason instanceof WaitlistError && lost[0].reason.code === "TAKEN", String(lost[0].reason));
    assert.equal(await db.booking.count({ where: { startsAt: T(WEDNESDAY, "10:00"), status: "SCHEDULED" } }), 1);
    // Quem perdeu volta a aguardar, no mesmo lugar.
    assert.deepEqual([await status("edu"), await status("fabi")].sort(), ["ACCEPTED", "WAITING"]);
  });

  test("falha no push não atrapalha a lista; o dia que passou expira e some das telas", async () => {
    const waiting = (await db.waitlistEntry.findFirstOrThrow({ where: { day: toDbDate(WEDNESDAY), status: "WAITING" } })).id;
    sender.throws = true;
    // Vaga outro horário de quarta (o barbeiro remarcou alguém): a oferta é gravada mesmo com o push falhando.
    const at = T(WEDNESDAY, "16:00");
    await db.booking.updateMany({ where: { barberId: ids.luiz, startsAt: T(WEDNESDAY, "10:45") }, data: { endsAt: at } });
    await releaseSlot(db, { barberId: ids.luiz, startsAt: at }, T(WEDNESDAY, "11:00"));
    assert.equal((await db.waitlistEntry.findUniqueOrThrow({ where: { id: waiting } })).status, "OFFERED");

    const thursday = new Date("2027-03-18T12:00:00Z");
    await processDueOffers(db, thursday);
    assert.equal((await db.waitlistEntry.findUniqueOrThrow({ where: { id: waiting } })).status, "EXPIRED");
    assert.deepEqual(await listDayWaitlist(db, WEDNESDAY, thursday), []);
    assert.equal((await listClientWaitlist(db, { profileId: null, deviceKeyHash: device("edu"), customerId: null }, thursday)).length, 0);
  });

  test("RLS e CHECKs: equipe lê, cliente com conta lê as suas, ninguém grava direto; 'com a vez' exige horário e prazo", async () => {
    const client = randomUUID();
    await db.$executeRawUnsafe(`INSERT INTO auth.users (id) VALUES ($1::uuid)`, client);
    const anaCustomer = (await db.waitlistEntry.findUniqueOrThrow({ where: { id: entryOf.ana! } })).customerId;
    await db.profile.create({ data: { id: client, role: "CLIENT", customerId: anaCustomer } });
    const asUser = (userId: string, sql: string) =>
      db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SET LOCAL ROLE authenticated`);
        await tx.$queryRawUnsafe(`SELECT set_config('request.jwt.claims', $1, true)`, JSON.stringify({ sub: userId, role: "authenticated" }));
        return tx.$queryRawUnsafe<{ id: string }[]>(sql);
      });
    const total = await db.waitlistEntry.count();
    assert.equal((await asUser(staff, `SELECT id FROM waitlist_entries`)).length, total);
    assert.deepEqual((await asUser(client, `SELECT id FROM waitlist_entries`)).map((r) => r.id), [entryOf.ana]);
    const updated = await asUser(client, `UPDATE waitlist_entries SET status = 'WAITING' RETURNING id`).catch(() => []);
    assert.equal(updated.length, 0);

    await assert.rejects(db.$executeRawUnsafe(`UPDATE waitlist_entries SET status = 'OFFERED' WHERE id = $1`, entryOf.ana), /offer_check|23514/);
    await assert.rejects(db.$executeRawUnsafe(`UPDATE waitlist_entries SET status = 'ACCEPTED' WHERE id = $1`, entryOf.ana), /accepted_check|23514/);
    await assert.rejects(db.$executeRawUnsafe(`UPDATE waitlist_entries SET device_key_hash = NULL, profile_id = NULL WHERE id = $1`, entryOf.ana), /owner_check|23514/);
  });
});
