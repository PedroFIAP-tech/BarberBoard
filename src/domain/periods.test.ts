import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  changeText,
  comparisonLabel,
  comparisonPeriod,
  comparisonRange,
  daysOf,
  describeWeekdays,
  entrouLabel,
  hasNextPeriod,
  lastDayOfMonth,
  monthName,
  monthsBetween,
  periodFileKey,
  periodFromParams,
  periodLabel,
  periodOf,
  shiftPeriod,
  workDaysExplanation,
} from "./periods";

const TODAY = "2026-12-12"; // sábado

describe("periodOf", () => {
  test("dia, semana (segunda a domingo), mês e ano", () => {
    assert.deepEqual(periodOf("dia", "2026-12-12"), { kind: "dia", start: "2026-12-12", end: "2026-12-12" });
    assert.deepEqual(periodOf("semana", "2026-12-12"), { kind: "semana", start: "2026-12-07", end: "2026-12-13" });
    assert.deepEqual(periodOf("semana", "2026-12-07"), { kind: "semana", start: "2026-12-07", end: "2026-12-13" });
    assert.deepEqual(periodOf("semana", "2026-12-13"), { kind: "semana", start: "2026-12-07", end: "2026-12-13" }); // domingo
    assert.deepEqual(periodOf("mes", "2026-02-10"), { kind: "mes", start: "2026-02-01", end: "2026-02-28" });
    assert.deepEqual(periodOf("mes", "2028-02-10"), { kind: "mes", start: "2028-02-01", end: "2028-02-29" });
    assert.deepEqual(periodOf("ano", "2026-07-01"), { kind: "ano", start: "2026-01-01", end: "2026-12-31" });
  });

  test("rejeita tipo e dia inválidos", () => {
    assert.throws(() => periodOf("mês" as never, TODAY));
    assert.throws(() => periodOf("dia", "2026-02-31"));
  });

  test("semana que atravessa o ano", () => {
    assert.deepEqual(periodOf("semana", "2027-01-01"), { kind: "semana", start: "2026-12-28", end: "2027-01-03" });
  });
});

