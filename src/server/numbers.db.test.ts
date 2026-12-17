// Números, Metas, Mês a mês e exportação .xlsx contra um Postgres de verdade, num mês pequeno e
// conhecido (novembro de 2026, "hoje" = quarta 18/11).
// ⚠️ APAGA o banco apontado por TEST_DATABASE_URL; só roda com host local (use `pnpm test:db`).

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import ExcelJS from "exceljs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { periodOf } from "@/domain/periods";
import { dayBoundsBR, toDbDate } from "@/lib/dates";
import { getDayClosingView } from "./closing";
import { buildNumbersWorkbook } from "./export-xlsx";
import { freezeClosedGoalMonths, getGoalEditView, getGoalsView, GoalError, saveGoal } from "./goals";
import { getMonthlyView, getNumbersView, monthsForTable } from "./numbers";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

const TODAY = "2026-11-18"; // quarta
const NOV = periodOf("mes", TODAY);

describe("números, metas e exportação (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const ids = { paulo: "", luiz: "", corte: "", sobrancelha: "", pomada: "", customer: "", subscription: "" };

  type Pay = { method: "PIX" | "CASH" | "DEBIT" | "CREDIT"; amountCents: number; feeCents?: number; installments?: number };
  const comanda = async (data: {
    at: string;
    barberId: string;
    totalCents: number;
    items?: { serviceId?: string; productId?: string; totalCents: number; unitCostCents?: number }[];
    payments?: Pay[];
    status?: "OPEN" | "CLOSED";
    club?: boolean;
    discountCents?: number;
    bookingId?: string;
    notes?: string;
  }) => {
    const fee = (data.payments ?? []).reduce((s, p) => s + (p.feeCents ?? 0), 0);
    return db.appointment.create({
      data: {
        performedAt: new Date(data.at),
        barberId: data.barberId,
        paymentMethod: data.payments?.[0]?.method ?? "PIX",
        feeBps: 0,
        totalCents: data.totalCents,
        feeCents: fee,
        netCents: data.totalCents - fee,
        notes: data.notes ?? null,
        status: data.status ?? "CLOSED",
        classification: data.items ? "CLASSIFIED" : "PENDING",
        subscriptionVisit: data.club ?? false,
        subscriptionId: data.club ? ids.subscription : null,
        customerId: ids.customer,
        discountCents: data.discountCents ?? 0,
        bookingId: data.bookingId ?? null,
        items: data.items && {
          create: data.items.map((i) => ({
            serviceId: i.serviceId ?? null,
            productId: i.productId ?? null,
            unitPriceCents: i.totalCents,
            unitCostCents: i.unitCostCents ?? null,
            totalCents: i.totalCents,
          })),
        },
        payments: data.payments && {
          create: data.payments.map((p) => ({
            method: p.method,
            installments: p.installments ?? 1,
            amountCents: p.amountCents,
            feeBps: 0,
            feeCents: p.feeCents ?? 0,
            netCents: p.amountCents - (p.feeCents ?? 0),
          })),
        },
      },
    });
  };

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(
      `TRUNCATE "barbers", "services", "products", "customers", "plans", "expense_categories", "price_rules", "import_batches", "cash_closings", "payment_fees", "profiles" CASCADE`,
    );
    ids.paulo = (await db.barber.create({ data: { name: "Paulo", createdAt: new Date("2026-01-01T00:00:00Z") } })).id;
    ids.luiz = (await db.barber.create({ data: { name: "Luiz", createdAt: new Date("2026-01-02T00:00:00Z") } })).id;
    ids.corte = (await db.service.create({ data: { name: "Corte", category: "MAIN", defaultPriceCents: 4000, durationMin: 30 } })).id;
    ids.sobrancelha = (await db.service.create({ data: { name: "Sobrancelha", category: "EXTRA", defaultPriceCents: 1000, durationMin: 10 } })).id;
    ids.pomada = (await db.product.create({ data: { name: "Pomada", priceCents: 3500, costCents: 1500 } })).id;
    ids.customer = (await db.customer.create({ data: { name: "Cliente Fictício", whatsapp: "+5511900000001" } })).id;
    const plan = await db.plan.create({ data: { name: "Clube", priceCents: 8900, cutsPerCycle: 2 } });
    ids.subscription = (
      await db.subscription.create({
        data: { customerId: ids.customer, planId: plan.id, cycleStart: toDbDate("2026-11-10"), dueDate: toDbDate("2026-12-10") },
      })
    ).id;

    // Terça a sábado, 09–12 e 13–19 (540 min por dia), os dois.
    for (const barberId of [ids.paulo, ids.luiz]) {
      await db.workingHours.createMany({
        data: [2, 3, 4, 5, 6].flatMap((weekday) => [
          { barberId, weekday, startMin: 540, endMin: 720 },
          { barberId, weekday, startMin: 780, endMin: 1140 },
        ]),
      });
    }
    // Folga do Luiz na sexta 20/11 (dia inteiro) e um bloqueio de 1 h do Paulo no dia 17 (não é folga).
    const d20 = dayBoundsBR("2026-11-20");
    await db.scheduleBlock.create({ data: { barberId: ids.luiz, kind: "TIME_OFF", startsAt: d20.start, endsAt: d20.end } });
    await db.scheduleBlock.create({
      data: { barberId: ids.paulo, kind: "BLOCK", startsAt: new Date("2026-11-17T12:00:00Z"), endsAt: new Date("2026-11-17T13:00:00Z") },
    });

    // c1 Luiz 03/11 10:00 (BR): Corte + Sobrancelha, Pix.
    await comanda({
      at: "2026-11-03T13:00:00Z",
      barberId: ids.luiz,
      totalCents: 5000,
      items: [{ serviceId: ids.corte, totalCents: 4000 }, { serviceId: ids.sobrancelha, totalCents: 1000 }],
      payments: [{ method: "PIX", amountCents: 5000 }],
      notes: "Obs secreta",
    });
    // c2 Luiz 10/11 15:00: Corte + Pomada com R$ 5 de desconto rateado, Dinheiro + Crédito 3x.
    await comanda({
      at: "2026-11-10T18:00:00Z",
      barberId: ids.luiz,
      totalCents: 7000,
      discountCents: 500,
      items: [{ serviceId: ids.corte, totalCents: 3500 }, { productId: ids.pomada, totalCents: 3500, unitCostCents: 1500 }],
      payments: [{ method: "CREDIT", amountCents: 5000, feeCents: 249, installments: 3 }, { method: "CASH", amountCents: 2000 }],
    });
    // c3 Paulo hoje 09:00, do agendamento 09:00–09:45: Corte, Débito.
    const booking = await db.booking.create({
      data: {
        customerId: ids.customer,
        barberId: ids.paulo,
        serviceId: ids.corte,
        startsAt: new Date("2026-11-18T12:00:00Z"),
        endsAt: new Date("2026-11-18T12:45:00Z"),
        priceCents: 4000,
        durationMin: 45,
        status: "DONE",
        origin: "CLIENT_APP",
      },
    });
    await comanda({
      at: "2026-11-18T12:00:00Z",
      barberId: ids.paulo,
      totalCents: 4000,
      bookingId: booking.id,
      items: [{ serviceId: ids.corte, totalCents: 4000 }],
      payments: [{ method: "DEBIT", amountCents: 4000, feeCents: 80 }],
    });
    // c4 Paulo 12/11 11:00: visita de clube (total 0, item a preço 0, sem pagamento).
    await comanda({ at: "2026-11-12T14:00:00Z", barberId: ids.paulo, totalCents: 0, club: true, items: [{ serviceId: ids.corte, totalCents: 0 }] });
    // c5 Luiz hoje 14:00: comanda ABERTA (não entra em nada).
    await comanda({ at: "2026-11-18T17:00:00Z", barberId: ids.luiz, totalCents: 4000, status: "OPEN", items: [{ serviceId: ids.corte, totalCents: 4000 }] });
    // c6 Luiz 05/11 16:00: importada a classificar (sem itens).
    await comanda({ at: "2026-11-05T19:00:00Z", barberId: ids.luiz, totalCents: 6500, payments: [{ method: "PIX", amountCents: 6500 }] });
    // c7 Luiz 31/10 23:30 em Brasília (01/11 UTC): é de outubro.
    await comanda({
      at: "2026-11-01T02:30:00Z",
      barberId: ids.luiz,
      totalCents: 4000,
      items: [{ serviceId: ids.corte, totalCents: 4000 }],
      payments: [{ method: "PIX", amountCents: 4000 }],
    });

    // Mensalidades: hoje 10:00 (Pix com taxa) e uma em outubro.
    for (const [paidAt, feeCents] of [["2026-11-18T13:00:00Z", 177], ["2026-10-15T13:00:00Z", 0]] as const) {
      await db.subscriptionPayment.create({
        data: {
          subscriptionId: ids.subscription,
          paidAt: new Date(paidAt),
          method: "PIX",
          amountCents: 8900,
          feeBps: feeCents ? 199 : 0,
          feeCents,
          netCents: 8900 - feeCents,
          cycleStart: toDbDate("2026-11-10"),
          cycleEnd: toDbDate("2026-12-10"),
        },
      });
    }

    const aluguel = await db.expenseCategory.create({ data: { name: "Aluguel" } });
    await db.expense.create({ data: { date: toDbDate("2026-11-07"), categoryId: aluguel.id, amountCents: 50000 } });
    await db.expense.create({ data: { date: toDbDate("2026-12-01"), categoryId: aluguel.id, amountCents: 99999 } });

    await saveGoal(db, { barberId: ids.paulo, monthKey: "2026-11", totalCents: 115000, serviceCents: 100000, extraCents: 10000, productCents: 5000, workDaysOverride: null });
    await saveGoal(db, { barberId: ids.luiz, monthKey: "2026-11", totalCents: 230000, serviceCents: 200000, extraCents: 20000, productCents: 10000, workDaysOverride: null });
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("Unidade no mês: grupos, Total com recorrência, Clientes com clube, TMs, lucro", async () => {
    const v = await getNumbersView(db, { period: NOV, barberId: null, today: TODAY });
    const c = v.current;
    assert.equal(c.avulsoCents, 4000 + 3500 + 4000 + 0);
    assert.equal(c.extraCents, 1000);
    assert.equal(c.productCents, 3500);
    assert.equal(c.unclassifiedCents, 6500);
    assert.equal(c.recurrenceCents, 8900);
    assert.equal(c.totalCents, 31400);
    assert.equal(c.clients, 5); // c1, c2, c3, c4 (clube), c6; a aberta e a de outubro ficam fora
    assert.equal(c.clubVisits, 1);
    assert.deepEqual(c.tm, { generalCents: 6280, servicesCents: 4080, extraCents: 200, productCents: 700 });
    assert.equal(c.feesCents, 249 + 80 + 177);
    assert.equal(c.productCostCents, 1500);
    assert.equal(c.expensesCents, 50000);
    assert.equal(c.profitCents, 31400 - 506 - 1500 - 50000);
    assert.deepEqual(c.paid, { count: 4, medianCents: 5750, minCents: 4000, maxCents: 7000 });
    assert.deepEqual(c.extrasByType, [{ refId: ids.sobrancelha, name: "Sobrancelha", count: 1 }]);
    // Ocupação até hoje: 12 dias × 540 min × 2 barbeiros, menos 1 h de bloqueio do Paulo no dia 17.
    // Atendido: Luiz 40 + 30 (c6 sem itens não tem duração); Paulo 45 (agendamento) + 30 (clube).
    assert.equal(c.occupancyBps, Math.round((145 * 10000) / (12 * 540 * 2 - 60)));
    // Barbeiros: o Luiz faturou mais.
    assert.deepEqual(
      v.perBarber.map((b) => [b.name, b.clients, b.totalCents]),
      [["Luiz", 3, 18500], ["Paulo", 2, 4000]],
    );
    assert.equal(v.activeSubscribers, 1);
    // Comparação com os mesmos dias de outubro (1 a 18): só a mensalidade de 15/10 e nenhuma comanda.
    assert.deepEqual([v.comparison.start, v.comparison.end, v.comparison.partial], ["2026-10-01", "2026-10-18", true]);
    assert.equal(v.previous.totalCents, 8900);
    assert.equal(v.change.total, Math.round(((31400 - 8900) * 100) / 8900));
  });

  test("recorte por barbeiro: sem recorrência, sem despesas e sem lucro", async () => {
    const v = await getNumbersView(db, { period: NOV, barberId: ids.paulo, today: TODAY });
    assert.equal(v.current.recurrenceCents, 0);
    assert.equal(v.current.totalCents, 4000);
    assert.equal(v.current.clients, 2);
    assert.equal(v.current.profitCents, null);
    assert.equal(v.current.expensesCents, null);
    assert.equal(v.current.feesCents, 80);
    assert.deepEqual(v.current.tm, { generalCents: 2000, servicesCents: 2000, extraCents: 0, productCents: 0 });
    assert.equal(v.perBarber.length, 0);
    assert.equal(v.change.profit, null);
  });

  test("Total do dia − Recorrência = o que entrou no Caixa do dia (pagamentos das comandas fechadas)", async () => {
    const v = await getNumbersView(db, { period: periodOf("dia", TODAY), barberId: null, today: TODAY });
    const { start, end } = dayBoundsBR(TODAY);
    const { _sum } = await db.appointmentPayment.aggregate({
      where: { appointment: { status: "CLOSED", performedAt: { gte: start, lte: end } } },
      _sum: { amountCents: true },
    });
    const caixa = await getDayClosingView(db, { dayKey: TODAY });
    const entrou = caixa.summary.byPayment.reduce((s, p) => s + p.grossCents, 0);
    assert.equal(entrou, 4000); // só a c3: a comanda aberta não entrou
    assert.equal(_sum.amountCents, entrou);
    assert.equal(v.current.totalCents - v.current.recurrenceCents, entrou);
    assert.equal(v.current.totalCents, 4000 + 8900);
    // Dia sem mensalidade: Total = Entrou.
    const d10 = await getNumbersView(db, { period: periodOf("dia", "2026-11-10"), barberId: null, today: TODAY });
    const caixa10 = await getDayClosingView(db, { dayKey: "2026-11-10" });
    assert.equal(d10.current.totalCents, caixa10.summary.byPayment.reduce((s, p) => s + p.grossCents, 0));
    // Fuso: 31/10 23:30 em Brasília é de outubro.
    const oct31 = await getNumbersView(db, { period: periodOf("dia", "2026-10-31"), barberId: null, today: TODAY });
    assert.equal(oct31.current.clients, 1);
  });

  test("metas: dias de trabalho pelos Horários e folgas, meta diária, esperado e atualizada", async () => {
    const v = await getGoalsView(db, { monthKey: "2026-11", today: TODAY });
    const paulo = v.scopes.find((s) => s.barberId === ids.paulo)!;
    const luiz = v.scopes.find((s) => s.barberId === ids.luiz)!;

    // Novembro de 2026: 20 dias de terça a sábado; até hoje (18) são 12.
    assert.deepEqual([paulo.workDays.total, paulo.workDays.elapsed, paulo.workDays.remaining], [20, 12, 8]);
    assert.equal(paulo.progress.targetCents, 115000);
    assert.equal(paulo.progress.doneCents, 4000); // c3 (a de clube vale 0)
    assert.equal(paulo.progress.dailyTargetCents, 5750);
    assert.equal(paulo.progress.expectedToDateCents, 69000);
    assert.equal(paulo.progress.differenceCents, 4000 - 69000);
    assert.equal(paulo.progress.updatedDailyCents, Math.round(111000 / 8));
    assert.equal(paulo.byType.service.dailyTargetCents, 5000);
    assert.equal(paulo.byType.service.expectedToDateCents, 60000);

    // Luiz tem folga no dia 20: 19 dias de trabalho.
    assert.deepEqual([luiz.workDays.total, luiz.workDays.elapsed, luiz.workDays.remaining], [19, 12, 7]);
    assert.deepEqual(luiz.done, { serviceCents: 7500, extraCents: 1000, productCents: 3500 });
    assert.equal(luiz.progress.dailyTargetCents, Math.round(230000 / 19));
    assert.equal(luiz.progress.expectedToDateCents, Math.round((230000 * 12) / 19));

    // Unidade: soma das metas; Serviço feito = Recorrência + Avulso; 20 dias (o Paulo trabalha no 20).
    assert.equal(v.unit.progress.targetCents, 345000);
    assert.deepEqual(v.unit.done, { serviceCents: 8900 + 11500, extraCents: 1000, productCents: 3500 });
    assert.equal(v.unit.workDays.total, 20);
    assert.equal(v.unit.progress.expectedToDateCents, 207000);
  });

  test("metas: upsert único por barbeiro e mês, ajuste de dias e validação", async () => {
    await saveGoal(db, { barberId: ids.paulo, monthKey: "2026-11", totalCents: 135000, serviceCents: 120000, extraCents: 10000, productCents: 5000, workDaysOverride: 18 });
    assert.equal(await db.goal.count({ where: { barberId: ids.paulo } }), 1);
    const v = await getGoalsView(db, { monthKey: "2026-11", today: TODAY });
    const paulo = v.scopes.find((s) => s.barberId === ids.paulo)!;
    assert.equal(paulo.override, 18);
    assert.equal(paulo.progress.totalWorkDays, 18);
    assert.equal(paulo.progress.dailyTargetCents, Math.round(135000 / 18));
    assert.equal(v.unit.override, null); // o Luiz não tem ajuste

    const edit = await getGoalEditView(db, { monthKey: "2026-12", barberId: ids.paulo, today: TODAY });
    assert.equal(edit?.goal, null);
    assert.equal(edit?.previous?.serviceCents, 120000); // "Copiar metas de novembro"
    assert.equal(edit?.workDaysTotal, 23); // dezembro: 23 dias de terça a sábado, sem folga aqui

    await assert.rejects(saveGoal(db, { barberId: ids.paulo, monthKey: "2026-13", totalCents: 1, serviceCents: 1, extraCents: 0, productCents: 0, workDaysOverride: null }), GoalError);
    await assert.rejects(saveGoal(db, { barberId: ids.paulo, monthKey: "2026-11", totalCents: 0, serviceCents: -1, extraCents: 0, productCents: 0, workDaysOverride: null }), GoalError);
    await assert.rejects(saveGoal(db, { barberId: ids.paulo, monthKey: "2026-11", totalCents: 1, serviceCents: 1, extraCents: 0, productCents: 0, workDaysOverride: 0 }), GoalError);
    await assert.rejects(saveGoal(db, { barberId: "naoexiste", monthKey: "2026-11", totalCents: 1, serviceCents: 1, extraCents: 0, productCents: 0, workDaysOverride: null }), GoalError);
    // Volta ao valor do teste anterior.
    await saveGoal(db, { barberId: ids.paulo, monthKey: "2026-11", totalCents: 115000, serviceCents: 100000, extraCents: 10000, productCents: 5000, workDaysOverride: null });
  });

  test("metas: mês fechado congela os dias de trabalho e não segue mais os Horários", async () => {
    const DEC = "2026-12-05"; // novembro já fechado
    const closed = await getGoalsView(db, { monthKey: "2026-11", today: DEC });
    const luiz = closed.scopes.find((s) => s.barberId === ids.luiz)!;
    assert.equal(luiz.frozen, true);
    assert.equal(luiz.workDays.total, 19);
    assert.deepEqual([luiz.workDays.elapsed, luiz.workDays.remaining], [19, 0]);
    assert.equal(closed.unit.workDays.total, 20);
    const stored = await db.goal.findMany({ where: { month: toDbDate("2026-11-01") }, select: { barberId: true, workDaysSnapshot: true, unitWorkDaysSnapshot: true } });
    assert.deepEqual(stored.find((g) => g.barberId === ids.luiz), { barberId: ids.luiz, workDaysSnapshot: 19, unitWorkDaysSnapshot: 20 });

    // Os Horários mudam depois do fechamento (o Luiz deixa de atender no sábado)...
    const saturday = await db.workingHours.findMany({ where: { barberId: ids.luiz, weekday: 6 } });
    await db.workingHours.deleteMany({ where: { barberId: ids.luiz, weekday: 6 } });
    try {
      // ... o mês aberto recalcula (prova de que a mudança vale) ...
      const open = await getGoalsView(db, { monthKey: "2026-11", today: TODAY });
      assert.ok(open.scopes.find((s) => s.barberId === ids.luiz)!.workDays.total < 19);
      // ... mas o mês fechado continua com os dias congelados.
      const again = await getGoalsView(db, { monthKey: "2026-11", today: DEC });
      const luizAgain = again.scopes.find((s) => s.barberId === ids.luiz)!;
      assert.equal(luizAgain.workDays.total, 19);
      assert.equal(luizAgain.progress.dailyTargetCents, luiz.progress.dailyTargetCents);
      assert.equal(again.unit.workDays.total, 20);
      assert.equal((await getGoalEditView(db, { monthKey: "2026-11", barberId: ids.luiz, today: DEC }))?.workDaysTotal, 19);
      assert.equal(await freezeClosedGoalMonths(db, DEC), 0); // idempotente
    } finally {
      await db.workingHours.createMany({ data: saturday.map(({ barberId, weekday, startMin, endMin }) => ({ barberId, weekday, startMin, endMin })) });
      await db.goal.updateMany({ data: { workDaysSnapshot: null, unitWorkDaysSnapshot: null } });
    }
  });

  test("mês a mês: meses vazios do começo saem; média só dos meses fechados", async () => {
    const months = monthsForTable({ year: 2026, currentMonthKey: "2026-11" });
    assert.equal(months.length, 11);
    const { table, notes } = await getMonthlyView(db, { months, barberId: null, today: TODAY });
    assert.deepEqual(table.months.map((m) => [m.monthKey, m.closed, m.totalCents, m.clients]), [
      ["2026-10", true, 4000 + 8900, 1],
      ["2026-11", false, 31400, 5],
    ]);
    assert.equal(table.closedCount, 1);
    assert.equal(table.average?.totalCents, 12900);
    assert.equal(table.average?.tmGeneralCents, 12900);
    assert.ok(notes.length > 0);
    const luiz = await getMonthlyView(db, { months, barberId: ids.luiz, today: TODAY });
    assert.equal(luiz.table.months[0].recurrenceCents, 0);
  });

  test("exportação .xlsx: abas, totais e nenhuma coluna de cliente", async () => {
    const { buffer, fileName } = await buildNumbersWorkbook(db, { period: NOV, barberId: null, today: TODAY });
    assert.equal(fileName, "barbearia-ph-numeros-2026-11.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    assert.deepEqual(wb.worksheets.map((w) => w.name), ["Indicadores", "Mês a mês", "Comandas"]);

    const valueOf = (sheet: ExcelJS.Worksheet, label: string) => {
      let found: unknown;
      sheet.eachRow((row) => {
        if (row.getCell(1).value === label) found = row.getCell(2).value;
      });
      return found;
    };
    const ind = wb.getWorksheet("Indicadores")!;
    assert.equal(valueOf(ind, "Total (entrou)"), 314);
    assert.equal(valueOf(ind, "Clientes"), 5);
    assert.equal(valueOf(ind, "TM geral"), 62.8);
    assert.equal(valueOf(ind, "Lucro"), (31400 - 506 - 1500 - 50000) / 100);
    let totalRow: ExcelJS.Row | undefined;
    ind.eachRow((row) => {
      if (row.getCell(1).value === "Total (entrou)") totalRow = row;
    });
    assert.equal(totalRow!.getCell(2).numFmt, '"R$" #,##0.00');

    const cmd = wb.getWorksheet("Comandas")!;
    assert.deepEqual((cmd.getRow(1).values as unknown[]).slice(1), ["Data", "Hora", "Barbeiro", "Total", "Desconto", "Formas de pagamento", "Taxas", "Clube", "Itens"]);
    let sum = 0;
    let rows = 0;
    const texts: string[] = [];
    cmd.eachRow((row, n) => {
      if (n === 1) return;
      rows += 1;
      sum += Number(row.getCell(4).value);
      row.eachCell((cell) => texts.push(String(cell.value)));
    });
    assert.equal(rows, 5);
    assert.equal(sum, 225);
    assert.ok(texts.includes("Sim")); // a de clube
    assert.ok(texts.some((t) => t.startsWith("Crédito 3x")));
    assert.ok(texts.includes("A classificar"));
    assert.ok(!texts.some((t) => t.includes("Fictício") || t.includes("Obs secreta") || t.includes("+5511")));

    const mm = wb.getWorksheet("Mês a mês")!;
    assert.equal(valueOf(mm, "Total"), 129); // outubro
  });

  test("exportação por barbeiro: nome no arquivo, sem lucro, só as comandas dele", async () => {
    const { buffer, fileName } = await buildNumbersWorkbook(db, { period: periodOf("semana", TODAY), barberId: ids.paulo, today: TODAY });
    assert.equal(fileName, "barbearia-ph-numeros-semana-2026-11-16-paulo.xlsx");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    const labels: unknown[] = [];
    wb.getWorksheet("Indicadores")!.eachRow((row) => labels.push(row.getCell(1).value));
    assert.ok(!labels.includes("Lucro"));
    assert.equal(wb.getWorksheet("Comandas")!.rowCount, 2); // cabeçalho + c3
  });
});
