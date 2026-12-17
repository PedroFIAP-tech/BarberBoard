// Metas do mês (servidor): metas gravadas (Goal), dias de trabalho pelos Horários e folgas, e o
// realizado do mês (comandas fechadas + mensalidades, via numbers.loadPeriodDataset). As contas
// ficam no domain (goals.workDays/goalProgress/sumGoals).
//
// Meta GERAL: cada barbeiro tem uma meta de faturamento total (Goal.totalCents) e a Unidade a dela
// (UnitGoal; sem ela, a soma das gerais dos barbeiros). As metas por tipo são opcionais. O acompanhamento
// (percentual, esperado até hoje, por dia) usa sempre a geral.
//
// Realizado por tipo: Serviço = Avulso (itens de serviço principal); na Unidade, Serviço =
// Recorrência + Avulso, como o "Serviços" da planilha (TM Serviços). Extra e Produto pelos itens.
// "A classificar" (histórico importado sem itens) não entra em nenhum tipo.
//
// Mês fechado: os dias de trabalho ficam congelados na meta (workDaysSnapshot e
// unitWorkDaysSnapshot) e nunca recalculam pelos Horários atuais. O congelamento acontece na
// primeira leitura depois do fim do mês e, antes disso, sempre que alguém muda Horários ou folgas.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { openMinutes, type MinuteRange } from "@/domain/availability";
import { goalProgress, hasTypeGoals, sumGoals, unitTargetTotal, workDays, type GoalAmounts, type GoalProgress, type WorkDays } from "@/domain/goals";
import { indicatorsInRange } from "@/domain/period-indicators";
import { daysOf, lastDayOfMonth } from "@/domain/periods";
import { dayBoundsBR, isValidMonthKey, shiftMonthKey, toDbDate, weekdayOfDayKey } from "@/lib/dates";
import { listActiveBarbers, loadPeriodDataset, type BarberOption } from "./numbers";

type Db = PrismaClient | Prisma.TransactionClient;

export class GoalError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GoalError";
  }
}

const ZERO: GoalAmounts = { serviceCents: 0, extraCents: 0, productCents: 0 };
/** R$ 1 milhão: acima disso é erro de digitação. */
const MAX_GOAL_CENTS = 100_000_000;

/** Calendário de trabalho de um barbeiro no mês: dias da semana abertos e folgas que fecham o dia todo. */
export type WorkCalendar = { openWeekdays: number[]; offDays: string[] };

const minuteOf = (date: Date, dayStart: Date) => Math.round((date.getTime() - dayStart.getTime()) / 60_000);

/**
 * Calendário de cada barbeiro ativo e da Unidade no mês. Folga = dia em que as folgas (TIME_OFF,
 * do barbeiro ou da barbearia toda) cobrem todas as faixas do dia. Na Unidade, um dia é de trabalho
 * quando algum barbeiro trabalha nele.
 */
export async function monthWorkCalendars(db: Db, monthKey: string): Promise<{ barbers: Map<string, WorkCalendar>; unit: WorkCalendar }> {
  const first = `${monthKey}-01`;
  const last = lastDayOfMonth(monthKey);
  const [hours, blocks, barbers] = await Promise.all([
    db.workingHours.findMany({ where: { barber: { active: true } }, select: { barberId: true, weekday: true, startMin: true, endMin: true } }),
    db.scheduleBlock.findMany({
      where: { kind: "TIME_OFF", startsAt: { lte: dayBoundsBR(last).end }, endsAt: { gt: dayBoundsBR(first).start } },
      select: { barberId: true, startsAt: true, endsAt: true },
    }),
    listActiveBarbers(db),
  ]);
  const days = daysOf({ start: first, end: last });
  const result = new Map<string, WorkCalendar>();
  const unitWorking = new Set<string>(); // dias em que alguém trabalha

  for (const b of barbers) {
    const mine = hours.filter((h) => h.barberId === b.id);
    const openWeekdays = [...new Set(mine.map((h) => h.weekday))].sort((x, y) => x - y);
    const offDays: string[] = [];
    for (const day of days) {
      const ranges: MinuteRange[] = mine.filter((h) => h.weekday === weekdayOfDayKey(day)).map((h) => ({ start: h.startMin, end: h.endMin }));
      if (ranges.length === 0) continue;
      const { start, end } = dayBoundsBR(day);
      const off = blocks
        .filter((x) => (x.barberId === null || x.barberId === b.id) && x.startsAt <= end && x.endsAt > start)
        .map((x) => ({ start: Math.max(0, minuteOf(x.startsAt, start)), end: Math.min(1440, minuteOf(x.endsAt, start)) }))
        .filter((r) => r.end > r.start);
      if (openMinutes(ranges, off) === 0) offDays.push(day);
      else unitWorking.add(day);
    }
    result.set(b.id, { openWeekdays, offDays });
  }

  const unitWeekdays = [...new Set(hours.filter((h) => result.has(h.barberId)).map((h) => h.weekday))].sort((x, y) => x - y);
  const unitOff = days.filter((d) => unitWeekdays.includes(weekdayOfDayKey(d)) && !unitWorking.has(d));
  return { barbers: result, unit: { openWeekdays: unitWeekdays, offDays: unitOff } };
}