describe("navegação e comparação", () => {
  test("shiftPeriod anda um período inteiro", () => {
    assert.equal(shiftPeriod(periodOf("dia", "2026-12-01"), -1).start, "2026-11-30");
    assert.equal(shiftPeriod(periodOf("semana", "2026-12-12"), -1).start, "2026-11-30");
    assert.deepEqual(shiftPeriod(periodOf("mes", "2026-03-31"), -1), { kind: "mes", start: "2026-02-01", end: "2026-02-28" });
    assert.equal(shiftPeriod(periodOf("mes", "2026-12-12"), 1).start, "2027-01-01");
    assert.equal(shiftPeriod(periodOf("ano", "2026-12-12"), -1).end, "2025-12-31");
  });

  test("comparação: dia com o mesmo dia da semana anterior; mês com o anterior", () => {
    assert.deepEqual(comparisonPeriod(periodOf("dia", "2026-12-08")), { kind: "dia", start: "2026-12-01", end: "2026-12-01" });
    assert.equal(comparisonPeriod(periodOf("mes", "2026-12-12")).start, "2026-11-01");
    assert.equal(comparisonPeriod(periodOf("ano", "2026-12-12")).start, "2025-01-01");
  });

  test("período em andamento compara com os mesmos dias do anterior", () => {
    assert.deepEqual(comparisonRange(periodOf("mes", TODAY), TODAY), { kind: "mes", start: "2026-11-01", end: "2026-11-12", partial: true });
    assert.deepEqual(comparisonRange(periodOf("mes", "2026-11-05"), TODAY), { kind: "mes", start: "2026-10-01", end: "2026-10-31", partial: false });
    // 31 de março contra fevereiro: até o último dia de fevereiro (comparação inteira).
    assert.deepEqual(comparisonRange(periodOf("mes", "2027-03-31"), "2027-03-31"), { kind: "mes", start: "2027-02-01", end: "2027-02-28", partial: false });
    assert.deepEqual(comparisonRange(periodOf("semana", TODAY), TODAY), { kind: "semana", start: "2026-11-30", end: "2026-12-05", partial: true });
    assert.deepEqual(comparisonRange(periodOf("ano", TODAY), TODAY), { kind: "ano", start: "2025-01-01", end: "2025-12-12", partial: true });
    assert.deepEqual(comparisonRange(periodOf("ano", "2028-02-29"), "2028-02-29"), { kind: "ano", start: "2027-01-01", end: "2027-02-28", partial: true });
    assert.deepEqual(comparisonRange(periodOf("dia", TODAY), TODAY), { kind: "dia", start: "2026-12-05", end: "2026-12-05", partial: false });
  });

  test("não navega para o futuro", () => {
    assert.equal(hasNextPeriod(periodOf("mes", TODAY), TODAY), false);
    assert.equal(hasNextPeriod(periodOf("mes", "2026-11-30"), TODAY), true);
    assert.equal(hasNextPeriod(periodOf("dia", "2026-12-11"), TODAY), true);
    assert.equal(hasNextPeriod(periodOf("semana", TODAY), TODAY), false);
  });

  test("parâmetros da URL: padrão mês de hoje; dia futuro ou inválido vira hoje", () => {
    assert.deepEqual(periodFromParams({}, TODAY), { kind: "mes", start: "2026-12-01", end: "2026-12-31" });
    assert.deepEqual(periodFromParams({ periodo: "dia", data: "2026-12-20" }, TODAY), periodOf("dia", TODAY));
    assert.deepEqual(periodFromParams({ periodo: "semana", data: "lixo" }, TODAY), periodOf("semana", TODAY));
    assert.deepEqual(periodFromParams({ periodo: "ano", data: "2025-03-04" }, TODAY), periodOf("ano", "2025-03-04"));
    assert.deepEqual(periodFromParams({ periodo: ["dia"], data: TODAY }, TODAY), periodOf("mes", TODAY));
  });
});

describe("textos", () => {
  test("rótulos do seletor", () => {
    assert.equal(periodLabel(periodOf("dia", TODAY), TODAY), "Hoje, sáb, 12 de dez");
    assert.equal(periodLabel(periodOf("dia", "2026-12-11"), TODAY), "Sex, 11 de dez");
    assert.equal(periodLabel(periodOf("semana", TODAY), TODAY), "Esta semana, 7 a 13 de dez");
    assert.equal(periodLabel(periodOf("semana", "2026-12-01"), TODAY), "30 de nov a 6 de dez");
    assert.equal(periodLabel(periodOf("semana", "2027-01-01"), TODAY), "28 de dez de 2026 a 3 de jan de 2027");
    assert.equal(periodLabel(periodOf("mes", TODAY), TODAY), "Dezembro de 2026");
    assert.equal(periodLabel(periodOf("ano", TODAY), TODAY), "2026");
  });

  test("legenda do Total e da comparação", () => {
    assert.equal(entrouLabel(periodOf("mes", TODAY), TODAY), "Entrou em dezembro");
    assert.equal(entrouLabel(periodOf("mes", "2025-12-01"), TODAY), "Entrou em dezembro de 2025");
    assert.equal(entrouLabel(periodOf("dia", TODAY), TODAY), "Entrou hoje");
    assert.equal(entrouLabel(periodOf("dia", "2026-12-08"), TODAY), "Entrou em ter, 8 de dez");
    assert.equal(entrouLabel(periodOf("semana", TODAY), TODAY), "Entrou nesta semana");
    assert.equal(entrouLabel(periodOf("ano", TODAY), TODAY), "Entrou em 2026");
    assert.equal(comparisonLabel(periodOf("mes", TODAY), TODAY), "que novembro até o dia 12");
    assert.equal(comparisonLabel(periodOf("mes", "2026-11-03"), TODAY), "que outubro");
    assert.equal(comparisonLabel(periodOf("semana", TODAY), TODAY), "que a semana anterior até sábado");
    assert.equal(comparisonLabel(periodOf("mes", "2026-01-10"), TODAY), "que dezembro de 2025");
    assert.equal(comparisonLabel(periodOf("dia", "2026-12-08"), TODAY), "que a terça passada");
    assert.equal(comparisonLabel(periodOf("dia", TODAY), TODAY), "que o sábado passado");
    assert.equal(comparisonLabel(periodOf("ano", TODAY), TODAY), "que 2025 até 12 de dez");
    assert.equal(comparisonLabel(periodOf("ano", "2025-05-05"), TODAY), "que 2024");
  });

  test("texto da variação", () => {
    assert.equal(changeText(24, "que novembro"), "24% a mais que novembro");
    assert.equal(changeText(-8, "que a semana anterior"), "8% a menos que a semana anterior");
    assert.equal(changeText(0, "que 2025"), "o mesmo que 2025");
    assert.equal(changeText(null, "que 2025"), null);
  });

  test("nome do mês e chave do arquivo", () => {
    assert.equal(monthName("2026-11", TODAY), "novembro");
    assert.equal(monthName("2025-11", TODAY), "novembro de 2025");
    assert.equal(periodFileKey(periodOf("dia", TODAY)), "2026-12-12");
    assert.equal(periodFileKey(periodOf("semana", TODAY)), "semana-2026-12-07");
    assert.equal(periodFileKey(periodOf("mes", TODAY)), "2026-12");
    assert.equal(periodFileKey(periodOf("ano", TODAY)), "2026");
  });
});

