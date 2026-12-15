// Agendamento do cliente no banco: criar com e sem conta, reaproveitar o cliente pelo WhatsApp,
// toque duplo, sobreposição recusada, cancelar só com acesso, remarcar ignorando o próprio horário
// e listar por aparelho e por conta. Só roda com TEST_DATABASE_URL local (pnpm test:db).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { BOOKING_TAKEN_MESSAGE, BookingError, cancelBooking, createBooking, getBookingDayMarks, getBookingPicker, listClientBookings, rescheduleBooking, type CreateBookingInput } from "./booking";
import { accessFrom, hashAccessToken, newAccessToken } from "./booking-access";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

const H = (h: number, m = 0) => h * 60 + m;
// Segunda 2027-03-15 ao meio-dia (Brasília = UTC-3); terça 16 é dia de atendimento.
const NOW = new Date("2027-03-15T15:00:00Z");
const TUESDAY = "2027-03-16";

async function takenError(p: Promise<unknown>) {
  await assert.rejects(p, (e: unknown) => e instanceof BookingError && e.code === "TAKEN" && e.message === BOOKING_TAKEN_MESSAGE);
}

describe("agendamento do cliente (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const ids = { luiz: "", paulo: "", corte: "", combo: "", inactive: "" };

  const input = (over: Partial<CreateBookingInput> = {}): CreateBookingInput => ({
    requestId: randomUUID(),
    serviceId: ids.corte,
    barberId: ids.luiz,
    anyBarber: false,
    dayKey: TUESDAY,
    startMin: H(10),
    name: "Cliente Teste",
    whatsapp: "(11) 90000-0101",
    remindMe: true,
    accountCustomerId: null,
    accessToken: newAccessToken(),
    ...over,
  });

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE "barbers", "services", "customers", "profiles", "bookings", "schedule_blocks", "working_hours" CASCADE`);
    await db.$executeRawUnsafe(`UPDATE "shop_settings" SET "slot_interval_min" = 15, "booking_horizon_days" = 30 WHERE id = 1`);
    ids.luiz = (await db.barber.create({ data: { name: "Luiz" } })).id;
    ids.paulo = (await db.barber.create({ data: { name: "Paulo", importsFromAppBarber: false } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 4000, durationMin: 45 } })).id;
    ids.combo = (await db.service.create({ data: { name: "Corte e barba", category: "COMBO", defaultPriceCents: 8000, durationMin: 75 } })).id;
    ids.inactive = (await db.service.create({ data: { name: "Antigo", category: "MAIN", defaultPriceCents: 1000, durationMin: 15, active: false } })).id;
    for (const barberId of [ids.luiz, ids.paulo]) {
      await db.workingHours.createMany({
        data: [2, 3, 4, 5, 6].flatMap((weekday) => [
          { barberId, weekday, startMin: H(9), endMin: H(12) },
          { barberId, weekday, startMin: H(13), endMin: H(19) },
        ]),
      });
    }
  });

  beforeEach(async () => {
    await db.booking.deleteMany();
    await db.profile.deleteMany();
    await db.customer.deleteMany();
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("cria sem conta: preço e duração congelados, token só como hash, cliente novo pelo WhatsApp", async () => {
    const data = input();
    const created = await createBooking(db, data, NOW);
    assert.equal(created.duplicate, false);
    assert.equal(created.barberName, "Luiz");
    const b = await db.booking.findUniqueOrThrow({ where: { id: created.id }, include: { customer: true } });
    assert.equal(b.priceCents, 4000);
    assert.equal(b.durationMin, 45);
    assert.equal(b.endsAt.getTime() - b.startsAt.getTime(), 45 * 60_000);
    assert.equal(b.startsAt.toISOString(), "2027-03-16T13:00:00.000Z"); // 10:00 em Brasília
    assert.equal(b.origin, "CLIENT_APP");
    assert.equal(b.status, "SCHEDULED");
    assert.equal(b.remindMe, true);
    assert.equal(b.accessTokenHash, hashAccessToken(data.accessToken!));
    assert.notEqual(b.accessTokenHash, data.accessToken);
    assert.equal(b.customer.whatsapp, "+5511900000101");
    assert.equal(b.customer.origin, "BOOKING");

    // Mudar o catálogo não mexe no agendamento.
    await db.service.update({ where: { id: ids.corte }, data: { defaultPriceCents: 5000 } });
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: created.id } })).priceCents, 4000);
    await db.service.update({ where: { id: ids.corte }, data: { defaultPriceCents: 4000 } });
  });

  test("reaproveita o cliente do mesmo WhatsApp sem trocar o nome", async () => {
    const a = await createBooking(db, input({ whatsapp: "11900000202", name: "Primeiro Nome" }), NOW);
    const b = await createBooking(db, input({ whatsapp: "+55 (11) 90000-0202", name: "Outro Nome", startMin: H(14) }), NOW);
    const [ba, bb] = await Promise.all([db.booking.findUniqueOrThrow({ where: { id: a.id } }), db.booking.findUniqueOrThrow({ where: { id: b.id } })]);
    assert.equal(ba.customerId, bb.customerId);
    assert.equal(await db.customer.count(), 1);
    assert.equal((await db.customer.findUniqueOrThrow({ where: { id: ba.customerId } })).name, "Primeiro Nome");
  });

  test("com conta: usa o cliente da conta, sem token, e completa o WhatsApp que faltava", async () => {
    const customer = await db.customer.create({ data: { name: "Da Conta", origin: "ACCOUNT" } });
    const created = await createBooking(db, input({ accountCustomerId: customer.id, accessToken: null, name: "", whatsapp: "(11) 90000-0303" }), NOW);
    const b = await db.booking.findUniqueOrThrow({ where: { id: created.id } });
    assert.equal(b.customerId, customer.id);
    assert.equal(b.accessTokenHash, null);
    assert.equal((await db.customer.findUniqueOrThrow({ where: { id: customer.id } })).whatsapp, "+5511900000303");
  });

  test("toque duplo: o mesmo requestId devolve o mesmo agendamento (também em paralelo)", async () => {
    const data = input();
    const first = await createBooking(db, data, NOW);
    const again = await createBooking(db, data, NOW);
    assert.equal(again.id, first.id);
    assert.equal(again.duplicate, true);

    const parallel = input({ startMin: H(15) });
    const results = await Promise.all([createBooking(db, parallel, NOW), createBooking(db, parallel, NOW)]);
    assert.equal(results[0].id, results[1].id);
    assert.equal(await db.booking.count(), 2);

    // Outro aparelho com o mesmo requestId (não é o mesmo envio): recusado.
    await assert.rejects(createBooking(db, { ...data, accessToken: newAccessToken() }, NOW), (e: unknown) => e instanceof BookingError && e.code === "INVALID");
  });

  test("horário ocupado: recusado com a mensagem pronta; em paralelo, só um grava", async () => {
    await createBooking(db, input(), NOW);
    await takenError(createBooking(db, input({ startMin: H(10, 15), whatsapp: "11900000404" }), NOW));

    const a = input({ startMin: H(16), whatsapp: "11900000505" });
    const b = input({ startMin: H(16, 15), whatsapp: "11900000606" });
    const settled = await Promise.allSettled([createBooking(db, a, NOW), createBooking(db, b, NOW)]);
    const ok = settled.filter((r) => r.status === "fulfilled");
    const failed = settled.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    assert.equal(ok.length, 1);
    assert.equal(failed.length, 1);
    assert.ok(failed[0].reason instanceof BookingError && failed[0].reason.code === "TAKEN" && failed[0].reason.message === BOOKING_TAKEN_MESSAGE);
    // O cliente do agendamento recusado não fica criado (mesma transação).
    assert.equal(await db.customer.count(), 2);

    // "Tanto faz": o Luiz está ocupado às 10:00, vai o Paulo.
    const any = await createBooking(db, input({ anyBarber: true, whatsapp: "11900000707" }), NOW);
    assert.equal(any.barberName, "Paulo");
  });

  test("recusa serviço inativo, segunda-feira, fora do horizonte, horário passado e WhatsApp inválido", async () => {
    await assert.rejects(createBooking(db, input({ serviceId: ids.inactive }), NOW), /não está mais disponível/);
    await takenError(createBooking(db, input({ dayKey: "2027-03-22" }), NOW)); // segunda
    await assert.rejects(createBooking(db, input({ dayKey: "2027-05-18" }), NOW), /agenda aberta/);
    await takenError(createBooking(db, input({ dayKey: "2027-03-16", startMin: H(9) }), new Date("2027-03-16T13:00:00Z"))); // 09:00 já passou às 10:00
    await assert.rejects(createBooking(db, input({ whatsapp: "123" }), NOW), /WhatsApp válido/);
    await assert.rejects(createBooking(db, input({ name: " " }), NOW), /Informe seu nome/);
    assert.equal(await db.booking.count(), 0);
  });

  test("cancelar: só com o token certo ou a conta dona, e só antes do início", async () => {
    const data = input();
    const { id } = await createBooking(db, data, NOW);
    await assert.rejects(cancelBooking(db, { bookingId: id, access: accessFrom(newAccessToken(), null) }, NOW), (e: unknown) => e instanceof BookingError && e.code === "NOT_FOUND");
    const other = await db.customer.create({ data: { name: "Outro", whatsapp: "+5511900000999" } });
    await assert.rejects(cancelBooking(db, { bookingId: id, access: accessFrom(null, other.id) }, NOW), (e: unknown) => e instanceof BookingError && e.code === "NOT_FOUND");
    // Depois do início, nem o dono do token cancela.
    await assert.rejects(cancelBooking(db, { bookingId: id, access: accessFrom(data.accessToken, null) }, new Date("2027-03-16T13:05:00Z")), (e: unknown) => e instanceof BookingError && e.code === "LOCKED");

    await cancelBooking(db, { bookingId: id, access: accessFrom(data.accessToken, null) }, NOW);
    const b = await db.booking.findUniqueOrThrow({ where: { id } });
    assert.equal(b.status, "CANCELLED");
    assert.equal(b.cancelledAt?.getTime(), NOW.getTime());
    await assert.rejects(cancelBooking(db, { bookingId: id, access: accessFrom(data.accessToken, null) }, NOW), (e: unknown) => e instanceof BookingError && e.code === "LOCKED");

    // Cancelado libera o horário.
    await createBooking(db, input({ whatsapp: "11900000808" }), NOW);

    // Conta dona cancela.
    const owner = await db.customer.findUniqueOrThrow({ where: { whatsapp: "+5511900000808" } });
    const own = await db.booking.findFirstOrThrow({ where: { customerId: owner.id } });
    await cancelBooking(db, { bookingId: own.id, access: accessFrom(null, owner.id) }, NOW);
  });

  test("remarcar: ignora o próprio horário, recusa horário de outro e exige acesso", async () => {
    const data = input();
    const { id } = await createBooking(db, data, NOW);
    const access = accessFrom(data.accessToken, null);
    // 10:15 cruza o próprio 10:00–10:45: vale, porque o próprio agendamento é ignorado.
    const moved = await rescheduleBooking(db, { bookingId: id, access, barberId: ids.luiz, anyBarber: false, dayKey: TUESDAY, startMin: H(10, 15) }, NOW);
    assert.equal(moved.barberName, "Luiz");
    let b = await db.booking.findUniqueOrThrow({ where: { id } });
    assert.equal(b.startsAt.toISOString(), "2027-03-16T13:15:00.000Z");
    assert.equal(b.endsAt.toISOString(), "2027-03-16T14:00:00.000Z");
    assert.equal(b.priceCents, 4000);

    const blocker = await createBooking(db, input({ startMin: H(14), whatsapp: "11900000909" }), NOW);
    assert.ok(blocker.id);
    await takenError(rescheduleBooking(db, { bookingId: id, access, barberId: ids.luiz, anyBarber: false, dayKey: TUESDAY, startMin: H(14) }, NOW));
    // Com "Tanto faz", vai para o Paulo.
    const any = await rescheduleBooking(db, { bookingId: id, access, barberId: ids.luiz, anyBarber: true, dayKey: TUESDAY, startMin: H(14) }, NOW);
    assert.equal(any.barberName, "Paulo");
    b = await db.booking.findUniqueOrThrow({ where: { id } });
    assert.equal(b.barberId, ids.paulo);

    await assert.rejects(
      rescheduleBooking(db, { bookingId: id, access: accessFrom(newAccessToken(), null), barberId: ids.luiz, anyBarber: false, dayKey: TUESDAY, startMin: H(16) }, NOW),
      (e: unknown) => e instanceof BookingError && e.code === "NOT_FOUND",
    );
  });

  test("listar: sem conta só os do aparelho; com conta todos do cliente", async () => {
    const t1 = newAccessToken();
    const t2 = newAccessToken();
    const a = await createBooking(db, input({ accessToken: t1, whatsapp: "11900001010" }), NOW);
    const b = await createBooking(db, input({ accessToken: t2, whatsapp: "11900001010", startMin: H(15) }), NOW);
    const c = await createBooking(db, input({ whatsapp: "11900001111", startMin: H(16) }), NOW);

    const device1 = await listClientBookings(db, accessFrom(t1, null), NOW);
    assert.deepEqual(device1.upcoming.map((x) => x.id), [a.id]);
    const both = await listClientBookings(db, accessFrom(`${t1}.${t2}`, null), NOW);
    assert.deepEqual(both.upcoming.map((x) => x.id), [a.id, b.id]);
    assert.equal(both.upcoming[0].canChange, true);
    assert.equal(both.upcoming[0].statusLabel, "Agendado");
    assert.deepEqual((await listClientBookings(db, accessFrom(null, null), NOW)).upcoming, []);

    const customer = await db.customer.findUniqueOrThrow({ where: { whatsapp: "+5511900001010" } });
    const account = await listClientBookings(db, accessFrom(null, customer.id), NOW);
    assert.deepEqual(account.upcoming.map((x) => x.id), [a.id, b.id]);
    assert.ok(!account.upcoming.some((x) => x.id === c.id));

    // Depois do horário: vai para "Anteriores" e não dá mais para mexer.
    const later = await listClientBookings(db, accessFrom(null, customer.id), new Date("2027-03-17T12:00:00Z"));
    assert.equal(later.upcoming.length, 0);
    assert.deepEqual(later.previous.map((x) => x.id), [b.id, a.id]);
    assert.equal(later.previous[0].canChange, false);
  });

  test("tela Agendar: segunda fechada, horários livres sem os ocupados, Tanto faz e horário tomado", async () => {
    await createBooking(db, input(), NOW); // Luiz 10:00–10:45
    const access = accessFrom(null, null);
    const service = await getBookingPicker(db, { access, now: NOW });
    assert.equal(service.kind, "service");
    if (service.kind === "service") assert.deepEqual(service.services.map((s) => s.name), ["Corte", "Corte e barba"]);

    const luiz = await getBookingPicker(db, { serviceId: ids.corte, barberParam: ids.luiz, dayParam: TUESDAY, hourParam: "10:15", access, now: NOW });
    assert.equal(luiz.kind, "slots");
    if (luiz.kind !== "slots") return;
    assert.equal(luiz.days[0].dayKey, "2027-03-15");
    assert.equal(luiz.days[0].open, false); // segunda
    assert.equal(luiz.days[1].open, true);
    assert.equal(luiz.days.length, 30);
    const times = luiz.slots.map((s) => s.time);
    assert.ok(times.includes("09:15") && times.includes("10:45") && !times.includes("09:30") && !times.includes("10:00"));
    assert.ok(!times.includes("11:30") && times.includes("11:15")); // 45 min não atravessa o almoço
    assert.equal(luiz.selected, null);
    assert.equal(luiz.hourUnavailable, true);

    const any = await getBookingPicker(db, { serviceId: ids.corte, dayParam: TUESDAY, hourParam: "10:00", access, now: NOW });
    assert.equal(any.kind === "slots" && any.barberChoice, "any");
    assert.equal(any.kind === "slots" && any.selected?.barberName, "Paulo");

    // Sem ?dia=: o primeiro dia aberto com horário (terça).
    const first = await getBookingPicker(db, { serviceId: ids.combo, access, now: NOW });
    assert.equal(first.kind === "slots" && first.dayKey, TUESDAY);
  });

  test("calendário do Agendar: fechado, sem horário e livre batem com os horários de cada dia", async () => {
    // Quarta: o Luiz está bloqueado o dia todo menos 30 min (não cabe o corte de 45); o Paulo atende.
    const block = await db.scheduleBlock.create({
      data: { barberId: ids.luiz, kind: "BLOCK", startsAt: new Date("2027-03-17T12:30:00Z"), endsAt: new Date("2027-03-17T22:00:00Z") },
    });
    // Quinta: um agendamento cobre a manhã e outro a tarde do Luiz (o dia fica aberto, sem horário).
    const customer = await db.customer.create({ data: { name: "Dia cheio", origin: "BOOKING" } });
    for (const [from, to] of [["12:00", "15:00"], ["16:00", "22:00"]]) {
      await db.booking.create({
        data: { customerId: customer.id, barberId: ids.luiz, serviceId: ids.corte, startsAt: new Date(`2027-03-18T${from}:00Z`), endsAt: new Date(`2027-03-18T${to}:00Z`), durationMin: 180, priceCents: 4000, origin: "BARBER" },
      });
    }
    const access = accessFrom(null, null);
    const marksOf = async (barberParam?: string) => {
      const view = await getBookingPicker(db, { serviceId: ids.corte, barberParam, access, now: NOW });
      assert.ok(view.kind === "slots");
      const marks = await getBookingDayMarks(db, view, NOW);
      // A marca nunca discorda da lista de horários que o dia abre.
      for (const dayParam of ["2027-03-15", TUESDAY, "2027-03-17", "2027-03-18", "2027-03-19"]) {
        const day = await getBookingPicker(db, { serviceId: ids.corte, barberParam, dayParam, access, now: NOW });
        assert.equal(day.kind === "slots" && day.slots.length > 0, marks[dayParam] === "livre", dayParam);
      }
      return marks;
    };
    const luiz = await marksOf(ids.luiz);
    assert.deepEqual([luiz["2027-03-15"], luiz[TUESDAY], luiz["2027-03-17"], luiz["2027-03-18"]], ["fechado", "livre", "fechado", "sem-horario"]);
    assert.equal(Object.keys(luiz).length, 30);
    const any = await marksOf();
    assert.deepEqual([any["2027-03-17"], any["2027-03-18"]], ["livre", "livre"]);
    await db.scheduleBlock.delete({ where: { id: block.id } });
  });
});