const monthKeyOfDbDate = (d: Date) => d.toISOString().slice(0, 7);

/** Dias de trabalho de um mês fechado, a partir do total congelado. */
function frozenWorkDays(total: number): WorkDays {
  return { days: [], total, elapsed: total, remaining: 0 };
}

/**
 * Congela os dias de trabalho das metas de meses já fechados (antes do mês de `today`) que ainda não
 * têm o snapshot, calculando pelos Horários e folgas de agora. Idempotente: quem já tem fica como está.
 * Chamar antes de mudar Horários ou folgas e ao ler metas de um mês fechado.
 */
export async function freezeClosedGoalMonths(db: Db, today: string): Promise<number> {
  const pending = await db.goal.findMany({
    where: { month: { lt: toDbDate(`${today.slice(0, 7)}-01`) }, OR: [{ workDaysSnapshot: null }, { unitWorkDaysSnapshot: null }] },
    select: { id: true, barberId: true, month: true, workDaysSnapshot: true, unitWorkDaysSnapshot: true },
  });
  const months = [...new Set(pending.map((g) => monthKeyOfDbDate(g.month)))];
  let frozen = 0;
  for (const monthKey of months) {
    const calendars = await monthWorkCalendars(db, monthKey);
    const total = (c: WorkCalendar) => workDays({ monthKey, openWeekdays: c.openWeekdays, offDays: c.offDays, todayDayKey: today }).total;
    const unitTotal = total(calendars.unit);
    for (const g of pending.filter((x) => monthKeyOfDbDate(x.month) === monthKey)) {
      const own = calendars.barbers.get(g.barberId);
      await db.goal.update({
        where: { id: g.id },
        data: {
          workDaysSnapshot: g.workDaysSnapshot ?? (own ? total(own) : 0),
          unitWorkDaysSnapshot: g.unitWorkDaysSnapshot ?? unitTotal,
        },
      });
      frozen++;
    }
  }
  return frozen;
}

export type GoalScopeView = {
  /** Id do barbeiro; null = Unidade. */
  barberId: string | null;
  name: string;
  hasGoal: boolean;
  /** Meta geral do mês (faturamento total). */
  targetTotalCents: number;
  /** Metas por tipo (opcionais; zeradas = sem meta por tipo). */
  target: GoalAmounts;
  /** Alguma meta por tipo foi definida (senão a tela esconde as tabelas por tipo). */
  hasTypeGoals: boolean;
  done: GoalAmounts;
  calendar: WorkCalendar;
  workDays: WorkDays;
  /** Ajuste manual dos dias de trabalho (null = pelos Horários). */
  override: number | null;
  /** Mês fechado com os dias de trabalho congelados (não segue mais os Horários). */
  frozen: boolean;
  progress: GoalProgress;
  /** O acompanhamento de cada tipo sozinho (meta diária, esperado e diferença por tipo). */
  byType: { service: GoalProgress; extra: GoalProgress; product: GoalProgress };
};

