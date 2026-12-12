import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  anyBarberSlots,
  attendedMinutes,
  freeGaps,
  freeSlots,
  fromMinutes,
  openMinutes,
  pickBarberAt,
  toMinutes,
  validateWorkRanges,
  type MinuteRange,
} from "./availability";

const r = (start: string, end: string): MinuteRange => ({ start: toMinutes(start), end: toMinutes(end) });
const times = (slots: number[]) => slots.map(fromMinutes);

// Dia típico: 09:00–12:00 e 13:00–19:00 (almoço 12:00–13:00).
const dia = [r("09:00", "12:00"), r("13:00", "19:00")];

describe("toMinutes / fromMinutes", () => {
  test("ida e volta", () => {
    assert.equal(toMinutes("09:15"), 555);
    assert.equal(fromMinutes(555), "09:15");
    assert.equal(toMinutes("00:00"), 0);
    assert.equal(toMinutes("24:00"), 1440);
    assert.equal(fromMinutes(1440), "24:00");
    assert.equal(fromMinutes(0), "00:00");
  });

  test("formato inválido → erro", () => {
    for (const bad of ["9:15", "09:60", "25:00", "24:01", "0915", "09h15", ""]) {
      assert.throws(() => toMinutes(bad), /Horário inválido/, bad);
    }
    assert.throws(() => fromMinutes(-1), /inteiro/);
    assert.throws(() => fromMinutes(1441), /inteiro/);
    assert.throws(() => fromMinutes(10.5), /inteiro/);
  });
});

describe("validateWorkRanges", () => {
  test("faixas válidas (encostadas não se sobrepõem)", () => {
    assert.deepEqual(validateWorkRanges(dia), []);
    assert.deepEqual(validateWorkRanges([r("09:00", "12:00"), r("12:00", "18:00")]), []);
    assert.deepEqual(validateWorkRanges([]), []);
  });

  test("fora do dia, início >= fim e sobreposição", () => {
    assert.deepEqual(validateWorkRanges([{ start: -10, end: 60 }]), ["Faixa 1: horário fora do dia (00:00 a 24:00)"]);
    assert.deepEqual(validateWorkRanges([{ start: 600, end: 1500 }]), ["Faixa 1: horário fora do dia (00:00 a 24:00)"]);
    assert.deepEqual(validateWorkRanges([r("12:00", "09:00")]), ["Faixa 1: o início (12:00) precisa ser antes do fim (09:00)"]);
    assert.deepEqual(validateWorkRanges([r("12:00", "12:00")]), ["Faixa 1: o início (12:00) precisa ser antes do fim (12:00)"]);
    assert.deepEqual(validateWorkRanges([r("13:00", "18:00"), r("09:00", "13:30")]), ["Faixas 1 e 2 se sobrepõem"]);
  });
});

describe("freeSlots", () => {
  test("faixa 09:00–12:00 com serviço de 60 min: último início 11:00", () => {
    const slots = freeSlots({ workRanges: [r("09:00", "12:00")], busy: [], durationMin: 60 });
    assert.deepEqual(times(slots), ["09:00", "09:15", "09:30", "09:45", "10:00", "10:15", "10:30", "10:45", "11:00"]);
  });

  test("não atravessa o almoço", () => {
    const slots = times(freeSlots({ workRanges: dia, busy: [], durationMin: 60 }));
    assert.ok(slots.includes("11:00"));
    assert.ok(!slots.includes("11:15"));
    assert.ok(!slots.includes("12:30"));
    assert.equal(slots[slots.indexOf("11:00") + 1], "13:00");
    assert.equal(slots[slots.length - 1], "18:00");
  });

  test("ocupados desordenados e sobrepostos", () => {
    const slots = freeSlots({
      workRanges: [r("09:00", "12:00")],
      busy: [r("10:30", "11:00"), r("09:30", "10:00"), r("09:45", "10:15")],
      durationMin: 30,
    });
    // livre: 09:00–09:30, 10:15–10:30 (curto demais para 30 min) e 11:00–12:00
    assert.deepEqual(times(slots), ["09:00", "11:00", "11:15", "11:30"]);
  });

  test("ocupado encostado no início ou no fim não bloqueia", () => {
    const slots = freeSlots({ workRanges: [r("09:00", "11:00")], busy: [r("10:00", "11:00")], durationMin: 60 });
    assert.deepEqual(times(slots), ["09:00"]);
  });

  test("notBeforeMin descarta os inícios anteriores (hoje)", () => {
    const slots = freeSlots({ workRanges: [r("09:00", "12:00")], busy: [], durationMin: 60, notBeforeMin: toMinutes("10:07") });
    assert.deepEqual(times(slots), ["10:15", "10:30", "10:45", "11:00"]);
    const exato = freeSlots({ workRanges: [r("09:00", "12:00")], busy: [], durationMin: 60, notBeforeMin: toMinutes("10:30") });
    assert.deepEqual(times(exato), ["10:30", "10:45", "11:00"]);
  });

  test("inícios alinhados ao passo desde a meia-noite, mesmo com faixa quebrada", () => {
    const slots = freeSlots({ workRanges: [r("09:10", "10:30")], busy: [], durationMin: 30, stepMin: 20 });
    // múltiplos de 20 min: 09:20, 09:40, 10:00
    assert.deepEqual(times(slots), ["09:20", "09:40", "10:00"]);
  });

  test("ocupado que termina fora do passo", () => {
    const slots = freeSlots({ workRanges: [r("09:00", "11:00")], busy: [r("09:00", "09:50")], durationMin: 30 });
    assert.deepEqual(times(slots), ["10:00", "10:15", "10:30"]);
  });

  test("sem lugar: lista vazia", () => {
    assert.deepEqual(freeSlots({ workRanges: [r("09:00", "09:30")], busy: [], durationMin: 45 }), []);
    assert.deepEqual(freeSlots({ workRanges: [], busy: [], durationMin: 30 }), []);
    assert.deepEqual(freeSlots({ workRanges: dia, busy: [r("08:00", "20:00")], durationMin: 15 }), []);
  });

  test("entradas inválidas → erro", () => {
    assert.throws(() => freeSlots({ workRanges: dia, busy: [], durationMin: 0 }), /durationMin/);
    assert.throws(() => freeSlots({ workRanges: dia, busy: [], durationMin: 30, stepMin: 0 }), /stepMin/);
    assert.throws(() => freeSlots({ workRanges: dia, busy: [], durationMin: 30, notBeforeMin: -5 }), /notBeforeMin/);
    assert.throws(() => freeSlots({ workRanges: [r("12:00", "09:00")], busy: [], durationMin: 30 }), /Faixas de trabalho inválidas/);
    assert.throws(() => freeSlots({ workRanges: dia, busy: [{ start: 700, end: 600 }], durationMin: 30 }), /termina antes de começar/);
  });
});

