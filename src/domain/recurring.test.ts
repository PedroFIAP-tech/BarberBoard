import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_CATCH_UP_MONTHS, recurringDatesToGenerate, recurringDayInMonth } from "./recurring";

test("recurringDayInMonth: o próprio dia ou o último dia do mês", () => {
  assert.equal(recurringDayInMonth(5, "2026-12"), "2026-12-05");
  assert.equal(recurringDayInMonth(31, "2026-11"), "2026-11-30");
  assert.equal(recurringDayInMonth(31, "2026-12"), "2026-12-31");
  assert.equal(recurringDayInMonth(30, "2027-02"), "2027-02-28");
  assert.equal(recurringDayInMonth(29, "2028-02"), "2028-02-29");
  assert.throws(() => recurringDayInMonth(0, "2026-12"));
  assert.throws(() => recurringDayInMonth(32, "2026-12"));
  assert.throws(() => recurringDayInMonth(5, "2026-13"));
});

test("recurringDatesToGenerate: do início até o mês pedido, sem os meses que já têm", () => {
  const spec = { dayOfMonth: 31, startsOnKey: "2026-09-10" };
  assert.deepEqual(recurringDatesToGenerate(spec, "2026-12"), ["2026-09-30", "2026-10-31", "2026-11-30", "2026-12-31"]);
  assert.deepEqual(recurringDatesToGenerate(spec, "2026-12", ["2026-10", "2026-12"]), ["2026-09-30", "2026-11-30"]);
});

test("recurringDatesToGenerate: o mês do início só entra se o dia não for antes do início", () => {
  assert.deepEqual(recurringDatesToGenerate({ dayOfMonth: 5, startsOnKey: "2026-11-10" }, "2026-12"), ["2026-12-05"]);
  assert.deepEqual(recurringDatesToGenerate({ dayOfMonth: 10, startsOnKey: "2026-11-10" }, "2026-12"), ["2026-11-10", "2026-12-10"]);
  // Começa depois do mês pedido: nada.
  assert.deepEqual(recurringDatesToGenerate({ dayOfMonth: 10, startsOnKey: "2027-01-01" }, "2026-12"), []);
});

test("recurringDatesToGenerate: no máximo MAX_CATCH_UP_MONTHS meses para trás", () => {
  const dates = recurringDatesToGenerate({ dayOfMonth: 1, startsOnKey: "2020-01-01" }, "2026-12");
  assert.equal(dates.length, MAX_CATCH_UP_MONTHS);
  assert.equal(dates.at(-1), "2026-12-01");
  assert.equal(dates[0], "2025-01-01");
});
