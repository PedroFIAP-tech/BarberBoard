// Metas do mês (puro): dias de trabalho e acompanhamento da meta, como na planilha do dono.
//
// - Dias de trabalho = dias do mês num dia da semana aberto (dos Horários), menos folgas/férias.
// - Hoje conta como dia trabalhado (elapsed); restam os dias de trabalho depois de hoje.
// - Esperado até hoje = meta × dias trabalhados ÷ dias de trabalho (sem arredondar a diária antes).
// - Falta por dia = o que falta ÷ dias restantes (null sem dias restantes; 0 se a meta já foi batida).
// - A meta principal é a GERAL (faturamento total, `targetTotalCents`); as metas por tipo são opcionais
//   (0 = sem meta do tipo). Sem a geral, vale a soma dos tipos (metas antigas).

import { isValidDayKey, isValidMonthKey, shiftMonthKey, weekdayOfDayKey } from "@/lib/dates";

/** Meta (ou realizado) por tipo, em centavos. */
export type GoalAmounts = { serviceCents: number; extraCents: number; productCents: number };

export type WorkDays = {
  /** Dias de trabalho do mês ("aaaa-mm-dd"), em ordem. */
  days: string[];
  total: number;
  /** Dias de trabalho até hoje (inclusive). */
  elapsed: number;
  /** Dias de trabalho depois de hoje. */
  remaining: number;
};

export type GoalTypeProgress = {
  targetCents: number;
  doneCents: number;
  remainingCents: number;
  /** Falta por dia: null sem dias restantes (0 se já bateu). */
  updatedDailyCents: number | null;
};

export type GoalProgress = {
  targetCents: number;
  doneCents: number;
  /** Feito ÷ meta, em % inteiro (0 quando a meta é 0). */
  percentDone: number;
  /** Dias trabalhados ÷ dias de trabalho, em % inteiro (0 sem dias de trabalho). */
  expectedPercent: number;
  /** Meta ÷ dias de trabalho (0 sem dias de trabalho). */
  dailyTargetCents: number;
  /** Meta × dias trabalhados ÷ dias de trabalho. */
  expectedToDateCents: number;
  /** Feito − esperado até hoje (negativo = atrasado). */
  differenceCents: number;
  remainingCents: number;
  updatedDailyCents: number | null;
  /** Dias de trabalho usados no cálculo (o ajuste manual, quando houver). */
  totalWorkDays: number;
  remainingWorkDays: number;
  byType: { service: GoalTypeProgress; extra: GoalTypeProgress; product: GoalTypeProgress };
};

