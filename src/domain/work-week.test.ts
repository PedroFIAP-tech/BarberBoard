import assert from "node:assert/strict";
import { test } from "node:test";
import { copyDay, rangesSummary, validateWeek } from "./work-week";

const MORNING = { start: 540, end: 720 };
const AFTERNOON = { start: 780, end: 1140 };

test("validateWeek: erros com o nome do dia", () => {
  assert.deepEqual(validateWeek([{ weekday: 2, ranges: [MORNING, AFTERNOON] }, { weekday: 0, ranges: [] }]), []);
  assert.deepEqual(validateWeek([{ weekday: 3, ranges: [MORNING, { start: 700, end: 800 }] }]), ["Quarta: faixas 1 e 2 se sobrepõem"]);
  assert.deepEqual(validateWeek([{ weekday: 4, ranges: [{ start: 720, end: 540 }] }]), ["Quinta: faixa 1: o início (12:00) precisa ser antes do fim (09:00)"]);
  assert.deepEqual(validateWeek([{ weekday: 2, ranges: [] }, { weekday: 2, ranges: [] }]), ["Terça aparece duas vezes"]);
  assert.deepEqual(validateWeek([{ weekday: 7, ranges: [] }]), ["Dia da semana inválido: 7"]);
});

test("rangesSummary", () => {
  assert.equal(rangesSummary([]), "Fechado");
  assert.equal(rangesSummary([AFTERNOON, MORNING]), "09:00 às 12:00 e 13:00 às 19:00");
  assert.equal(rangesSummary([{ start: 480, end: 600 }, MORNING, AFTERNOON].slice(0, 1)), "08:00 às 10:00");
});

test("copyDay: copia para os dias pedidos sem compartilhar objetos", () => {
  const week = [
    { weekday: 2, ranges: [MORNING, AFTERNOON] },
    { weekday: 3, ranges: [] },
    { weekday: 1, ranges: [] },
  ];
  const copied = copyDay(week, 2, [3, 2]);
  assert.deepEqual(copied[1].ranges, [MORNING, AFTERNOON]);
  assert.notEqual(copied[1].ranges[0], week[0].ranges[0]);
  assert.deepEqual(copied[2].ranges, []);
});
