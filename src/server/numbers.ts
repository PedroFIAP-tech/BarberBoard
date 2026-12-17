// Números (servidor): carrega um intervalo de dias UMA vez (comandas fechadas, mensalidades,
// despesas e a agenda) e monta as telas Números e Mês a mês com o domain (indicators,
// period-indicators, monthly). Só comandas FECHADAS entram; o dia é o de Brasília (performedAt),
// igual ao Caixa do dia.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { MinuteRange } from "@/domain/availability";
import { changePercent, type IndicatorComanda, type IndicatorGroup, type PeriodIndicators } from "@/domain/indicators";
import { monthlyTable, type MonthlyTable } from "@/domain/monthly";
import { monthChangeNotes } from "@/domain/monthly-note";
import { dayOccupancy, indicatorsInRange, type DayOccupancy, type PeriodDataset } from "@/domain/period-indicators";
import { comparisonRange, daysOf, lastDayOfMonth, type Period } from "@/domain/periods";
import type { PaymentMethodValue } from "@/domain/payments";
import { itemServiceCategory } from "@/domain/reports";
import { dayBoundsBR, shiftMonthKey, toDayKeyBR, toDbDate, dayKeyFromDbDate, weekdayOfDayKey } from "@/lib/dates";
import { itemsLabel } from "./closing";
import { commissionsByDay } from "./commissions";

type Db = PrismaClient | Prisma.TransactionClient;

export type BarberOption = { id: string; name: string };

/** Uma comanda fechada com o que a exportação precisa (sem cliente, sem WhatsApp, sem Obs). */
export type ComandaDetail = {
  id: string;
  performedAt: Date;
  dayKey: string;
  barberId: string;
  totalCents: number;
  discountCents: number;
  feeCents: number;
  subscriptionVisit: boolean;
  /** Importada sem itens ("a classificar"). */
  unclassified: boolean;
  payments: { method: PaymentMethodValue; installments: number; amountCents: number; feeCents: number }[];
  itemsLabel: string | null;
};

export type LoadedPeriod = PeriodDataset & {
  details: ComandaDetail[];
  /** Barbeiros ativos, na ordem de cadastro (o dono primeiro no seed). */
  barbers: BarberOption[];
  barberNames: Record<string, string>;
  /** Dias da semana em que algum barbeiro ativo atende (0 = domingo). */
  openWeekdays: number[];
};

const minuteOf = (date: Date, dayStart: Date) => Math.round((date.getTime() - dayStart.getTime()) / 60_000);

function clip(start: Date, end: Date, dayStart: Date): MinuteRange | null {
  const s = Math.max(0, minuteOf(start, dayStart));
  const e = Math.min(1440, minuteOf(end, dayStart));
  return e > s ? { start: s, end: e } : null;
}

function groupOf(item: { productId: string | null; service: { category: "MAIN" | "EXTRA" | "COMBO" } | null }): IndicatorGroup {
  if (item.productId !== null || !item.service) return "PRODUCT";
  return itemServiceCategory(item.service.category) === "MAIN" ? "SERVICE" : "EXTRA";
}

/** Barbeiros ativos para o seletor (Unidade / Paulo / Luiz): o dono primeiro, depois por cadastro. */
export async function listActiveBarbers(db: Db): Promise<BarberOption[]> {
  const rows = await db.barber.findMany({
    where: { active: true },
    orderBy: [{ createdAt: "asc" }, { name: "asc" }],
    select: { id: true, name: true, profile: { select: { role: true } } },
  });
  const rank = (r: (typeof rows)[number]) => (r.profile?.role === "OWNER" ? 0 : 1);
  return rows.sort((a, b) => rank(a) - rank(b)).map((r) => ({ id: r.id, name: r.name }));
}

/**
 * Carrega os dias `start`..`end` (inclusive, em Brasília). A ocupação só conta dias até hoje:
 * dia futuro ainda não teve atendimento e derrubaria a porcentagem.
 */