function assertNonNegativeInt(value: number, name: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} deve ser um inteiro >= 0 (recebido: ${value})`);
  }
}

function assertGoalAmounts(amounts: GoalAmounts, name: string) {
  assertNonNegativeInt(amounts.serviceCents, `${name}.serviceCents`);
  assertNonNegativeInt(amounts.extraCents, `${name}.extraCents`);
  assertNonNegativeInt(amounts.productCents, `${name}.productCents`);
}

const sumOf = (a: GoalAmounts) => a.serviceCents + a.extraCents + a.productCents;

export function workDays(input: {
  monthKey: string;
  openWeekdays: number[];
  offDays: string[];
  todayDayKey: string;
}): WorkDays {
  const { monthKey, todayDayKey } = input;
  if (!isValidMonthKey(monthKey)) throw new Error(`monthKey deve ser um mês "aaaa-mm" válido (recebido: ${monthKey})`);
  if (!isValidDayKey(todayDayKey)) throw new Error(`todayDayKey deve ser um dia "aaaa-mm-dd" válido (recebido: ${todayDayKey})`);
  for (const w of input.openWeekdays) {
    if (!Number.isInteger(w) || w < 0 || w > 6) throw new Error(`Dia da semana deve ser de 0 (domingo) a 6 (sábado) (recebido: ${w})`);
  }
  for (const d of input.offDays) {
    if (!isValidDayKey(d)) throw new Error(`Folga deve ser um dia "aaaa-mm-dd" válido (recebido: ${d})`);
  }

  const open = new Set(input.openWeekdays);
  const off = new Set(input.offDays);
  // Último dia do mês = dia 0 do mês seguinte (cálculo UTC puro).
  const [y, m] = shiftMonthKey(monthKey, 1).split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1, 0)).getUTCDate();

  const days: string[] = [];
  for (let d = 1; d <= lastDay; d++) {
    const key = `${monthKey}-${String(d).padStart(2, "0")}`;
    if (open.has(weekdayOfDayKey(key)) && !off.has(key)) days.push(key);
  }
  // "aaaa-mm-dd" compara como texto na ordem do calendário.
  const elapsed = days.filter((d) => d <= todayDayKey).length;
  return { days, total: days.length, elapsed, remaining: days.length - elapsed };
}

/** Falta por dia: 0 se já bateu; null se ainda falta e não há dias restantes. */
function dailyToGo(remainingCents: number, remainingDays: number): number | null {
  if (remainingCents === 0) return 0;
  if (remainingDays === 0) return null;
  return Math.round(remainingCents / remainingDays);
}

function typeProgress(targetCents: number, doneCents: number, remainingDays: number): GoalTypeProgress {
  const remainingCents = Math.max(0, targetCents - doneCents);
  return { targetCents, doneCents, remainingCents, updatedDailyCents: dailyToGo(remainingCents, remainingDays) };
}

export function goalProgress(input: {
  target: GoalAmounts;
  done: GoalAmounts;
  totalWorkDays: number;
  elapsedWorkDays: number;
  remainingWorkDays: number;
  /** Ajuste manual dos dias de trabalho do mês (substitui o total calculado). */
  workDaysOverride?: number | null;
  /** Meta geral do mês (faturamento total). Sem ela, a soma das metas por tipo. */
  targetTotalCents?: number | null;
}): GoalProgress {
  assertGoalAmounts(input.target, "target");
  assertGoalAmounts(input.done, "done");
  assertNonNegativeInt(input.totalWorkDays, "totalWorkDays");
  assertNonNegativeInt(input.elapsedWorkDays, "elapsedWorkDays");
  assertNonNegativeInt(input.remainingWorkDays, "remainingWorkDays");
  if (input.elapsedWorkDays + input.remainingWorkDays !== input.totalWorkDays) {
    throw new Error("Dias trabalhados + dias restantes devem somar os dias de trabalho do mês");
  }

  const override = input.workDaysOverride ?? null;
  if (override !== null && (!Number.isInteger(override) || override < 1)) {
    throw new Error(`workDaysOverride deve ser um inteiro >= 1 (recebido: ${override})`);
  }
  const total = override ?? input.totalWorkDays;
  const remainingDays = override === null ? input.remainingWorkDays : Math.max(0, override - input.elapsedWorkDays);
  // Com ajuste menor que os dias já trabalhados, o esperado para em 100%.
  const elapsed = Math.min(input.elapsedWorkDays, total);

  if (input.targetTotalCents != null) assertNonNegativeInt(input.targetTotalCents, "targetTotalCents");
  const targetCents = input.targetTotalCents ?? sumOf(input.target);
  const doneCents = sumOf(input.done);
  const expectedToDateCents = total === 0 ? 0 : Math.round((targetCents * elapsed) / total);
  const remainingCents = Math.max(0, targetCents - doneCents);

  return {
    targetCents,
    doneCents,
    percentDone: targetCents === 0 ? 0 : Math.round((doneCents * 100) / targetCents),
    expectedPercent: total === 0 ? 0 : Math.round((elapsed * 100) / total),
    dailyTargetCents: total === 0 ? 0 : Math.round(targetCents / total),
    expectedToDateCents,
    differenceCents: doneCents - expectedToDateCents,
    remainingCents,
    updatedDailyCents: dailyToGo(remainingCents, remainingDays),
    totalWorkDays: total,
    remainingWorkDays: remainingDays,
    byType: {
      service: typeProgress(input.target.serviceCents, input.done.serviceCents, remainingDays),
      extra: typeProgress(input.target.extraCents, input.done.extraCents, remainingDays),
      product: typeProgress(input.target.productCents, input.done.productCents, remainingDays),
    },
  };
}

/** As metas por tipo têm algum valor (senão ficam escondidas). */
export const hasTypeGoals = (a: GoalAmounts): boolean => sumOf(a) > 0;

/** Meta da Unidade: a própria (UnitGoal) ou, sem ela, a soma das metas gerais dos barbeiros. */
export function unitTargetTotal(unitTotalCents: number | null, barberTotals: number[]): number {
  if (unitTotalCents !== null) {
    assertNonNegativeInt(unitTotalCents, "unitTotalCents");
    return unitTotalCents;
  }
  barberTotals.forEach((t, i) => assertNonNegativeInt(t, `barberTotals[${i}]`));
  return barberTotals.reduce((sum, t) => sum + t, 0);
}

/** Meta da Unidade = soma das metas dos barbeiros. */
export function sumGoals(goals: GoalAmounts[]): GoalAmounts {
  const total: GoalAmounts = { serviceCents: 0, extraCents: 0, productCents: 0 };
  for (const [i, g] of goals.entries()) {
    assertGoalAmounts(g, `goals[${i}]`);
    total.serviceCents += g.serviceCents;
    total.extraCents += g.extraCents;
    total.productCents += g.productCents;
  }
  return total;
}
