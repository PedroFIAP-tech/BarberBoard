// Comanda (fase 4) contra um Postgres de verdade: abrir do agendamento, itens, desconto rateado,
// pagamento dividido com taxa congelada, finalizar, clube, desfazer, toque duplo, não veio, encaixe
// e o Caixa do dia batendo com tudo isso.
// ⚠️ APAGA o banco apontado por TEST_DATABASE_URL; só roda com host local (use `pnpm test:db`).

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getAgendaView } from "./agenda";
import { getDayClosingView, saveCashClosing } from "./closing";
import {
  addComandaItem,
  ComandaError,
  createWalkIn,
  discardWalkIn,
  finalizeComanda,
  getComandaView,
  markBookingNoShow,
  openComandaFromBooking,
  removeComandaItem,
  setComandaDiscount,
  undoBookingNoShow,
  undoFinalize,
} from "./comanda";
import { activeSubscriptionOf } from "./subscriptions";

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
const NEXT_DAY = new Date("2026-12-16T16:00:00Z");
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00-03:00`);

async function rejectsWith(fn: () => Promise<unknown>, pattern: RegExp) {
  await assert.rejects(fn, (e: unknown) => {
    assert.ok(e instanceof ComandaError, `esperava ComandaError, veio ${String(e)}`);
    assert.match(e.message, pattern);
    return true;
  });
}

describe("comanda (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const ids = { paulo: "", luiz: "", corte: "", barba: "", sobrancelha: "", combo: "", pomada: "", marcos: "", assinante: "", sub: "", booking: "", comanda: "" };
  const finalizeReq = randomUUID();

  const createBooking = (data: { customerId: string; barberId: string; serviceId: string; start: string; minutes: number; priceCents: number }) =>
    db.booking.create({
      data: {
        customerId: data.customerId,
        barberId: data.barberId,
        serviceId: data.serviceId,
        startsAt: at(data.start),
        endsAt: new Date(at(data.start).getTime() + data.minutes * 60_000),
        priceCents: data.priceCents,
        durationMin: data.minutes,
        origin: "CLIENT_APP",
      },
    });

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
    await db.shopSettings.update({ where: { id: 1 }, data: { acceptsInstallments: false } });

    ids.paulo = (await db.barber.create({ data: { name: "Paulo", appBarberCode: "PH", importsFromAppBarber: false } })).id;
    ids.luiz = (await db.barber.create({ data: { name: "Luiz", appBarberCode: "L.F" } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 4000, durationMin: 45 } })).id;
    ids.barba = (await db.service.create({ data: { name: "Barba", category: "MAIN", defaultPriceCents: 4000, durationMin: 30 } })).id;
    ids.sobrancelha = (await db.service.create({ data: { name: "Sobrancelha", category: "EXTRA", defaultPriceCents: 1000, durationMin: 15 } })).id;
    ids.combo = (
      await db.service.create({
        data: {
          name: "Corte e sobrancelha",
          category: "COMBO",
          defaultPriceCents: 5000,
          durationMin: 60,
          components: { create: [{ serviceId: ids.corte, priceCents: 4000, sortOrder: 0 }, { serviceId: ids.sobrancelha, priceCents: 1000, sortOrder: 1 }] },
        },
      })
    ).id;
    ids.pomada = (await db.product.create({ data: { name: "Pomada (teste)", priceCents: 3500, costCents: 1750 } })).id;
    await db.paymentFee.createMany({
      data: [
        { method: "PIX", feeBps: 100 },
        { method: "CASH", feeBps: 0 },
        { method: "DEBIT", feeBps: 199 },
        { method: "CREDIT", feeBps: 498 },
        { method: "CREDIT", installments: 2, feeBps: 550 },
      ],
    });
    await db.workingHours.createMany({
      data: [ids.paulo, ids.luiz].flatMap((barberId) => [
        { barberId, weekday: 2, startMin: 9 * 60, endMin: 12 * 60 },
        { barberId, weekday: 2, startMin: 13 * 60, endMin: 19 * 60 },
      ]),
    });
    ids.marcos = (await db.customer.create({ data: { name: "Cliente A", whatsapp: "+5511900000001" } })).id;
    ids.assinante = (await db.customer.create({ data: { name: "Assinante B", whatsapp: "+5511900000002" } })).id;
    const plan = await db.plan.create({ data: { name: "2 cortes por mês", priceCents: 8900, cutsPerCycle: 2 } });
    ids.sub = (
      await db.subscription.create({
        data: { customerId: ids.assinante, planId: plan.id, cycleStart: new Date("2026-12-01T00:00:00Z"), dueDate: new Date("2026-12-31T00:00:00Z") },
      })
    ).id;
    ids.booking = (await createBooking({ customerId: ids.marcos, barberId: ids.paulo, serviceId: ids.combo, start: "13:00", minutes: 60, priceCents: 5000 })).id;
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("abrir do agendamento: combo vira os componentes, agendamento em atendimento, toque duplo abre a mesma", async () => {
    ids.comanda = await openComandaFromBooking(db, { bookingId: ids.booking, now: NOW });
    assert.equal(await openComandaFromBooking(db, { bookingId: ids.booking, now: NOW }), ids.comanda);

    const row = await db.appointment.findUniqueOrThrow({
      where: { id: ids.comanda },
      include: { items: { orderBy: { createdAt: "asc" }, include: { service: true } }, booking: true },
    });
    assert.equal(row.status, "OPEN");
    assert.equal(row.source, "MANUAL");
    assert.equal(row.classification, "CLASSIFIED");
    assert.equal(row.performedAt.toISOString(), at("13:00").toISOString());
    assert.equal(row.menuServiceId, ids.combo);
    assert.equal(row.customerId, ids.marcos);
    assert.equal(row.totalCents, 5000);
    assert.deepEqual([row.paymentMethod, row.feeCents, row.netCents], ["PIX", 0, 5000], "marcador da comanda aberta");
    assert.deepEqual(row.items.map((i) => [i.service?.name, i.service?.category, i.unitPriceCents]), [["Corte", "MAIN", 4000], ["Sobrancelha", "EXTRA", 1000]]);
    assert.equal(row.booking?.status, "IN_PROGRESS");
  });

  test("comanda aberta não entra no caixa, mas aparece como aberta", async () => {
    const day = await getDayClosingView(db, { dayKey: DAY });
    assert.equal(day.cash.clients, 0);
    assert.equal(day.cash.entrouCents, 0);
    assert.deepEqual(day.openComandas, { count: 1, totalCents: 5000 });
  });

  test("adicionar produto (custo congelado), tirar item e desconto rateado: itens somam o total", async () => {
    await addComandaItem(db, { id: ids.comanda, kind: "PRODUCT", refId: ids.pomada });
    await addComandaItem(db, { id: ids.comanda, kind: "SERVICE", refId: ids.barba });
    let view = (await getComandaView(db, { id: ids.comanda, now: NOW }))!;
    assert.equal(view.totalCents, 12500);
    const barba = view.items.find((i) => i.name === "Barba")!;
    await removeComandaItem(db, { id: ids.comanda, itemId: barba.id });

    await setComandaDiscount(db, { id: ids.comanda, discountCents: 1000 });
    await rejectsWith(() => setComandaDiscount(db, { id: ids.comanda, discountCents: 9000 }), /não pode passar/);

    const items = await db.appointmentItem.findMany({ where: { appointmentId: ids.comanda } });
    const product = items.find((i) => i.productId === ids.pomada)!;
    assert.equal(product.unitCostCents, 1750);
    assert.equal(items.reduce((sum, i) => sum + i.totalCents, 0), 7500);
    assert.ok(items.every((i) => i.totalCents <= i.unitPriceCents * i.quantity));
    view = (await getComandaView(db, { id: ids.comanda, now: NOW }))!;
    assert.deepEqual([view.itemsCents, view.discountCents, view.totalCents], [8500, 1000, 7500]);
    assert.equal(view.clubOffer, null, "cliente sem assinatura: sem Clube");
  });

  test("pagamentos que não cobrem o total, parcelado sem a barbearia aceitar: recusados com mensagem", async () => {
    await rejectsWith(
      () => finalizeComanda(db, { id: ids.comanda, requestId: randomUUID(), mode: { kind: "PAY", payments: [{ method: "PIX", installments: 1, amountCents: 5000 }] }, now: NOW }),
      /Faltam R\$ 25,00/,
    );
    await rejectsWith(
      () => finalizeComanda(db, { id: ids.comanda, requestId: randomUUID(), mode: { kind: "PAY", payments: [{ method: "CREDIT", installments: 2, amountCents: 7500 }] }, now: NOW }),
      /não aceita crédito parcelado/,
    );
    await rejectsWith(() => finalizeComanda(db, { id: ids.comanda, requestId: randomUUID(), mode: { kind: "CLUB" }, now: NOW }), /não é assinante/);
    assert.equal((await db.appointment.findUniqueOrThrow({ where: { id: ids.comanda } })).status, "OPEN");
  });

  test("finalizar dividido Pix + Dinheiro: taxa congelada por pagamento, resumo nas colunas antigas, agendamento DONE", async () => {
    const r = await finalizeComanda(db, {
      id: ids.comanda,
      requestId: finalizeReq,
      mode: {
        kind: "PAY",
        payments: [
          { method: "PIX", installments: 1, amountCents: 5000 },
          { method: "CASH", installments: 1, amountCents: 2500 },
        ],
      },
      now: NOW,
    });
    assert.deepEqual(r, { duplicate: false, totalCents: 7500, club: false, methods: ["PIX", "CASH"] });

    // A taxa nova não muda a comanda já fechada (congelada).
    await db.paymentFee.update({ where: { method_installments: { method: "PIX", installments: 1 } }, data: { feeBps: 999 } });

    const row = await db.appointment.findUniqueOrThrow({ where: { id: ids.comanda }, include: { payments: { orderBy: { amountCents: "desc" } }, booking: true } });
    assert.equal(row.status, "CLOSED");
    assert.equal(row.externalId, finalizeReq);
    assert.ok(row.closedAt);
    assert.deepEqual(
      row.payments.map((p) => [p.method, p.amountCents, p.feeBps, p.feeCents, p.netCents]),
      [
        ["PIX", 5000, 100, 50, 4950],
        ["CASH", 2500, 0, 0, 2500],
      ],
    );
    assert.deepEqual([row.paymentMethod, row.feeCents, row.netCents, row.feeBps], ["PIX", 50, 7450, 67]);
    assert.equal(row.booking?.status, "DONE");
  });

  test("toque duplo em Finalizar: o mesmo toque é sucesso sem duplicar; outro toque é recusado", async () => {
    const again = await finalizeComanda(db, { id: ids.comanda, requestId: finalizeReq, mode: { kind: "PAY", payments: [{ method: "PIX", installments: 1, amountCents: 7500 }] }, now: NOW });
    assert.equal(again.duplicate, true);
    assert.equal(await db.appointmentPayment.count({ where: { appointmentId: ids.comanda } }), 2);
    await rejectsWith(
      () => finalizeComanda(db, { id: ids.comanda, requestId: randomUUID(), mode: { kind: "PAY", payments: [{ method: "PIX", installments: 1, amountCents: 7500 }] }, now: NOW }),
      /já foi finalizada/,
    );
    await rejectsWith(() => addComandaItem(db, { id: ids.comanda, kind: "PRODUCT", refId: ids.pomada }), /já foi finalizada/);
  });

  test("Caixa do dia bate: entrou, clientes, ticket de quem pagou, grupos e dinheiro na gaveta (com despesa em dinheiro)", async () => {
    const day = await getDayClosingView(db, { dayKey: DAY });
    assert.equal(day.cash.entrouCents, 7500);
    assert.equal(day.cash.clients, 1);
    assert.equal(day.cash.paidClients, 1);
    assert.equal(day.cash.ticketCents, 7500);
    assert.equal(day.cash.feeCents, 50);
    assert.equal(day.cash.netCents, 7450);
    assert.equal(day.cash.cashCents, 2500);
    assert.deepEqual(day.openComandas, { count: 0, totalCents: 0 });
    assert.equal(day.summary.groups.grossCents, 7500);
    assert.equal(day.summary.groups.productCents + day.summary.groups.serviceCents + day.summary.groups.extraCents, 7500);
    assert.equal(day.visits[0].isComanda, true);

    const category = await db.expenseCategory.create({ data: { name: "Outros" } });
    await db.expense.create({ data: { date: new Date(`${DAY}T00:00:00Z`), categoryId: category.id, amountCents: 1000, paymentMethod: "CASH" } });
    await saveCashClosing(db, { dayKey: DAY, openingCashCents: 10000, countedCashCents: 11500, notes: null, now: NOW });
    const closed = await getDayClosingView(db, { dayKey: DAY });
    assert.deepEqual(
      [closed.closing?.expectedCashCents, closed.closing?.cashExpensesCents, closed.closing?.differenceCents, closed.stale],
      [10000 + 2500 - 1000, 1000, 0, false],
    );
  });

  test("desfazer a finalização: só no mesmo dia; volta a aberta, sem pagamentos, e o fechamento fica desatualizado", async () => {
    await rejectsWith(() => undoFinalize(db, { id: ids.comanda, now: NEXT_DAY }), /mesmo dia/);
    await undoFinalize(db, { id: ids.comanda, now: NOW });
    const row = await db.appointment.findUniqueOrThrow({ where: { id: ids.comanda }, include: { booking: true, items: true } });
    assert.deepEqual([row.status, row.closedAt, row.externalId, row.totalCents, row.discountCents], ["OPEN", null, null, 7500, 1000]);
    assert.equal(await db.appointmentPayment.count({ where: { appointmentId: ids.comanda } }), 0);
    assert.equal(row.items.reduce((s, i) => s + i.totalCents, 0), 7500);
    assert.equal(row.booking?.status, "IN_PROGRESS");
    assert.equal((await getDayClosingView(db, { dayKey: DAY })).stale, true);

    // Fecha de novo (no débito) para os próximos testes.
    await finalizeComanda(db, { id: ids.comanda, requestId: randomUUID(), mode: { kind: "PAY", payments: [{ method: "DEBIT", installments: 1, amountCents: 7500 }] }, now: NOW });
  });

  test("clube: assinante consome 1 de 2 cortes, o 3º é recusado; comanda com produto não vai no clube", async () => {
    // Encaixe agora com o WhatsApp do assinante: reaproveita o cliente e cria agendamento + comanda.
    const req1 = randomUUID();
    const first = await createWalkIn(db, { requestId: req1, barberId: ids.luiz, serviceId: ids.corte, customerName: "", customerWhatsapp: "(11) 90000-0002", dayKey: DAY, startMin: null, now: NOW });
    assert.equal(first.kind, "comanda");
    const c1 = first.kind === "comanda" ? first.appointmentId : "";
    assert.deepEqual(await createWalkIn(db, { requestId: req1, barberId: ids.luiz, serviceId: ids.corte, customerName: "", customerWhatsapp: "(11) 90000-0002", dayKey: DAY, startMin: null, now: NOW }), first, "toque duplo no encaixe");
    const c1Row = await db.appointment.findUniqueOrThrow({ where: { id: c1 }, include: { booking: true } });
    assert.equal(c1Row.customerId, ids.assinante);
    assert.deepEqual([c1Row.booking?.origin, c1Row.booking?.status], ["WALK_IN", "IN_PROGRESS"]);

    let view = (await getComandaView(db, { id: c1, now: NOW }))!;
    assert.deepEqual(view.clubOffer, { eligible: true, label: "Corte 1 de 2" });
    await finalizeComanda(db, { id: c1, requestId: randomUUID(), mode: { kind: "CLUB" }, now: NOW });
    const club = await db.appointment.findUniqueOrThrow({ where: { id: c1 }, include: { items: true, payments: true, booking: true } });
    assert.deepEqual([club.status, club.totalCents, club.subscriptionVisit, club.subscriptionId, club.payments.length], ["CLOSED", 0, true, ids.sub, 0]);
    assert.ok(club.items.every((i) => i.unitPriceCents === 0 && i.totalCents === 0));
    assert.equal(club.booking?.status, "DONE");
    assert.equal((await activeSubscriptionOf(db, ids.assinante))?.cutsUsed, 1);

    // 2º encaixe agora: o agora cruza o agendamento do 1º → comanda sem agendamento.
    const second = await createWalkIn(db, { requestId: randomUUID(), barberId: ids.luiz, serviceId: ids.corte, customerName: "", customerWhatsapp: "11900000002", dayKey: DAY, startMin: null, now: NOW });
    const c2 = second.kind === "comanda" ? second.appointmentId : "";
    assert.equal((await db.appointment.findUniqueOrThrow({ where: { id: c2 } })).bookingId, null);
    view = (await getComandaView(db, { id: c2, now: NOW }))!;
    assert.deepEqual(view.clubOffer, { eligible: true, label: "Corte 2 de 2" });

    // Com produto não vai no clube.
    await addComandaItem(db, { id: c2, kind: "PRODUCT", refId: ids.pomada });
    await rejectsWith(() => finalizeComanda(db, { id: c2, requestId: randomUUID(), mode: { kind: "CLUB" }, now: NOW }), /Produto não entra no clube/);
    const productItem = (await db.appointmentItem.findFirstOrThrow({ where: { appointmentId: c2, productId: ids.pomada } })).id;
    await removeComandaItem(db, { id: c2, itemId: productItem });
    await finalizeComanda(db, { id: c2, requestId: randomUUID(), mode: { kind: "CLUB" }, now: NOW });
    assert.equal((await activeSubscriptionOf(db, ids.assinante))?.cutsUsed, 2);

    // 3º: sem cortes no ciclo.
    const third = await createWalkIn(db, { requestId: randomUUID(), barberId: ids.luiz, serviceId: ids.corte, customerName: "", customerWhatsapp: "11900000002", dayKey: DAY, startMin: null, now: NOW });
    const c3 = third.kind === "comanda" ? third.appointmentId : "";
    assert.deepEqual((await getComandaView(db, { id: c3, now: NOW }))?.clubOffer, { eligible: false, reason: "Já usou os 2 cortes do ciclo" });
    await rejectsWith(() => finalizeComanda(db, { id: c3, requestId: randomUUID(), mode: { kind: "CLUB" }, now: NOW }), /Sem cortes disponíveis/);

    // Desfazer o clube devolve o corte e o preço do catálogo.
    await undoFinalize(db, { id: c2, now: NOW });
    const reopened = await db.appointment.findUniqueOrThrow({ where: { id: c2 }, include: { items: true } });
    assert.deepEqual([reopened.status, reopened.subscriptionVisit, reopened.subscriptionId, reopened.totalCents], ["OPEN", false, null, 4000]);
    assert.equal((await activeSubscriptionOf(db, ids.assinante))?.cutsUsed, 1);
    await finalizeComanda(db, { id: c3, requestId: randomUUID(), mode: { kind: "CLUB" }, now: NOW });

    // Caixa: clube conta em clientes, fica fora do ticket de quem pagou.
    await discardWalkIn(db, { id: c2, now: NOW });
    const day = await getDayClosingView(db, { dayKey: DAY });
    assert.deepEqual([day.cash.clients, day.cash.paidClients, day.cash.clubClients, day.cash.entrouCents, day.cash.ticketCents], [3, 1, 2, 7500, 7500]);
    assert.equal(day.summary.clubVisitCount, 2);
  });

  test("não veio: apaga a comanda aberta e marca NO_SHOW; recusa comanda paga e dia que não chegou; desfazer volta a marcado", async () => {
    const b = await createBooking({ customerId: ids.marcos, barberId: ids.paulo, serviceId: ids.corte, start: "15:00", minutes: 45, priceCents: 4000 });
    const comanda = await openComandaFromBooking(db, { bookingId: b.id, now: NOW });
    await markBookingNoShow(db, { bookingId: b.id, now: NOW });
    await markBookingNoShow(db, { bookingId: b.id, now: NOW }); // toque duplo
    assert.equal(await db.appointment.count({ where: { id: comanda } }), 0);
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status, "NO_SHOW");
    await rejectsWith(() => openComandaFromBooking(db, { bookingId: b.id, now: NOW }), /não veio/);
    await undoBookingNoShow(db, { bookingId: b.id });
    assert.equal((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status, "SCHEDULED");

    await rejectsWith(() => markBookingNoShow(db, { bookingId: ids.booking, now: NOW }), /já foi paga/);

    const future = await db.booking.create({
      data: {
        customerId: ids.marcos,
        barberId: ids.paulo,
        serviceId: ids.corte,
        startsAt: new Date("2026-12-16T13:00:00Z"),
        endsAt: new Date("2026-12-16T13:45:00Z"),
        priceCents: 4000,
        durationMin: 45,
        origin: "CLIENT_APP",
      },
    });
    await rejectsWith(() => markBookingNoShow(db, { bookingId: future.id, now: NOW }), /ainda não chegou/);
    await rejectsWith(() => openComandaFromBooking(db, { bookingId: future.id, now: NOW }), /outro dia/);
  });

  test("encaixe num horário livre: só o agendamento (cliente novo pelo WhatsApp); horário ocupado e sem cliente recusados", async () => {
    const r = await createWalkIn(db, { requestId: randomUUID(), barberId: ids.paulo, serviceId: ids.corte, customerName: "Cliente Novo", customerWhatsapp: "(21) 99999-0000", dayKey: DAY, startMin: 17 * 60, now: NOW });
    assert.equal(r.kind, "booking");
    const booking = await db.booking.findUniqueOrThrow({ where: { id: r.kind === "booking" ? r.bookingId : "" }, include: { customer: true } });
    assert.deepEqual([booking.status, booking.origin, booking.customer.origin, booking.customer.whatsapp], ["SCHEDULED", "BARBER", "BARBER", "+5521999990000"]);
    assert.equal(booking.startsAt.toISOString(), at("17:00").toISOString());

    await rejectsWith(
      () => createWalkIn(db, { requestId: randomUUID(), barberId: ids.paulo, serviceId: ids.corte, customerName: "Outro", customerWhatsapp: "", dayKey: DAY, startMin: 17 * 60, now: NOW }),
      /não está mais livre/,
    );
    await rejectsWith(
      () => createWalkIn(db, { requestId: randomUUID(), barberId: ids.paulo, serviceId: ids.corte, customerName: "", customerWhatsapp: "", dayKey: DAY, startMin: 18 * 60, now: NOW }),
      /informe o nome ou o WhatsApp/,
    );
    await rejectsWith(
      () => createWalkIn(db, { requestId: randomUUID(), barberId: ids.paulo, serviceId: ids.corte, customerName: "X", customerWhatsapp: "123", dayKey: DAY, startMin: 18 * 60, now: NOW }),
      /WhatsApp inválido/,
    );

    // Encaixe agora sem nada informado: comanda sem cliente e sem agendamento.
    const anon = await createWalkIn(db, { requestId: randomUUID(), barberId: ids.paulo, serviceId: ids.sobrancelha, customerName: "", customerWhatsapp: "", dayKey: DAY, startMin: null, now: NOW });
    const anonRow = await db.appointment.findUniqueOrThrow({ where: { id: anon.kind === "comanda" ? anon.appointmentId : "" } });
    assert.deepEqual([anonRow.customerId, anonRow.bookingId, anonRow.status, anonRow.totalCents], [null, null, "OPEN", 1000]);
  });

  test("agenda do dia: agendamentos, encaixes, trechos livres e o topo", async () => {
    const view = await getAgendaView(db, { dayKey: DAY, barberIds: [ids.paulo], now: NOW });
    const rows = view.day.sections.flatMap((s) => s.rows);
    const bookingRows = rows.filter((r) => r.type === "booking");
    assert.ok(bookingRows.some((r) => r.type === "booking" && r.id === ids.booking && r.comanda?.status === "CLOSED"));
    assert.ok(rows.some((r) => r.type === "walkin" && r.comanda.status === "OPEN"), "encaixe sem cliente aparece");
    assert.ok(rows.some((r) => r.type === "free"));
    assert.equal(view.day.stats.entrouCents, 7500);
    assert.equal(view.day.current?.label, "Em atendimento");
  });

  test("visita do histórico (opened_at do backfill, sem agendamento nem serviço agendado) não é comanda", async () => {
    const old = await db.appointment.create({
      data: {
        performedAt: at("10:00"),
        barberId: ids.paulo,
        paymentMethod: "PIX",
        feeBps: 0,
        totalCents: 4000,
        feeCents: 0,
        netCents: 4000,
        openedAt: at("10:00"),
        closedAt: at("10:00"),
        items: { create: { serviceId: ids.corte, unitPriceCents: 4000, totalCents: 4000 } },
        payments: { create: { method: "PIX", amountCents: 4000, feeBps: 0, feeCents: 0, netCents: 4000 } },
      },
    });
    assert.equal(await getComandaView(db, { id: old.id, now: NOW }), null);
    await rejectsWith(() => undoFinalize(db, { id: old.id, now: NOW }), /histórico/);
    const view = await getAgendaView(db, { dayKey: DAY, barberIds: [ids.paulo], now: NOW });
    assert.ok(!view.day.sections.flatMap((s) => s.rows).some((r) => r.type === "walkin" && r.comanda.id === old.id));
    assert.equal((await getDayClosingView(db, { dayKey: DAY })).visits.find((v) => v.id === old.id)?.isComanda, false);
  });
});
