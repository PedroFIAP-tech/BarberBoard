import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { goalProgress, hasTypeGoals, sumGoals, unitTargetTotal, workDays } from "./goals";

const TER_A_SAB = [2, 3, 4, 5, 6];

describe("workDays", () => {
  test("canvas: dezembro de 2026, terça a sábado, folga no Natal, hoje 15/12", () => {
    const w = workDays({ monthKey: "2026-12", openWeekdays: TER_A_SAB, offDays: ["2026-12-25"], todayDayKey: "2026-12-15" });
    assert.equal(w.total, 22);
    assert.equal(w.elapsed, 11);
    assert.equal(w.remaining, 11);
    assert.equal(w.days[0], "2026-12-01"); // 01/12/2026 é terça
    assert.equal(w.days.at(-1), "2026-12-31");
    assert.ok(!w.days.includes("2026-12-25"));
    assert.ok(!w.days.includes("2026-12-06")); // domingo
    assert.ok(!w.days.includes("2026-12-07")); // segunda
  });

  test("hoje fechado (segunda) não muda a conta; hoje aberto conta como trabalhado", () => {
    const seg = workDays({ monthKey: "2026-12", openWeekdays: TER_A_SAB, offDays: [], todayDayKey: "2026-12-07" });
    assert.equal(seg.elapsed, 5);
    const ter = workDays({ monthKey: "2026-12", openWeekdays: TER_A_SAB, offDays: [], todayDayKey: "2026-12-08" });
    assert.equal(ter.elapsed, 6);
    assert.equal(ter.total, 23);
  });

  test("mês passado: nada restante; mês futuro: nada trabalhado", () => {
    const passado = workDays({ monthKey: "2026-11", openWeekdays: TER_A_SAB, offDays: [], todayDayKey: "2026-12-15" });
    assert.equal(passado.remaining, 0);
    assert.equal(passado.elapsed, passado.total);
    const futuro = workDays({ monthKey: "2027-01", openWeekdays: TER_A_SAB, offDays: [], todayDayKey: "2026-12-15" });
    assert.equal(futuro.elapsed, 0);
    assert.equal(futuro.remaining, futuro.total);
  });

  test("fevereiro bissexto e folga de outro mês ignorada", () => {
    const w = workDays({ monthKey: "2028-02", openWeekdays: [0, 1, 2, 3, 4, 5, 6], offDays: ["2028-03-01"], todayDayKey: "2028-01-01" });
    assert.equal(w.total, 29);
  });

  test("sem dia aberto: zero dias", () => {
    assert.deepEqual(workDays({ monthKey: "2026-12", openWeekdays: [], offDays: [], todayDayKey: "2026-12-15" }), {
      days: [],
      total: 0,
      elapsed: 0,
      remaining: 0,
    });
  });

  test("entradas inválidas", () => {
    const base = { monthKey: "2026-12", openWeekdays: TER_A_SAB, offDays: [], todayDayKey: "2026-12-15" };
    assert.throws(() => workDays({ ...base, monthKey: "2026-13" }), /monthKey/);
    assert.throws(() => workDays({ ...base, openWeekdays: [7] }), /Dia da semana/);
    assert.throws(() => workDays({ ...base, offDays: ["25/12/2026"] }), /Folga/);
    assert.throws(() => workDays({ ...base, todayDayKey: "2026-12-32" }), /todayDayKey/);
  });
});