export async function loadPeriodDataset(db: Db, input: { start: string; end: string; today: string }): Promise<LoadedPeriod> {
  const from = dayBoundsBR(input.start).start;
  const to = dayBoundsBR(input.end).end;
  const occupancyEnd = input.end < input.today ? input.end : input.today;

  const [rows, payments, expenses, allBarbers, hours, blocks, sortedActive, commissions] = await Promise.all([
    db.appointment.findMany({
      where: { status: "CLOSED", performedAt: { gte: from, lte: to } },
      orderBy: { performedAt: "asc" },
      select: {
        id: true,
        performedAt: true,
        performedAtApproximate: true,
        barberId: true,
        totalCents: true,
        discountCents: true,
        subscriptionVisit: true,
        classification: true,
        payments: { orderBy: { amountCents: "desc" }, select: { method: true, installments: true, amountCents: true, feeCents: true } },
        items: {
          orderBy: { totalCents: "desc" },
          select: {
            serviceId: true,
            productId: true,
            quantity: true,
            totalCents: true,
            unitCostCents: true,
            service: { select: { name: true, category: true, durationMin: true } },
            product: { select: { name: true } },
          },
        },
        menuService: { select: { name: true, durationMin: true } },
        priceRule: { select: { label: true } },
        booking: { select: { startsAt: true, endsAt: true } },
      },
    }),
    db.subscriptionPayment.findMany({ where: { paidAt: { gte: from, lte: to } }, select: { paidAt: true, amountCents: true, feeCents: true } }),
    // O pagamento de comissão é uma despesa, mas a comissão já entra pelo mês dela: fica fora daqui.
    db.expense.findMany({
      where: { date: { gte: toDbDate(input.start), lte: toDbDate(input.end) }, commissionPayout: { is: null } },
      select: { date: true, amountCents: true },
    }),
    db.barber.findMany({ orderBy: [{ createdAt: "asc" }, { name: "asc" }], select: { id: true, name: true, active: true } }),
    db.workingHours.findMany({ where: { barber: { active: true } }, select: { barberId: true, weekday: true, startMin: true, endMin: true } }),
    occupancyEnd < input.start
      ? Promise.resolve([])
      : db.scheduleBlock.findMany({
          where: { startsAt: { lte: dayBoundsBR(occupancyEnd).end }, endsAt: { gt: from } },
          select: { barberId: true, startsAt: true, endsAt: true },
        }),
    listActiveBarbers(db),
    commissionsByDay(db, input),
  ]);

  const comandas: IndicatorComanda[] = [];
  const details: ComandaDetail[] = [];
  const attended = new Map<string, MinuteRange[]>(); // `${barberId}|${dayKey}`

  for (const r of rows) {
    const dayKey = toDayKeyBR(r.performedAt);
    const unclassified = r.classification === "PENDING" && r.items.length === 0;
    const feeCents = r.payments.reduce((sum, p) => sum + p.feeCents, 0);
    const services = r.items.filter((i) => i.service).map((i) => ({ quantity: i.quantity, name: i.service!.name }));
    const products = r.items.filter((i) => i.product).map((i) => ({ quantity: i.quantity, name: i.product!.name }));
    const label = itemsLabel([...services, ...products]);

    comandas.push({
      barberId: r.barberId,
      dayKey,
      totalCents: r.totalCents,
      feeCents,
      subscriptionVisit: r.subscriptionVisit,
      unclassifiedCents: unclassified ? r.totalCents : 0,
      // "Mais pedidos": o que foi agendado; senão a regra de valor; senão os serviços da comanda.
      menuItemName: r.menuService?.name ?? r.priceRule?.label ?? itemsLabel(services.length > 0 ? services : products),
      items: r.items.map((i) => ({
        group: groupOf(i),
        refId: (i.serviceId ?? i.productId)!,
        name: i.service?.name ?? i.product?.name ?? "?",
        quantity: i.quantity,
        totalCents: i.totalCents,
        unitCostCents: i.productId !== null ? i.unitCostCents : null,
      })),
    });
    details.push({
      id: r.id,
      performedAt: r.performedAt,
      dayKey,
      barberId: r.barberId,
      totalCents: r.totalCents,
      discountCents: r.discountCents,
      feeCents,
      subscriptionVisit: r.subscriptionVisit,
      unclassified,
      payments: r.payments,
      itemsLabel: label,
    });

    // Minutos atendidos: o agendamento, senão a duração do serviço (do cardápio ou dos itens).
    const dayStart = dayBoundsBR(dayKey).start;
    let range: MinuteRange | null = null;
    if (r.booking) range = clip(r.booking.startsAt, r.booking.endsAt, dayStart);
    else if (!r.performedAtApproximate) {
      const minutes =
        r.menuService?.durationMin ?? r.items.reduce((sum, i) => sum + (i.service?.durationMin ?? 0) * i.quantity, 0);
      if (minutes > 0) range = clip(r.performedAt, new Date(r.performedAt.getTime() + minutes * 60_000), dayStart);
    }
    if (range) {
      const key = `${r.barberId}|${dayKey}`;
      attended.set(key, [...(attended.get(key) ?? []), range]);
    }
  }

  // Agenda aberta por barbeiro e dia: faixas do dia da semana − folgas e bloqueios.
  const occupancy: DayOccupancy[] = [];
  const activeIds = allBarbers.filter((b) => b.active).map((b) => b.id);
  const days = occupancyEnd < input.start ? [] : daysOf({ start: input.start, end: occupancyEnd });
  for (const dayKey of days) {
    const weekday = weekdayOfDayKey(dayKey);
    const { start: dayStart, end: dayEnd } = dayBoundsBR(dayKey);
    for (const barberId of activeIds) {
      const workRanges = hours.filter((h) => h.barberId === barberId && h.weekday === weekday).map((h) => ({ start: h.startMin, end: h.endMin }));
      if (workRanges.length === 0) continue;
      const dayBlocks = blocks
        .filter((b) => (b.barberId === null || b.barberId === barberId) && b.startsAt <= dayEnd && b.endsAt > dayStart)
        .flatMap((b) => clip(b.startsAt, b.endsAt, dayStart) ?? []);
      const occ = dayOccupancy({ workRanges, blocks: dayBlocks, attended: attended.get(`${barberId}|${dayKey}`) ?? [] });
      occupancy.push({ barberId, dayKey, ...occ });
    }
  }

  return {
    comandas,
    details,
    recurrence: payments.map((p) => ({ dayKey: toDayKeyBR(p.paidAt), amountCents: p.amountCents, feeCents: p.feeCents })),
    expenses: expenses.map((e) => ({ dayKey: dayKeyFromDbDate(e.date), amountCents: e.amountCents })),
    commissions: commissions.map((c) => ({ dayKey: c.dayKey, amountCents: c.amountCents })),
    occupancy,
    barbers: sortedActive,
    barberNames: Object.fromEntries(allBarbers.map((b) => [b.id, b.name])),
    openWeekdays: [...new Set(hours.map((h) => h.weekday))].sort((a, b) => a - b),
  };
}

