// pnpm setup:producao e pnpm set-role contra um Postgres de verdade (local): cria só o que falta, nunca
// apaga nem altera; rodar de novo não cria nada; set-role só para quem já entrou.
// ⚠️ APAGA o banco de TEST_DATABASE_URL (só host local).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { applyProductionSetup, pendingSteps, planProductionSetup } from "./production-setup";
import { applySetRole, planSetRole, SetRoleError } from "./set-role";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

describe("setup de produção e set-role (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`
      TRUNCATE "barbers", "services", "service_components", "products", "price_rules", "payment_fees", "expense_categories",
        "customers", "plans", "profiles", "appointments", "bookings", "working_hours", "schedule_blocks", "goals" CASCADE`);
    await db.$executeRawUnsafe(`DELETE FROM auth.users`);
    await db.shopSettings.update({ where: { id: 1 }, data: { address: null, whatsapp: null, instagram: null } });
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("setup: num banco com parte já cadastrada, cria só o que falta e não mexe no que existe", async () => {
    // O que já existe (com valores diferentes do setup): fica como está.
    const luiz = await db.barber.create({ data: { name: "Luiz", appBarberCode: "L.F" } });
    await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 4500, durationMin: 40 } });
    await db.workingHours.create({ data: { barberId: luiz.id, weekday: 3, startMin: 600, endMin: 900 } });
    await db.paymentFee.create({ data: { method: "DEBIT", installments: 1, feeBps: 199 } });
    await db.shopSettings.update({ where: { id: 1 }, data: { address: "Endereço que o dono já pôs" } });

    const plan = await planProductionSetup(db);
    const corte = plan.find((s) => s.area === "Catálogo" && s.label.startsWith("Corte"))!;
    assert.equal(corte.action, "existe");
    assert.match(corte.note ?? "", /está com R\$\s?45,00: não mexo/);
    assert.equal(plan.find((s) => s.area === "Barbeiros" && s.label.startsWith("Luiz"))!.action, "existe");
    assert.equal(plan.find((s) => s.area === "Barbeiros" && s.label.startsWith("Paulo"))!.action, "criar");
    assert.equal(plan.find((s) => s.area === "Barbearia")!.action, "completar");

    const done = await applyProductionSetup(db);
    assert.equal(done.length, pendingSteps(plan).length);

    // Paulo: dono, código PH, não importa do App Barber.
    const paulo = await db.barber.findUniqueOrThrow({ where: { appBarberCode: "PH" } });
    assert.equal(paulo.name, "Paulo");
    assert.equal(paulo.importsFromAppBarber, false);
    // O que existia ficou igual.
    assert.equal((await db.service.findUniqueOrThrow({ where: { name: "Corte" } })).defaultPriceCents, 4500);
    assert.deepEqual(
      (await db.workingHours.findMany({ where: { barberId: luiz.id } })).map((h) => [h.weekday, h.startMin, h.endMin]),
      [[3, 600, 900]],
    );
    assert.equal((await db.paymentFee.findFirstOrThrow({ where: { method: "DEBIT", installments: 1 } })).feeBps, 199);
    const shop = await db.shopSettings.findUniqueOrThrow({ where: { id: 1 } });
    assert.equal(shop.address, "Endereço que o dono já pôs");
    assert.equal(shop.whatsapp, "5511943266755");
    assert.equal(shop.instagram, "barbeariaph.itap");

    // O que faltava foi criado.
    assert.equal((await db.service.findUniqueOrThrow({ where: { name: "Barba" } })).defaultPriceCents, 4000);
    const combo = await db.service.findUniqueOrThrow({ where: { name: "Corte e barba" }, include: { components: true } });
    assert.equal(combo.category, "COMBO");
    assert.equal(combo.defaultPriceCents, 9000);
    assert.equal(combo.components.length, 2);
    const plano = await db.plan.findFirstOrThrow();
    assert.deepEqual([plano.priceCents, plano.cutsPerCycle], [8900, 2]);
    assert.equal(await db.priceRule.count({ where: { amountCents: 4000, active: true } }), 1);
    assert.equal(await db.paymentFee.count({ where: { installments: 1 } }), 4);
    assert.equal((await db.expenseCategory.findUniqueOrThrow({ where: { name: "Comissão" } })).kind, "COMMISSION");
    assert.equal(await db.workingHours.count({ where: { barberId: paulo.id } }), 10); // terça a sábado, 2 faixas

    // Rodar de novo: nada a criar, nada muda.
    assert.equal(pendingSteps(await planProductionSetup(db)).length, 0);
    assert.equal((await applyProductionSetup(db)).length, 0);
    assert.equal(await db.barber.count(), 2);
    assert.equal(await db.service.count(), 8);
  });

  test("setup: regra de valor desativada de propósito não volta", async () => {
    await db.priceRule.updateMany({ where: { amountCents: 6000 }, data: { active: false } });
    assert.equal(pendingSteps(await planProductionSetup(db)).length, 0);
    assert.equal(await db.priceRule.count({ where: { amountCents: 6000 } }), 1);
  });

  test("set-role: só quem já entrou; liga ao barbeiro; avisa ao rebaixar", async () => {
    const paulo = await db.barber.findUniqueOrThrow({ where: { appBarberCode: "PH" } });
    await assert.rejects(planSetRole(db, { email: "ninguem@exemplo.com", role: "OWNER", barberName: "Paulo" }), /Ninguém entrou com/);

    const userId = randomUUID();
    await db.$executeRaw`INSERT INTO auth.users (id, email) VALUES (${userId}::uuid, 'Dono@Exemplo.com')`;
    // Entrou no Supabase, mas o app ainda não criou o perfil.
    await assert.rejects(planSetRole(db, { email: "dono@exemplo.com", role: "OWNER", barberName: "Paulo" }), /ainda não tem perfil/);
    await db.profile.create({ data: { id: userId, role: "CLIENT" } });

    await assert.rejects(planSetRole(db, { email: "dono@exemplo.com", role: "GERENTE" }), SetRoleError);
    await assert.rejects(planSetRole(db, { email: "dono@exemplo.com", role: "ADMIN", barberName: "Paulo" }), /ADMIN não leva barbeiro/);
    await assert.rejects(planSetRole(db, { email: "dono@exemplo.com", role: "OWNER" }), /precisa do barbeiro/);
    await assert.rejects(planSetRole(db, { email: "dono@exemplo.com", role: "OWNER", barberName: "Fulano" }), /não encontrado/);

    const plan = await planSetRole(db, { email: "dono@exemplo.com", role: "owner", barberName: "paulo" });
    assert.deepEqual([plan.from.role, plan.to.role, plan.to.barberName, plan.unchanged], ["CLIENT", "OWNER", "Paulo", false]);
    // Planejar não grava.
    assert.equal((await db.profile.findUniqueOrThrow({ where: { id: userId } })).role, "CLIENT");

    await applySetRole(db, { email: "dono@exemplo.com", role: "OWNER", barberName: "Paulo" });
    const profile = await db.profile.findUniqueOrThrow({ where: { id: userId } });
    assert.deepEqual([profile.role, profile.barberId], ["OWNER", paulo.id]);
    assert.equal((await planSetRole(db, { email: "dono@exemplo.com", role: "OWNER", barberName: "Paulo" })).unchanged, true);

    // O barbeiro Paulo já tem dono: outra conta não pode ficar com ele.
    const other = randomUUID();
    await db.$executeRaw`INSERT INTO auth.users (id, email) VALUES (${other}::uuid, 'outro@exemplo.com')`;
    await db.profile.create({ data: { id: other, role: "CLIENT" } });
    await assert.rejects(planSetRole(db, { email: "outro@exemplo.com", role: "BARBER", barberName: "Paulo" }), /já está ligado a outra conta/);

    // Rebaixar: permitido, com aviso, e desliga do barbeiro.
    const down = await planSetRole(db, { email: "dono@exemplo.com", role: "CLIENT" });
    assert.match(down.warnings.join(" "), /Rebaixa/);
    await applySetRole(db, { email: "dono@exemplo.com", role: "CLIENT" });
    assert.deepEqual(
      await db.profile.findUniqueOrThrow({ where: { id: userId }, select: { role: true, barberId: true } }),
      { role: "CLIENT", barberId: null },
    );
  });

  test("set-role ADMIN: sem barbeiro; tirar o OWNER Paulo para ADMIN libera o Paulo para a conta de verdade", async () => {
    const paulo = await db.barber.findUniqueOrThrow({ where: { appBarberCode: "PH" } });
    const dev = randomUUID();
    const real = randomUUID();
    await db.$executeRaw`INSERT INTO auth.users (id, email) VALUES (${dev}::uuid, 'dev@exemplo.com'), (${real}::uuid, 'paulo.real@exemplo.com')`;
    await db.profile.create({ data: { id: dev, role: "CLIENT" } });
    await db.profile.create({ data: { id: real, role: "CLIENT" } });

    // A conta do dev estava como OWNER Paulo: o Paulo de verdade não consegue ser ligado.
    await applySetRole(db, { email: "dev@exemplo.com", role: "OWNER", barberName: "Paulo" });
    await assert.rejects(planSetRole(db, { email: "paulo.real@exemplo.com", role: "OWNER", barberName: "Paulo" }), /já está ligado a outra conta/);

    // OWNER Paulo → ADMIN: desfaz o vínculo, com aviso e o comando para ligar o Paulo depois.
    const plan = await planSetRole(db, { email: "dev@exemplo.com", role: "admin" });
    assert.deepEqual([plan.from.role, plan.from.barberName, plan.to.role, plan.to.barberId], ["OWNER", "Paulo", "ADMIN", null]);
    assert.match(plan.warnings.join(" "), /Desfaz o vínculo .* barbeiro Paulo.*set-role <email> OWNER Paulo/);
    await applySetRole(db, { email: "dev@exemplo.com", role: "ADMIN" });
    assert.deepEqual(await db.profile.findUniqueOrThrow({ where: { id: dev }, select: { role: true, barberId: true } }), { role: "ADMIN", barberId: null });
    assert.equal((await planSetRole(db, { email: "dev@exemplo.com", role: "ADMIN" })).unchanged, true);

    // Agora o Paulo de verdade vira OWNER Paulo.
    await applySetRole(db, { email: "paulo.real@exemplo.com", role: "OWNER", barberName: "Paulo" });
    assert.deepEqual(await db.profile.findUniqueOrThrow({ where: { id: real }, select: { role: true, barberId: true } }), { role: "OWNER", barberId: paulo.id });

    // ADMIN → BARBER avisa que perde o acesso de dono.
    const down = await planSetRole(db, { email: "dev@exemplo.com", role: "BARBER", barberName: "Luiz" });
    assert.match(down.warnings.join(" "), /Rebaixa dev@exemplo.com de ADMIN para BARBER/);
  });
});