describe("dias e meses", () => {
  test("daysOf, monthsBetween e lastDayOfMonth", () => {
    assert.deepEqual(daysOf({ start: "2026-12-30", end: "2027-01-02" }), ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    assert.equal(daysOf(periodOf("ano", TODAY)).length, 365);
    assert.deepEqual(monthsBetween("2026-11", "2027-02"), ["2026-11", "2026-12", "2027-01", "2027-02"]);
    assert.deepEqual(monthsBetween("2026-12", "2026-11"), []);
    assert.equal(lastDayOfMonth("2026-04"), "2026-04-30");
  });

  test("dias da semana em texto", () => {
    assert.equal(describeWeekdays([2, 3, 4, 5, 6]), "Terça a sábado");
    assert.equal(describeWeekdays([6, 0, 2, 3, 4, 5]), "Terça a domingo");
    assert.equal(describeWeekdays([2, 4, 6]), "Terça, quinta e sábado");
    assert.equal(describeWeekdays([5, 6]), "Sexta e sábado");
    assert.equal(describeWeekdays([3]), "Quarta");
    assert.equal(describeWeekdays([]), "Nenhum dia");
    assert.throws(() => describeWeekdays([7]));
  });

  test("explicação dos dias de trabalho (exemplo do canvas)", () => {
    // Dezembro de 2026: 23 dias de terça a sábado; folga no Natal (sexta).
    assert.equal(
      workDaysExplanation({ monthKey: "2026-12", openWeekdays: [2, 3, 4, 5, 6], offDays: ["2026-12-25"], today: TODAY }),
      "Terça a sábado em dezembro (23 dias), menos a folga de 25/12.",
    );
    assert.equal(
      workDaysExplanation({ monthKey: "2026-12", openWeekdays: [2, 3, 4, 5, 6], offDays: ["2026-12-24", "2026-12-31", "2026-12-28"], today: TODAY }),
      "Terça a sábado em dezembro (23 dias), menos as folgas de 24/12 e 31/12.", // 28/12 é segunda: já fechado
    );
    assert.equal(workDaysExplanation({ monthKey: "2026-12", openWeekdays: [], offDays: [] }), "Nenhum dia de atendimento cadastrado nos horários.");
  });
});