// ─── Tela Números ─────────────────────────────────────────────────────────────

export type NumbersView = {
  period: Period;
  /** Trecho comparado (mesmos dias do anterior quando o período está em andamento). */
  comparison: Period & { partial: boolean };
  barberId: string | null;
  barbers: BarberOption[];
  current: PeriodIndicators;
  previous: PeriodIndicators;
  change: { total: number | null; clients: number | null; tmGeneral: number | null; profit: number | null };
  /** Só na Unidade: cada barbeiro ativo no período. */
  perBarber: { id: string; name: string; clients: number; totalCents: number; occupancyPercent: number | null }[];
  activeSubscribers: number;
  openWeekdays: number[];
};

export async function getNumbersView(db: Db, input: { period: Period; barberId: string | null; today: string }): Promise<NumbersView> {
  const { period, barberId, today } = input;
  const comparison = comparisonRange(period, today);
  const [data, activeSubscribers] = await Promise.all([
    loadPeriodDataset(db, { start: comparison.start, end: period.end, today }),
    db.subscription.count({ where: { status: "ACTIVE" } }),
  ]);
  const current = indicatorsInRange(data, period, barberId);
  const previous = indicatorsInRange(data, comparison, barberId);
  const perBarber =
    barberId === null
      ? data.barbers.map((b) => {
          const ind = indicatorsInRange(data, period, b.id);
          return { id: b.id, name: b.name, clients: ind.clients, totalCents: ind.totalCents, occupancyPercent: ind.occupancyPercent };
        })
      : [];
  return {
    period,
    comparison,
    barberId,
    barbers: data.barbers,
    current,
    previous,
    change: {
      total: changePercent(current.totalCents, previous.totalCents),
      clients: changePercent(current.clients, previous.clients),
      tmGeneral: changePercent(current.tm.generalCents, previous.tm.generalCents),
      profit: current.profitCents === null || previous.profitCents === null ? null : changePercent(current.profitCents, previous.profitCents),
    },
    perBarber: perBarber.sort((a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name, "pt-BR")),
    activeSubscribers,
    openWeekdays: data.openWeekdays,
  };
}

