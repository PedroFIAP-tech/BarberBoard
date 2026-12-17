// Fase ecossistema, no banco: RLS por papel, agenda sem sobreposição, regras gravadas em CHECK e
// trigger, e os pagamentos da comanda gravados pelos fluxos atuais.
// Só roda com TEST_DATABASE_URL local (use `pnpm test:db`, que cria um Postgres temporário com uma
// imitação mínima dos schemas auth e storage do Supabase).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "@/generated/prisma/client";
import { createManualVisit, updateManualVisit } from "./manual-visits";
import { feeFor } from "./payments";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

type Tx = Prisma.TransactionClient;

/** Erro do Postgres por trás do erro do Prisma (código SQLSTATE e mensagem). */
function pgError(e: unknown): { code: string; message: string } {
  const text = e instanceof Error ? e.message : String(e);
  const code =
    (e as { meta?: { code?: string } })?.meta?.code ??
    (e as { meta?: { driverAdapterError?: { cause?: { originalCode?: string } } } })?.meta?.driverAdapterError?.cause?.originalCode ??
    /code: "?([0-9A-Z]{5})/.exec(text)?.[1] ??
    "";
  return { code, message: text };
}

async function rejects(fn: () => Promise<unknown>, pattern: RegExp) {
  try {
    await fn();
  } catch (e) {
    const { code, message } = pgError(e);
    assert.match(`${code} ${message}`, pattern);
    return;
  }
  assert.fail(`esperava erro ${pattern}`);
}

