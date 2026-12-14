import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { dayLoad, monthWeeks } from "./month-load";

const H = (h: number, m = 0) => h * 60 + m;
const WORK = [{ start: H(9), end: H(12) }, { start: H(13), end: H(19) }]; // 540 min abertos

describe("dayLoad", () => {
  test("ninguém atende (segunda, folga da barbearia) → fechado", () => {
    assert.equal(dayLoad({ barbers: [{ workRanges: [], blocks: [], bookings: [] }], shortestServiceMin: 30 }).level, "fechado");
    assert.equal(dayLoad({ barbers: [{ workRanges: WORK, blocks: [{ start: 0, end: 1440 }], bookings: [] }], shortestServiceMin: 30 }).level, "fechado");
    assert.equal(dayLoad({ barbers: [], shortestServiceMin: 30 }).level, "fechado");
  });
  test("pouco ocupado → com vaga", () => {
    const load = dayLoad({ barbers: [{ workRanges: WORK, blocks: [], bookings: [{ start: H(9), end: H(10) }] }], shortestServiceMin: 30 });
    assert.deepEqual(load, { level: "vaga", openMin: 540, bookedMin: 60 });
  });
  test("70% ou mais dos minutos abertos ocupados → quase cheio", () => {
    // 378 de 540 = 70%
    const load = dayLoad({ barbers: [{ workRanges: WORK, blocks: [], bookings: [{ start: H(9), end: H(12) }, { start: H(13), end: H(16, 18) }] }], shortestServiceMin: 30 });
    assert.equal(load.level, "quase");
    const below = dayLoad({ barbers: [{ workRanges: WORK, blocks: [], bookings: [{ start: H(9), end: H(12) }, { start: H(13), end: H(16, 15) }] }], shortestServiceMin: 30 });
    assert.equal(below.level, "vaga");
  });
  test("não cabe o serviço mais curto → lotado, mesmo com minutos soltos", () => {
    // Sobram trechos de 15 min; o serviço mais curto tem 30.
    const bookings = [
      { start: H(9), end: H(11, 45) },
      { start: H(13), end: H(18, 45) },
    ];
    assert.equal(dayLoad({ barbers: [{ workRanges: WORK, blocks: [], bookings }], shortestServiceMin: 30 }).level, "lotado");
    assert.equal(dayLoad({ barbers: [{ workRanges: WORK, blocks: [], bookings }], shortestServiceMin: 15 }).level, "quase");
  });
  test("bloqueio sai dos minutos abertos; soma dos barbeiros; hoje ignora o que já passou", () => {
    const busy = { workRanges: WORK, blocks: [], bookings: [{ start: H(9), end: H(12) }, { start: H(13), end: H(19) }] };
    const free = { workRanges: WORK, blocks: [{ start: H(13), end: H(19) }], bookings: [] };
    const both = dayLoad({ barbers: [busy, free], shortestServiceMin: 30 });
    assert.deepEqual(both, { level: "quase", openMin: 720, bookedMin: 540 }); // 75%
    assert.equal(dayLoad({ barbers: [free], shortestServiceMin: 30, notBeforeMin: H(12) }).level, "lotado");
  });
});

describe("monthWeeks", () => {
  test("dezembro de 2026 começa na terça e tem 5 semanas de domingo a sábado", () => {
    const weeks = monthWeeks("2026-12");
    assert.equal(weeks.length, 5);
    assert.deepEqual(weeks[0], [null, null, "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
    assert.deepEqual(weeks[4], ["2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", null, null]);
  });
  test("fevereiro de 2026 começa no domingo: 4 semanas cheias", () => {
    const weeks = monthWeeks("2026-02");
    assert.equal(weeks.length, 4);
    assert.ok(weeks.every((w) => w.every((d) => d !== null)));
  });
});