describe("goalProgress", () => {
  const canvas = {
    target: { serviceCents: 300000, extraCents: 30000, productCents: 20000 },
    done: { serviceCents: 142000, extraCents: 15000, productCents: 7000 },
    totalWorkDays: 22,
    elapsedWorkDays: 11,
    remainingWorkDays: 11,
  };

  test("canvas: meta 3.500, feito 1.640, 22 dias, 11 trabalhados", () => {
    const p = goalProgress(canvas);
    assert.equal(p.targetCents, 350000);
    assert.equal(p.doneCents, 164000);
    assert.equal(p.dailyTargetCents, 15909);
    assert.equal(p.expectedToDateCents, 175000);
    assert.equal(p.differenceCents, -11000);
    assert.equal(p.percentDone, 47);
    assert.equal(p.expectedPercent, 50);
    assert.equal(p.remainingCents, 186000);
    assert.equal(p.updatedDailyCents, 16909); // R$ 169
    assert.deepEqual(p.byType.service, { targetCents: 300000, doneCents: 142000, remainingCents: 158000, updatedDailyCents: 14364 }); // R$ 144
    assert.equal(p.byType.extra.updatedDailyCents, 1364); // R$ 14
    assert.equal(p.byType.product.updatedDailyCents, 1182); // R$ 12
  });

  test("esperado até hoje não arredonda a diária antes", () => {
    const p = goalProgress({ ...canvas, elapsedWorkDays: 7, remainingWorkDays: 15 });
    // 350.000 × 7 / 22 = 111.363,6 → 111.364 (com a diária arredondada daria 15.909 × 7 = 111.363)
    assert.equal(p.expectedToDateCents, 111364);
  });

  test("ajuste manual dos dias: total = ajuste, restantes = ajuste − trabalhados", () => {
    const p = goalProgress({ ...canvas, workDaysOverride: 20 });
    assert.equal(p.totalWorkDays, 20);
    assert.equal(p.remainingWorkDays, 9);
    assert.equal(p.dailyTargetCents, 17500);
    assert.equal(p.expectedPercent, 55);
    assert.equal(p.updatedDailyCents, Math.round(186000 / 9));

    const menor = goalProgress({ ...canvas, workDaysOverride: 10 });
    assert.equal(menor.remainingWorkDays, 0);
    assert.equal(menor.expectedPercent, 100);
    assert.equal(menor.expectedToDateCents, 350000);
    assert.equal(menor.updatedDailyCents, null);
  });

  test("fim do mês: sem dias restantes, falta por dia null; meta batida = 0", () => {
    const fim = goalProgress({ ...canvas, elapsedWorkDays: 22, remainingWorkDays: 0 });
    assert.equal(fim.updatedDailyCents, null);
    assert.equal(fim.byType.service.updatedDailyCents, null);

    const batida = goalProgress({
      ...canvas,
      done: { serviceCents: 310000, extraCents: 30000, productCents: 5000 },
      elapsedWorkDays: 22,
      remainingWorkDays: 0,
    });
    assert.equal(batida.remainingCents, 5000); // falta só produto (serviço passou, mas não compensa)
    assert.equal(batida.byType.service.remainingCents, 0);
    assert.equal(batida.byType.service.updatedDailyCents, 0);
    assert.equal(batida.byType.extra.updatedDailyCents, 0);
    assert.equal(batida.byType.product.updatedDailyCents, null);

    const tudo = goalProgress({ ...canvas, done: { serviceCents: 400000, extraCents: 0, productCents: 0 } });
    assert.equal(tudo.remainingCents, 0);
    assert.equal(tudo.updatedDailyCents, 0);
    assert.equal(tudo.percentDone, 114);
  });

  test("meta zero e mês sem dias de trabalho: zeros, sem divisão por zero", () => {
    const p = goalProgress({
      target: { serviceCents: 0, extraCents: 0, productCents: 0 },
      done: { serviceCents: 0, extraCents: 0, productCents: 0 },
      totalWorkDays: 0,
      elapsedWorkDays: 0,
      remainingWorkDays: 0,
    });
    assert.equal(p.percentDone, 0);
    assert.equal(p.expectedPercent, 0);
    assert.equal(p.dailyTargetCents, 0);
    assert.equal(p.expectedToDateCents, 0);
    assert.equal(p.updatedDailyCents, 0);
  });

  test("entradas inválidas", () => {
    assert.throws(() => goalProgress({ ...canvas, target: { ...canvas.target, extraCents: -1 } }), /target.extraCents/);
    assert.throws(() => goalProgress({ ...canvas, done: { ...canvas.done, serviceCents: 1.5 } }), /done.serviceCents/);
    assert.throws(() => goalProgress({ ...canvas, remainingWorkDays: 10 }), /devem somar/);
    assert.throws(() => goalProgress({ ...canvas, workDaysOverride: 0 }), /workDaysOverride/);
  });
});

describe("sumGoals", () => {
  test("meta da Unidade = soma das metas dos barbeiros", () => {
    assert.deepEqual(
      sumGoals([
        { serviceCents: 200000, extraCents: 20000, productCents: 15000 },
        { serviceCents: 100000, extraCents: 10000, productCents: 5000 },
      ]),
      { serviceCents: 300000, extraCents: 30000, productCents: 20000 },
    );
    assert.deepEqual(sumGoals([]), { serviceCents: 0, extraCents: 0, productCents: 0 });
    assert.throws(() => sumGoals([{ serviceCents: -1, extraCents: 0, productCents: 0 }]), /goals\[0\]/);
  });
});

describe("meta geral", () => {
  const ZERO = { serviceCents: 0, extraCents: 0, productCents: 0 };
  test("a geral manda no acompanhamento, mesmo sem meta por tipo", () => {
    const p = goalProgress({
      target: ZERO,
      done: { serviceCents: 300_000, extraCents: 20_000, productCents: 10_000 },
      totalWorkDays: 22,
      elapsedWorkDays: 11,
      remainingWorkDays: 11,
      targetTotalCents: 660_000,
    });
    assert.equal(p.targetCents, 660_000);
    assert.equal(p.doneCents, 330_000);
    assert.equal(p.percentDone, 50);
    assert.equal(p.dailyTargetCents, 30_000);
    assert.equal(p.expectedToDateCents, 330_000);
    assert.equal(p.differenceCents, 0);
    assert.equal(p.updatedDailyCents, 30_000);
    assert.equal(hasTypeGoals(ZERO), false);
  });

  test("com meta por tipo menor que a geral, o total ainda é a geral", () => {
    const p = goalProgress({ target: { serviceCents: 100, extraCents: 0, productCents: 0 }, done: ZERO, totalWorkDays: 2, elapsedWorkDays: 1, remainingWorkDays: 1, targetTotalCents: 1000 });
    assert.equal(p.targetCents, 1000);
    assert.equal(p.byType.service.targetCents, 100);
    assert.equal(hasTypeGoals({ serviceCents: 100, extraCents: 0, productCents: 0 }), true);
  });

  test("sem a geral (metas antigas), vale a soma dos tipos", () => {
    const p = goalProgress({ target: { serviceCents: 100, extraCents: 50, productCents: 0 }, done: ZERO, totalWorkDays: 1, elapsedWorkDays: 1, remainingWorkDays: 0 });
    assert.equal(p.targetCents, 150);
  });

  test("Unidade: a própria ou a soma das gerais dos barbeiros", () => {
    assert.equal(unitTargetTotal(900_000, [500_000, 350_000]), 900_000);
    assert.equal(unitTargetTotal(null, [500_000, 350_000]), 850_000);
    assert.equal(unitTargetTotal(null, []), 0);
    assert.throws(() => unitTargetTotal(-1, []));
  });
});