describe("ecossistema (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const ids = {
    luiz: "",
    paulo: "",
    corte: "",
    customerA: "",
    customerB: "",
    commission: "",
    plan: "",
    owner: randomUUID(),
    barber: randomUUID(),
    clientA: randomUUID(),
  };

  /** Roda `fn` como o papel do Supabase (anon/authenticated) com o usuário `sub` no JWT. */
  async function asUser<T>(role: "anon" | "authenticated", sub: string | null, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE ${role}`);
      await tx.$queryRawUnsafe(`SELECT set_config('request.jwt.claims', $1, true)`, sub ? JSON.stringify({ sub, role }) : "");
      return fn(tx);
    });
  }
  const count = async (tx: Tx, table: string) =>
    Number((await tx.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${table}"`))[0].n);

  const booking = (over: Partial<Prisma.BookingUncheckedCreateInput> = {}) =>
    db.booking.create({
      data: {
        customerId: ids.customerA,
        barberId: ids.luiz,
        serviceId: ids.corte,
        startsAt: new Date("2026-12-15T13:00:00Z"),
        endsAt: new Date("2026-12-15T13:45:00Z"),
        priceCents: 4000,
        durationMin: 45,
        origin: "CLIENT_APP",
        ...over,
      },
    });

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`
      TRUNCATE "barbers", "services", "products", "payment_fees", "expense_categories", "customers", "plans",
        "profiles", "appointments", "bookings", "subscriptions" CASCADE`);
    await db.$executeRawUnsafe(`DELETE FROM auth.users`);
    // No Supabase, anon e authenticated já têm estes privilégios; quem barra é o RLS.
    await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA public TO anon, authenticated`);
    await db.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated`);
    await db.$executeRawUnsafe(`GRANT USAGE ON SCHEMA storage TO anon, authenticated`);
    await db.$executeRawUnsafe(`GRANT SELECT, INSERT, UPDATE, DELETE ON storage.objects TO anon, authenticated`);

    ids.luiz = (await db.barber.create({ data: { name: "Luiz" } })).id;
    ids.paulo = (await db.barber.create({ data: { name: "Paulo", importsFromAppBarber: false } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 4000, durationMin: 45 } })).id;
    ids.customerA = (await db.customer.create({ data: { name: "Cliente A", whatsapp: "+5511900000001" } })).id;
    ids.customerB = (await db.customer.create({ data: { name: "Cliente B", whatsapp: "+5511900000002" } })).id;
    ids.commission = (await db.expenseCategory.create({ data: { name: "Comissão", kind: "COMMISSION" } })).id;
    ids.plan = (await db.plan.create({ data: { name: "2 cortes por mês", priceCents: 8900, cutsPerCycle: 2 } })).id;
    await db.paymentFee.createMany({
      data: [
        { method: "PIX", feeBps: 0 },
        { method: "CREDIT", feeBps: 498 },
        { method: "CREDIT", installments: 3, feeBps: 620 },
      ],
    });

    for (const id of [ids.owner, ids.barber, ids.clientA]) await db.$executeRawUnsafe(`INSERT INTO auth.users (id) VALUES ($1::uuid)`, id);
    await db.profile.createMany({
      data: [
        { id: ids.owner, role: "OWNER", barberId: ids.paulo },
        { id: ids.barber, role: "BARBER", barberId: ids.luiz },
        { id: ids.clientA, role: "CLIENT", customerId: ids.customerA },
      ],
    });
    await booking();
    await booking({
      customerId: ids.customerB,
      barberId: ids.paulo,
      startsAt: new Date("2026-12-15T17:00:00Z"),
      endsAt: new Date("2026-12-15T17:45:00Z"),
    });
  });

  after(async () => {
    await db?.$disconnect();
  });

  describe("RLS por papel", () => {
    test("anon não lê nada", async () => {
      await asUser("anon", null, async (tx) => {
        assert.equal(await count(tx, "customers"), 0);
        assert.equal(await count(tx, "bookings"), 0);
        assert.equal(await count(tx, "services"), 0);
      });
    });

    test("usuário sem perfil não lê nada", async () => {
      await asUser("authenticated", randomUUID(), async (tx) => {
        assert.equal(await count(tx, "customers"), 0);
        assert.equal(await count(tx, "profiles"), 0);
      });
    });

    test("cliente vê só o próprio cadastro e os próprios agendamentos, e não grava", async () => {
      await asUser("authenticated", ids.clientA, async (tx) => {
        assert.equal(await count(tx, "customers"), 1);
        assert.equal(await count(tx, "bookings"), 1);
        assert.equal(await count(tx, "profiles"), 1);
        assert.equal(await count(tx, "services"), 0);
        assert.equal(await count(tx, "appointments"), 0);
        const updated = await tx.$executeRawUnsafe(`UPDATE "customers" SET "name" = 'x'`);
        assert.equal(updated, 0);
      });
      await rejects(
        () => asUser("authenticated", ids.clientA, (tx) => tx.$executeRawUnsafe(
          `INSERT INTO "schedule_blocks" ("id", "kind", "starts_at", "ends_at", "updated_at") VALUES ('x', 'BLOCK', now(), now() + interval '1 hour', now())`,
        )),
        /42501|row-level security/,
      );
    });

    test("barbeiro lê a barbearia toda e grava no dia a dia, mas não na configuração", async () => {
      await asUser("authenticated", ids.barber, async (tx) => {
        assert.equal(await count(tx, "customers"), 2);
        assert.equal(await count(tx, "bookings"), 2);
        assert.equal(await count(tx, "services"), 1);
        await tx.$executeRawUnsafe(
          `INSERT INTO "schedule_blocks" ("id", "barber_id", "kind", "starts_at", "ends_at", "updated_at") VALUES ('b1', $1, 'BLOCK', now(), now() + interval '1 hour', now())`,
          ids.luiz,
        );
        assert.equal(await tx.$executeRawUnsafe(`UPDATE "shop_settings" SET "slot_interval_min" = 30`), 0);
        assert.equal(await tx.$executeRawUnsafe(`UPDATE "services" SET "default_price_cents" = 1`), 0);
      });
      await rejects(
        () => asUser("authenticated", ids.barber, (tx) => tx.$executeRawUnsafe(
          `INSERT INTO "goals" ("id", "barber_id", "month", "service_cents", "extra_cents", "product_cents", "updated_at") VALUES ('g1', $1, '2026-12-01', 1, 1, 1, now())`,
          ids.luiz,
        )),
        /42501|row-level security/,
      );
      await db.scheduleBlock.deleteMany();
    });

    test("dono configura tudo", async () => {
      await asUser("authenticated", ids.owner, async (tx) => {
        assert.equal(await tx.$executeRawUnsafe(`UPDATE "shop_settings" SET "slot_interval_min" = 15`), 1);
        assert.equal(await tx.$executeRawUnsafe(`UPDATE "services" SET "duration_min" = 45`), 1);
        assert.equal(await count(tx, "payment_fees"), 3);
      });
    });

    test("notificações: cada um da equipe só lê as suas, ninguém grava pela API e o cliente não vê", async () => {
      const { id: bookingId } = await db.booking.findFirstOrThrow({ where: { customerId: ids.customerA } });
      await db.notification.createMany({
        data: [ids.owner, ids.barber, ids.barber, ids.clientA].map((profileId, i) => ({ id: `n${i}`, profileId, bookingId, kind: "BOOKED" as const, text: "aviso" })),
      });
      const mine = (sub: string) => asUser("authenticated", sub, async (tx) =>
        (await tx.$queryRawUnsafe<{ id: string }[]>(`SELECT "id" FROM "notifications" ORDER BY "id"`)).map((r) => r.id));
      assert.deepEqual(await mine(ids.owner), ["n0"]); // nem o dono lê as dos outros
      assert.deepEqual(await mine(ids.barber), ["n1", "n2"]);
      assert.deepEqual(await mine(ids.clientA), []); // linha no nome dele, mas não é da equipe
      assert.equal(await asUser("anon", null, (tx) => count(tx, "notifications")), 0);
      assert.equal(await asUser("authenticated", ids.barber, (tx) => tx.$executeRawUnsafe(`UPDATE "notifications" SET "read_at" = now()`)), 0);
      assert.equal(await asUser("authenticated", ids.owner, (tx) => tx.$executeRawUnsafe(`DELETE FROM "notifications"`)), 0);
      await rejects(
        () => asUser("authenticated", ids.owner, (tx) => tx.$executeRawUnsafe(
          `INSERT INTO "notifications" ("id", "profile_id", "kind", "booking_id", "text") VALUES ('x', $1::uuid, 'BOOKED', $2, 'x')`, ids.owner, bookingId,
        )),
        /42501|row-level security/,
      );
      await db.notification.deleteMany();
    });

    test("bucket privado de comprovantes com as policies (onde existe o schema storage)", async () => {
      const bucket = await db.$queryRawUnsafe<{ public: boolean }[]>(`SELECT "public" FROM storage.buckets WHERE "id" = 'receipts'`);
      assert.deepEqual(bucket, [{ public: false }]);
      const policies = await db.$queryRawUnsafe<{ policyname: string }[]>(
        `SELECT policyname FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' ORDER BY policyname`,
      );
      assert.deepEqual(policies.map((p) => p.policyname), ["receipts_owner_write", "receipts_staff_read"]);
      await db.$executeRawUnsafe(`INSERT INTO storage.objects ("bucket_id", "name") VALUES ('receipts', 'a.jpg')`);
      await asUser("authenticated", ids.barber, async (tx) => assert.equal(await count(tx, "storage\".\"objects"), 1));
      await asUser("authenticated", ids.clientA, async (tx) => assert.equal(await count(tx, "storage\".\"objects"), 0));
      await db.$executeRawUnsafe(`DELETE FROM storage.objects`);
    });
  });

  describe("agenda", () => {
    test("o mesmo barbeiro não tem dois agendamentos ativos sobrepostos", async () => {
      await rejects(
        () => booking({ startsAt: new Date("2026-12-15T13:30:00Z"), endsAt: new Date("2026-12-15T14:15:00Z") }),
        /23P01|bookings_no_overlap/,
      );
    });

    test("encostado, cancelado, não veio ou de outro barbeiro pode", async () => {
      const touching = await booking({ startsAt: new Date("2026-12-15T13:45:00Z"), endsAt: new Date("2026-12-15T14:30:00Z") });
      const other = await booking({ barberId: ids.paulo, startsAt: new Date("2026-12-15T13:10:00Z"), endsAt: new Date("2026-12-15T13:20:00Z") });
      const cancelled = await booking({ status: "CANCELLED", startsAt: new Date("2026-12-15T13:15:00Z"), endsAt: new Date("2026-12-15T13:40:00Z") });
      const noShow = await booking({ status: "NO_SHOW", startsAt: new Date("2026-12-15T13:15:00Z"), endsAt: new Date("2026-12-15T13:40:00Z") });
      // Reativar o cancelado por cima de um ativo é recusado.
      await rejects(() => db.booking.update({ where: { id: cancelled.id }, data: { status: "SCHEDULED" } }), /23P01|bookings_no_overlap/);
      await db.booking.deleteMany({ where: { id: { in: [touching.id, other.id, cancelled.id, noShow.id] } } });
    });

    test("faixas de horário do mesmo dia não se sobrepõem e respeitam 0–1440", async () => {
      await db.workingHours.create({ data: { barberId: ids.luiz, weekday: 2, startMin: 540, endMin: 720 } });
      await db.workingHours.create({ data: { barberId: ids.luiz, weekday: 2, startMin: 780, endMin: 1140 } });
      await rejects(() => db.workingHours.create({ data: { barberId: ids.luiz, weekday: 2, startMin: 700, endMin: 800 } }), /23P01|working_hours_no_overlap/);
      await rejects(() => db.workingHours.create({ data: { barberId: ids.luiz, weekday: 7, startMin: 540, endMin: 600 } }), /23514|working_hours_valid/);
      await db.workingHours.deleteMany();
    });
  });

  describe("regras gravadas no banco", () => {
    test("despesa de comissão precisa de barbeiro", async () => {
      await rejects(
        () => db.expense.create({ data: { date: new Date("2026-12-10"), categoryId: ids.commission, amountCents: 1000 } }),
        /comissão precisa de barbeiro/,
      );
      const ok = await db.expense.create({ data: { date: new Date("2026-12-10"), categoryId: ids.commission, amountCents: 1000, barberId: ids.luiz } });
      await rejects(() => db.expense.update({ where: { id: ok.id }, data: { barberId: null } }), /comissão precisa de barbeiro/);
      await db.expense.delete({ where: { id: ok.id } });
    });

    test("no máximo uma assinatura ativa por cliente", async () => {
      const data = { customerId: ids.customerB, planId: ids.plan, cycleStart: new Date("2026-12-01"), dueDate: new Date("2027-01-01") };
      const first = await db.subscription.create({ data });
      await rejects(() => db.subscription.create({ data }), /P2002|23505|subscriptions_one_active/);
      await db.subscription.update({ where: { id: first.id }, data: { status: "CANCELLED" } });
      await db.subscription.create({ data }); // a cancelada não conta
    });

    test("parcelado só no crédito e WhatsApp só em E.164", async () => {
      await rejects(() => db.paymentFee.create({ data: { method: "PIX", installments: 3, feeBps: 100 } }), /23514|payment_fees_valid/);
      await rejects(() => db.customer.create({ data: { name: "X", whatsapp: "11 98765-4321" } }), /23514|customers_whatsapp_e164/);
      await rejects(() => db.goal.create({ data: { barberId: ids.luiz, month: new Date("2026-12-15"), totalCents: 3, serviceCents: 1, extraCents: 1, productCents: 1 } }), /23514|goals_valid/);
    });

    test("a configuração da barbearia é uma linha só, criada pela migration", async () => {
      const settings = await db.shopSettings.findMany();
      assert.deepEqual(settings.map((s) => [s.id, s.slotIntervalMin]), [[1, 15]]);
      await rejects(() => db.shopSettings.create({ data: { id: 2 } }), /23514|shop_settings_single_row/);
    });
  });

  describe("pagamentos da comanda nos fluxos atuais", () => {
    test("taxa por forma e parcela", async () => {
      assert.equal(await feeFor(db, "CREDIT"), 498);
      assert.equal(await feeFor(db, "CREDIT", 3), 620);
      assert.equal(await feeFor(db, "DEBIT"), 0); // sem cadastro = 0
    });

    test("lançar e editar visita manual grava 1 pagamento com a taxa congelada", async () => {
      const items = [{ serviceId: ids.corte, productId: null, quantity: 1, unitPriceCents: 4000 }];
      const id = await createManualVisit(db, { performedAt: new Date("2026-12-10T15:00:00Z"), barberId: ids.luiz, paymentMethod: "CREDIT", items, notes: null });
      const created = await db.appointmentPayment.findMany({ where: { appointmentId: id } });
      assert.deepEqual(created.map((p) => [p.method, p.amountCents, p.feeBps, p.feeCents, p.netCents]), [["CREDIT", 4000, 498, 199, 3801]]);

      await updateManualVisit(db, id, { performedAt: new Date("2026-12-10T15:00:00Z"), barberId: ids.luiz, paymentMethod: "PIX", items, notes: null });
      const updated = await db.appointmentPayment.findMany({ where: { appointmentId: id } });
      assert.deepEqual(updated.map((p) => [p.method, p.amountCents, p.feeCents]), [["PIX", 4000, 0]]);
    });

    test("visita de clube e cortesia (total 0) não têm pagamento", async () => {
      const items = [{ serviceId: ids.corte, productId: null, quantity: 1, unitPriceCents: 0 }];
      const id = await createManualVisit(db, {
        performedAt: new Date("2026-12-10T16:00:00Z"),
        barberId: ids.luiz,
        paymentMethod: "PIX",
        items,
        notes: null,
        subscriptionVisit: true,
      });
      assert.equal(await db.appointmentPayment.count({ where: { appointmentId: id } }), 0);
      assert.equal((await db.appointment.findUniqueOrThrow({ where: { id } })).status, "CLOSED");
    });

    test("pagamento recusa valor 0 e parcela fora do crédito", async () => {
      const visit = await db.appointment.findFirstOrThrow({ where: { totalCents: { gt: 0 } } });
      const base = { appointmentId: visit.id, method: "PIX" as const, amountCents: 100, feeBps: 0, feeCents: 0, netCents: 100 };
      await rejects(() => db.appointmentPayment.create({ data: { ...base, amountCents: 0, netCents: 0 } }), /23514|appointment_payments_valid/);
      await rejects(() => db.appointmentPayment.create({ data: { ...base, installments: 2 } }), /23514|appointment_payments_valid/);
    });
  });
});