// ─── Mês a mês ────────────────────────────────────────────────────────────────

/** Meses de uma tabela: o ano inteiro (até o mês corrente) ou os últimos 6 meses. */
export function monthsForTable(input: { year: number | null; currentMonthKey: string }): string[] {
  const { year, currentMonthKey } = input;
  const months: string[] = [];
  if (year === null) {
    for (let i = 5; i >= 0; i--) months.push(shiftMonthKey(currentMonthKey, -i));
    return months;
  }
  for (let m = 1; m <= 12; m++) {
    const key = `${year}-${String(m).padStart(2, "0")}`;
    if (key <= currentMonthKey) months.push(key);
  }
  return months;
}

export type MonthlyView = { table: MonthlyTable; notes: string[]; barbers: BarberOption[] };

/**
 * Tabela mês a mês (média só dos meses fechados) a partir de um conjunto já carregado. Os meses
 * do começo sem nenhum movimento (antes de a barbearia usar o app) saem da tabela, para não
 * puxarem a média para baixo; um mês vazio no meio continua (a barbearia esteve fechada).
 */
export function monthlyFromDataset(data: PeriodDataset, months: string[], barberId: string | null, currentMonthKey: string): MonthlyTable {
  const rows = months.map((monthKey) => ({
    monthKey,
    indicators: indicatorsInRange(data, { start: `${monthKey}-01`, end: lastDayOfMonth(monthKey) }, barberId),
  }));
  const first = rows.findIndex((r) => r.indicators.clients > 0 || r.indicators.totalCents > 0);
  return monthlyTable(first === -1 ? rows.slice(-1) : rows.slice(first), currentMonthKey);
}

export async function getMonthlyView(db: Db, input: { months: string[]; barberId: string | null; today: string }): Promise<MonthlyView> {
  const { months, barberId, today } = input;
  const currentMonthKey = today.slice(0, 7);
  if (months.length === 0) return { table: monthlyTable([], currentMonthKey), notes: [], barbers: await listActiveBarbers(db) };
  const data = await loadPeriodDataset(db, { start: `${months[0]}-01`, end: lastDayOfMonth(months[months.length - 1]), today });
  const table = monthlyFromDataset(data, months, barberId, currentMonthKey);
  const last = table.months[table.months.length - 1];
  const before = table.months.length > 1 ? table.months[table.months.length - 2] : null;
  return { table, notes: last ? monthChangeNotes(last, before) : [], barbers: data.barbers };
}