export type GoalsView = {
  monthKey: string;
  scopes: GoalScopeView[];
  unit: GoalScopeView;
  /** A Unidade tem meta própria (senão é a soma das metas dos barbeiros). */
  unitOwnGoal: boolean;
  barbers: BarberOption[];
};

function scope(input: {
  barberId: string | null;
  name: string;
  hasGoal: boolean;
  targetTotalCents: number;
  target: GoalAmounts;
  done: GoalAmounts;
  calendar: WorkCalendar;
  override: number | null;
  /** Dias de trabalho congelados do mês fechado (null = pelos Horários). */
  snapshot: number | null;
  monthKey: string;
  today: string;
}): GoalScopeView {
  const wd =
    input.snapshot !== null
      ? frozenWorkDays(input.snapshot)
      : workDays({ monthKey: input.monthKey, openWeekdays: input.calendar.openWeekdays, offDays: input.calendar.offDays, todayDayKey: input.today });
  const progressOf = (target: GoalAmounts, done: GoalAmounts, targetTotalCents: number | null = null) =>
    goalProgress({ target, done, totalWorkDays: wd.total, elapsedWorkDays: wd.elapsed, remainingWorkDays: wd.remaining, workDaysOverride: input.override, targetTotalCents });
  const only = (key: keyof GoalAmounts, a: GoalAmounts): GoalAmounts => ({ ...ZERO, [key]: a[key] });
  return {
    barberId: input.barberId,
    name: input.name,
    hasGoal: input.hasGoal,
    targetTotalCents: input.targetTotalCents,
    target: input.target,
    hasTypeGoals: hasTypeGoals(input.target),
    done: input.done,
    calendar: input.calendar,
    workDays: wd,
    override: input.override,
    frozen: input.snapshot !== null,
    // A meta geral manda no acompanhamento (percentual, esperado, por dia).
    progress: progressOf(input.target, input.done, input.targetTotalCents),
    byType: {
      service: progressOf(only("serviceCents", input.target), only("serviceCents", input.done)),
      extra: progressOf(only("extraCents", input.target), only("extraCents", input.done)),
      product: progressOf(only("productCents", input.target), only("productCents", input.done)),
    },
  };
}

/** Metas do mês de cada barbeiro ativo e da Unidade (soma das metas dos barbeiros). */
export async function getGoalsView(db: Db, input: { monthKey: string; today: string }): Promise<GoalsView> {
  const { monthKey, today } = input;
  if (!isValidMonthKey(monthKey)) throw new GoalError("Mês inválido.");
  const range = { start: `${monthKey}-01`, end: lastDayOfMonth(monthKey) };
  const closed = monthKey < today.slice(0, 7);
  if (closed) await freezeClosedGoalMonths(db, today);
  const [data, goals, calendars, unitGoal] = await Promise.all([
    loadPeriodDataset(db, { ...range, today }),
    db.goal.findMany({ where: { month: toDbDate(range.start) } }),
    monthWorkCalendars(db, monthKey),
    db.unitGoal.findUnique({ where: { month: toDbDate(range.start) } }),
  ]);

  const scopes = data.barbers.map((b) => {
    const goal = goals.find((g) => g.barberId === b.id) ?? null;
    const ind = indicatorsInRange(data, range, b.id);
    return scope({
      barberId: b.id,
      name: b.name,
      hasGoal: goal !== null,
      targetTotalCents: goal?.totalCents ?? 0,
      target: goal ? { serviceCents: goal.serviceCents, extraCents: goal.extraCents, productCents: goal.productCents } : ZERO,
      done: { serviceCents: ind.avulsoCents, extraCents: ind.extraCents, productCents: ind.productCents },
      calendar: calendars.barbers.get(b.id) ?? { openWeekdays: [], offDays: [] },
      override: goal?.workDaysOverride ?? null,
      snapshot: closed ? (goal?.workDaysSnapshot ?? null) : null,
      monthKey,
      today,
    });
  });

  const unitInd = indicatorsInRange(data, range, null);
  const withGoal = scopes.filter((s) => s.hasGoal);
  const overrides = [...new Set(withGoal.map((s) => s.override))];
  // A Unidade usa o ajuste manual só quando todos os barbeiros com meta têm o mesmo ajuste.
  const unitOverride = withGoal.length > 0 && overrides.length === 1 ? overrides[0] : null;
  const unitSnapshot = closed ? (goals.find((g) => g.unitWorkDaysSnapshot !== null)?.unitWorkDaysSnapshot ?? null) : null;
  const unit = scope({
    barberId: null,
    name: "Unidade",
    hasGoal: unitGoal !== null || withGoal.length > 0,
    targetTotalCents: unitTargetTotal(unitGoal?.totalCents ?? null, withGoal.map((s) => s.targetTotalCents)),
    target: sumGoals(withGoal.map((s) => s.target)),
    done: { serviceCents: unitInd.recurrenceCents + unitInd.avulsoCents, extraCents: unitInd.extraCents, productCents: unitInd.productCents },
    calendar: calendars.unit,
    override: unitOverride,
    snapshot: unitSnapshot,
    monthKey,
    today,
  });
  return { monthKey, scopes, unit, unitOwnGoal: unitGoal !== null, barbers: data.barbers };
}