describe("anyBarberSlots / pickBarberAt", () => {
  const perBarber = [
    { barberId: "barbeiro-b", slots: [600, 615, 660] },
    { barberId: "barbeiro-a", slots: [540, 600, 660] },
  ];

  test("união dos inícios, barbeiros na ordem recebida", () => {
    assert.deepEqual(anyBarberSlots(perBarber), [
      { start: 540, barberIds: ["barbeiro-a"] },
      { start: 600, barberIds: ["barbeiro-b", "barbeiro-a"] },
      { start: 615, barberIds: ["barbeiro-b"] },
      { start: 660, barberIds: ["barbeiro-b", "barbeiro-a"] },
    ]);
    assert.deepEqual(anyBarberSlots([]), []);
  });

  test("primeiro barbeiro livre no início", () => {
    assert.equal(pickBarberAt(perBarber, 600), "barbeiro-b");
    assert.equal(pickBarberAt(perBarber, 540), "barbeiro-a");
    assert.equal(pickBarberAt(perBarber, 555), null);
  });
});

describe("freeGaps", () => {
  test("trechos livres dentro das faixas", () => {
    const gaps = freeGaps(dia, [r("09:00", "10:00"), r("11:30", "13:30"), r("15:00", "16:00"), r("15:30", "16:30")]);
    assert.deepEqual(gaps, [r("10:00", "11:30"), r("13:30", "15:00"), r("16:30", "19:00")]);
  });

  test("sem ocupados: as próprias faixas, em ordem", () => {
    assert.deepEqual(freeGaps([r("13:00", "19:00"), r("09:00", "12:00")], []), dia);
  });

  test("tudo ocupado: nenhum trecho vazio", () => {
    assert.deepEqual(freeGaps(dia, [r("09:00", "12:00"), r("13:00", "19:00")]), []);
  });
});

describe("openMinutes / attendedMinutes", () => {
  test("agenda aberta = faixas menos bloqueios, sem contar duas vezes", () => {
    assert.equal(openMinutes(dia, []), 540);
    // bloqueios sobrepostos e um que pega o almoço (só conta o que está dentro das faixas)
    assert.equal(openMinutes(dia, [r("09:00", "10:00"), r("09:30", "10:30"), r("11:30", "13:30")]), 540 - 90 - 60);
    assert.equal(openMinutes(dia, [r("00:00", "24:00")]), 0);
  });

  test("minutos atendidos dentro das faixas", () => {
    assert.equal(attendedMinutes(dia, []), 0);
    // 09:00–10:00 e 09:30–10:30 se sobrepõem: 90 min; 11:45–12:15: só 15 min dentro da faixa
    assert.equal(attendedMinutes(dia, [r("09:00", "10:00"), r("09:30", "10:30"), r("11:45", "12:15")]), 105);
    assert.equal(attendedMinutes(dia, [r("08:00", "09:00"), r("19:00", "20:00")]), 0);
  });
});
