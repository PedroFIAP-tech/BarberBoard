// Ligação do usuário do Supabase ao Profile/Customer depois do login (banco). Só roda com
// TEST_DATABASE_URL local (pnpm test:db, que cria a imitação de auth.users).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { DEFAULT_CUSTOMER_NAME, afterLoginPath, linkProfile, safeVolta, verifiedPhoneE164 } from "./link-profile";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

describe("linkProfile (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  let barberId = "";

  const newUser = async () => {
    const id = randomUUID();
    await db.$executeRawUnsafe(`INSERT INTO auth.users (id) VALUES ($1::uuid)`, id);
    return id;
  };

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE "barbers", "customers", "profiles", "bookings" CASCADE`);
    await db.$executeRawUnsafe(`DELETE FROM auth.users`);
    barberId = (await db.barber.create({ data: { name: "Paulo" } })).id;
  });

  beforeEach(async () => {
    await db.profile.deleteMany();
    await db.customer.deleteMany();
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("telefone: reaproveita o cliente que agendou sem cadastro (mantém nome e origem)", async () => {
    const booked = await db.customer.create({ data: { name: "Agendou Antes", whatsapp: "+5511900000001", origin: "BOOKING" } });
    const userId = await newUser();
    const linked = await linkProfile(db, { userId, phone: "5511900000001" });
    assert.deepEqual(linked, { role: "CLIENT", barberId: null, customerId: booked.id, created: true });
    const profile = await db.profile.findUniqueOrThrow({ where: { id: userId } });
    assert.equal(profile.role, "CLIENT");
    assert.equal(profile.customerId, booked.id);
    const c = await db.customer.findUniqueOrThrow({ where: { id: booked.id } });
    assert.equal(c.name, "Agendou Antes");
    assert.equal(c.origin, "BOOKING");

    // Segundo login: nada muda.
    const again = await linkProfile(db, { userId, phone: "5511900000001" });
    assert.equal(again.customerId, booked.id);
    assert.equal(again.created, false);
    assert.equal(await db.customer.count(), 1);
  });

  test("telefone novo: cria cliente ACCOUNT com o WhatsApp em E.164", async () => {
    const userId = await newUser();
    const linked = await linkProfile(db, { userId, phone: "+5511900000002" });
    const c = await db.customer.findUniqueOrThrow({ where: { id: linked.customerId! } });
    assert.equal(c.whatsapp, "+5511900000002");
    assert.equal(c.origin, "ACCOUNT");
    assert.equal(c.name, DEFAULT_CUSTOMER_NAME);
  });

  test("Google: cria cliente com o nome do Google e WhatsApp vazio; depois o telefone completa", async () => {
    const userId = await newUser();
    const linked = await linkProfile(db, { userId, name: "  Nome   do Google ", email: "Pessoa@Exemplo.com" });
    const c = await db.customer.findUniqueOrThrow({ where: { id: linked.customerId! } });
    assert.equal(c.name, "Nome do Google");
    assert.equal(c.whatsapp, null);
    assert.equal(c.email, "pessoa@exemplo.com");
    assert.equal(c.origin, "ACCOUNT");

    await linkProfile(db, { userId, phone: "5511900000003" });
    assert.equal((await db.customer.findUniqueOrThrow({ where: { id: c.id } })).whatsapp, "+5511900000003");
  });

  test("WhatsApp já de outra conta: não rouba o cadastro, cria outro sem WhatsApp", async () => {
    const first = await newUser();
    const a = await linkProfile(db, { userId: first, phone: "5511900000004" });
    const second = await newUser();
    const b = await linkProfile(db, { userId: second, phone: "5511900000004" });
    assert.notEqual(a.customerId, b.customerId);
    assert.equal((await db.customer.findUniqueOrThrow({ where: { id: b.customerId! } })).whatsapp, null);
  });

  test("barbeiro e dono: nunca rebaixa nem liga a cliente", async () => {
    const userId = await newUser();
    await db.profile.create({ data: { id: userId, role: "OWNER", barberId } });
    const linked = await linkProfile(db, { userId, phone: "5511900000005", name: "Paulo" });
    assert.deepEqual(linked, { role: "OWNER", barberId, customerId: null, created: false });
    const p = await db.profile.findUniqueOrThrow({ where: { id: userId } });
    assert.equal(p.role, "OWNER");
    assert.equal(p.customerId, null);
    assert.equal(await db.customer.count(), 0);
    // ADMIN (sem barbeiro) também nunca é rebaixado nem vira cliente.
    const admin = await newUser();
    await db.profile.create({ data: { id: admin, role: "ADMIN" } });
    assert.deepEqual(await linkProfile(db, { userId: admin, phone: "5511900000006", name: "Dev" }), { role: "ADMIN", barberId: null, customerId: null, created: false });
    assert.equal(await db.customer.count(), 0);
  });

  test("perfil CLIENT sem cadastro ganha o cliente; logins simultâneos não duplicam", async () => {
    const userId = await newUser();
    await db.profile.create({ data: { id: userId, role: "CLIENT" } });
    const linked = await linkProfile(db, { userId, phone: "5511900000006" });
    assert.ok(linked.customerId);
    assert.equal(linked.created, false);

    const racer = await newUser();
    const results = await Promise.all([linkProfile(db, { userId: racer, phone: "5511900000007" }), linkProfile(db, { userId: racer, phone: "5511900000007" })]);
    assert.equal(results[0].customerId, results[1].customerId);
    assert.equal(await db.profile.count({ where: { id: racer } }), 1);
    assert.equal(await db.customer.count({ where: { whatsapp: "+5511900000007" } }), 1);
  });
});

describe("destino depois do login", () => {
  test("staff vai para a agenda; cliente para Meus horários ou o ?volta= seguro", () => {
    assert.equal(afterLoginPath("OWNER", null), "/b/agenda");
    assert.equal(afterLoginPath("ADMIN", null), "/b/agenda");
    assert.equal(afterLoginPath("ADMIN", "/b/taxas"), "/b/taxas");
    assert.equal(afterLoginPath("BARBER", "/b/caixa"), "/b/caixa");
    assert.equal(afterLoginPath("BARBER", "/clube"), "/b/agenda");
    assert.equal(afterLoginPath("CLIENT", null), "/meus-horarios");
    assert.equal(afterLoginPath("CLIENT", "/clube"), "/clube");
    assert.equal(afterLoginPath("CLIENT", "/b/caixa"), "/meus-horarios");
    assert.equal(afterLoginPath("CLIENT", "https://mal.com"), "/meus-horarios");
    assert.equal(afterLoginPath("CLIENT", "//mal.com"), "/meus-horarios");
    assert.equal(safeVolta("/\\mal.com"), null);
    assert.equal(safeVolta("/agendar?servico=abc&dia=2026-12-15"), "/agendar?servico=abc&dia=2026-12-15");
  });

  test("telefone do Supabase vira E.164 do Brasil; outro país fica de fora", () => {
    assert.equal(verifiedPhoneE164("5511987654321"), "+5511987654321");
    assert.equal(verifiedPhoneE164("+5511987654321"), "+5511987654321");
    assert.equal(verifiedPhoneE164("14155550123"), null);
    assert.equal(verifiedPhoneE164(""), null);
  });
});