/** % da meta do mês por barbeiro com meta (para o atalho "Metas do mês" dos Números). */
export async function getMonthGoalsSummary(db: Db, input: { monthKey: string; today: string }): Promise<{ name: string; percentDone: number }[]> {
  const view = await getGoalsView(db, input);
  return view.scopes.filter((s) => s.hasGoal).map((s) => ({ name: s.name, percentDone: s.progress.percentDone }));
}

export type GoalValues = GoalAmounts & { totalCents: number; workDaysOverride: number | null };

export type GoalEditView = {
  monthKey: string;
  barbers: BarberOption[];
  barber: BarberOption;
  goal: GoalValues | null;
  /** Meta do mês anterior (para "Copiar metas de ..."). */
  previous: GoalValues | null;
  calendar: WorkCalendar;
  /** Dias de trabalho pelos Horários (sem o ajuste). */
  workDaysTotal: number;
};

/** Dados do formulário de metas de um barbeiro (o primeiro ativo quando o id não vale). */
export async function getGoalEditView(db: Db, input: { monthKey: string; barberId: string | null; today: string }): Promise<GoalEditView | null> {
  const { monthKey, today } = input;
  if (!isValidMonthKey(monthKey)) throw new GoalError("Mês inválido.");
  const barbers = await listActiveBarbers(db);
  const barber = barbers.find((b) => b.id === input.barberId) ?? barbers[0];
  if (!barber) return null;
  const [current, previous, calendars] = await Promise.all([
    db.goal.findUnique({ where: { barberId_month: { barberId: barber.id, month: toDbDate(`${monthKey}-01`) } } }),
    db.goal.findUnique({ where: { barberId_month: { barberId: barber.id, month: toDbDate(`${shiftMonthKey(monthKey, -1)}-01`) } } }),
    monthWorkCalendars(db, monthKey),
  ]);
  const calendar = calendars.barbers.get(barber.id) ?? { openWeekdays: [], offDays: [] };
  const frozenTotal = monthKey < today.slice(0, 7) ? (current?.workDaysSnapshot ?? null) : null;
  const pick = (g: typeof current) =>
    g && { totalCents: g.totalCents, serviceCents: g.serviceCents, extraCents: g.extraCents, productCents: g.productCents, workDaysOverride: g.workDaysOverride };
  return {
    monthKey,
    barbers,
    barber,
    goal: pick(current),
    previous: pick(previous),
    calendar,
    workDaysTotal: frozenTotal ?? workDays({ monthKey, openWeekdays: calendar.openWeekdays, offDays: calendar.offDays, todayDayKey: today }).total,
  };
}

export type SaveGoalInput = GoalAmounts & { barberId: string; monthKey: string; totalCents: number; workDaysOverride: number | null };

/**
 * Grava (ou atualiza) a meta do barbeiro no mês: uma por barbeiro e mês (month = dia 1). A geral é
 * obrigatória; as por tipo são opcionais (0) e, somadas, não passam da geral.
 */
export async function saveGoal(db: Db, input: SaveGoalInput) {
  if (!isValidMonthKey(input.monthKey)) throw new GoalError("Mês inválido.");
  if (!Number.isInteger(input.totalCents) || input.totalCents <= 0 || input.totalCents > MAX_GOAL_CENTS) {
    throw new GoalError("Informe a meta do mês: um valor entre R$ 0,01 e R$ 1.000.000.");
  }
  for (const value of [input.serviceCents, input.extraCents, input.productCents]) {
    if (!Number.isInteger(value) || value < 0 || value > MAX_GOAL_CENTS) throw new GoalError("Meta inválida: use um valor entre R$ 0 e R$ 1.000.000.");
  }
  if (input.serviceCents + input.extraCents + input.productCents > input.totalCents) {
    throw new GoalError("As metas por tipo, somadas, passam da meta geral do mês.");
  }
  const days = input.workDaysOverride;
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > 31)) throw new GoalError("Dias de trabalho: use um número de 1 a 31.");
  const barber = await db.barber.findUnique({ where: { id: input.barberId }, select: { active: true } });
  if (!barber?.active) throw new GoalError("Barbeiro não encontrado.");

  const month = toDbDate(`${input.monthKey}-01`);
  const data = { totalCents: input.totalCents, serviceCents: input.serviceCents, extraCents: input.extraCents, productCents: input.productCents, workDaysOverride: days };
  return db.goal.upsert({
    where: { barberId_month: { barberId: input.barberId, month } },
    create: { barberId: input.barberId, month, ...data },
    update: data,
  });
}

// ─── Meta da Unidade ──────────────────────────────────────────────────────────

export type UnitGoalEditView = {
  monthKey: string;
  barbers: BarberOption[];
  /** Meta própria da Unidade no mês (null = soma das metas dos barbeiros). */
  totalCents: number | null;
  /** Soma das metas gerais dos barbeiros no mês. */
  barbersSumCents: number;
  /** Meta própria da Unidade no mês anterior (para copiar). */
  previousCents: number | null;
};

export async function getUnitGoalEditView(db: Db, input: { monthKey: string }): Promise<UnitGoalEditView> {
  const { monthKey } = input;
  if (!isValidMonthKey(monthKey)) throw new GoalError("Mês inválido.");
  const month = toDbDate(`${monthKey}-01`);
  const [barbers, unit, previous, goals] = await Promise.all([
    listActiveBarbers(db),
    db.unitGoal.findUnique({ where: { month } }),
    db.unitGoal.findUnique({ where: { month: toDbDate(`${shiftMonthKey(monthKey, -1)}-01`) } }),
    db.goal.findMany({ where: { month, barber: { active: true } }, select: { totalCents: true } }),
  ]);
  return {
    monthKey,
    barbers,
    totalCents: unit?.totalCents ?? null,
    barbersSumCents: goals.reduce((sum, g) => sum + g.totalCents, 0),
    previousCents: previous?.totalCents ?? null,
  };
}

/** Grava a meta geral da Unidade no mês; null apaga (volta a ser a soma das metas dos barbeiros). */
export async function saveUnitGoal(db: Db, input: { monthKey: string; totalCents: number | null }) {
  if (!isValidMonthKey(input.monthKey)) throw new GoalError("Mês inválido.");
  const month = toDbDate(`${input.monthKey}-01`);
  if (input.totalCents === null) {
    await db.unitGoal.deleteMany({ where: { month } });
    return null;
  }
  if (!Number.isInteger(input.totalCents) || input.totalCents <= 0 || input.totalCents > MAX_GOAL_CENTS) {
    throw new GoalError("Informe a meta da Unidade: um valor entre R$ 0,01 e R$ 1.000.000.");
  }
  return db.unitGoal.upsert({ where: { month }, create: { month, totalCents: input.totalCents }, update: { totalCents: input.totalCents } });
}
