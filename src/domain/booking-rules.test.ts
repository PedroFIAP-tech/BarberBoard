import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BOOKING_STATUS_LABELS,
  bookingDayKeys,
  canChangeBooking,
  formatRanges,
  formatWeekdays,
  isWithinHorizon,
  openStatusLabel,
  parseHourParam,
  resolveSlotBarber,
  shopOpenStatus,
  slotPeriods,
  splitBookings,
  unionRanges,
} from "./booking-rules";

const H = (h: number, m = 0) => h * 60 + m;
const WORK = [{ start: H(9), end: H(12) }, { start: H(13), end: H(19) }];

test("unionRanges junta as faixas dos barbeiros", () => {
  assert.deepEqual(unionRanges([{ start: H(13), end: H(19) }, { start: H(9), end: H(12) }, { start: H(10), end: H(14) }, { start: 5, end: 5 }]), [
    { start: H(9), end: H(19) },
  ]);
  assert.deepEqual(unionRanges([{ start: H(9), end: H(12) }, { start: H(12), end: H(13) }]), [{ start: H(9), end: H(13) }]);
});

test("formatRanges e formatWeekdays", () => {
  assert.equal(formatRanges(WORK), "09:00–12:00 e 13:00–19:00");
  assert.equal(formatRanges([]), "Fechado");
  assert.equal(formatRanges([{ start: 0, end: H(1) }, { start: H(2), end: H(3) }, { start: H(4), end: H(5) }]), "00:00–01:00, 02:00–03:00 e 04:00–05:00");
  assert.equal(formatWeekdays([2, 3, 4, 5, 6]), "ter a sáb");
  assert.equal(formatWeekdays([6, 0, 5]), "sex a dom");
  assert.equal(formatWeekdays([2, 4]), "ter e qui");
  assert.equal(formatWeekdays([3]), "qua");
  assert.equal(formatWeekdays([]), "sem horários");
});

// 2026-12-15 é terça; 2026-12-14, segunda.
const week = (fromKey: string, n: number, rangesFor: (i: number) => typeof WORK) =>
  Array.from({ length: n }, (_, i) => ({ dayKey: bookingDayKeys(fromKey, n)[i], ranges: rangesFor(i) }));

test("aberto agora: até o fim da faixa atual", () => {
  const days = week("2026-12-15", 8, () => WORK);
  const s = shopOpenStatus(days, H(10));
  assert.deepEqual(s, { open: true, untilMin: H(12) });
  assert.deepEqual(openStatusLabel(s), { title: "Aberto agora", detail: "até 12:00" });
  assert.deepEqual(openStatusLabel(shopOpenStatus(days, H(15))), { title: "Aberto agora", detail: "até 19:00" });
});

test("fechado agora: abre hoje, amanhã ou no próximo dia de atendimento", () => {
  const days = week("2026-12-15", 8, () => WORK);
  assert.deepEqual(openStatusLabel(shopOpenStatus(days, H(12, 30))), { title: "Fechado agora", detail: "abre hoje 13:00" });
  assert.deepEqual(openStatusLabel(shopOpenStatus(days, H(19))), { title: "Fechado agora", detail: "abre amanhã 09:00" });
  // Sábado 19:00 → domingo e segunda fechados → abre terça.
  const fromSat = week("2026-12-19", 8, (i) => (i === 1 || i === 2 ? [] : WORK));
  assert.deepEqual(openStatusLabel(shopOpenStatus(fromSat, H(19, 30))), { title: "Fechado agora", detail: "abre ter 09:00" });
  // Segunda (fechado o dia todo) de manhã → abre amanhã.
  const fromMon = week("2026-12-14", 8, (i) => (i === 0 || i === 6 ? [] : WORK));
  assert.deepEqual(openStatusLabel(shopOpenStatus(fromMon, H(8))), { title: "Fechado agora", detail: "abre amanhã 09:00" });
  assert.deepEqual(openStatusLabel(shopOpenStatus(week("2026-12-14", 3, () => []), H(8))), { title: "Fechado agora", detail: null });
});

test("faixa de dias do agendar", () => {
  const keys = bookingDayKeys("2026-12-30", 4);
  assert.deepEqual(keys, ["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
  assert.equal(isWithinHorizon("2027-01-02", "2026-12-30", 4), true);
  assert.equal(isWithinHorizon("2027-01-03", "2026-12-30", 4), false);
  assert.equal(isWithinHorizon("2026-12-29", "2026-12-30", 4), false);
  assert.equal(bookingDayKeys("2026-12-30", 0).length, 1);
});

test("slotPeriods agrupa manhã, tarde e noite e omite período vazio", () => {
  assert.deepEqual(slotPeriods([H(16), H(9), H(18, 15), H(11, 45)]), [
    { label: "Manhã", slots: [H(9), H(11, 45)] },
    { label: "Tarde", slots: [H(16)] },
    { label: "Noite", slots: [H(18, 15)] },
  ]);
  assert.deepEqual(slotPeriods([H(14)]).map((p) => p.label), ["Tarde"]);
  assert.deepEqual(slotPeriods([]), []);
});

test("parseHourParam", () => {
  assert.equal(parseHourParam("16:00"), 960);
  assert.equal(parseHourParam("09:15"), 555);
  assert.equal(parseHourParam("24:00"), null);
  assert.equal(parseHourParam("9:00"), null);
  assert.equal(parseHourParam("10:60"), null);
  assert.equal(parseHourParam(undefined), null);
  assert.equal(parseHourParam(["10:00"]), null);
});

test("resolveSlotBarber: escolhido, preferido do Tanto faz ou o próximo livre", () => {
  const per = [
    { barberId: "luiz", slots: [H(9), H(10)] },
    { barberId: "paulo", slots: [H(10), H(11)] },
  ];
  assert.equal(resolveSlotBarber(per, H(10), { anyBarber: false, preferredBarberId: "paulo" }), "paulo");
  assert.equal(resolveSlotBarber(per, H(9), { anyBarber: false, preferredBarberId: "paulo" }), null);
  assert.equal(resolveSlotBarber(per, H(10), { anyBarber: true, preferredBarberId: "paulo" }), "paulo");
  assert.equal(resolveSlotBarber(per, H(9), { anyBarber: true, preferredBarberId: "paulo" }), "luiz");
  assert.equal(resolveSlotBarber(per, H(11), { anyBarber: true, preferredBarberId: null }), "paulo");
  assert.equal(resolveSlotBarber(per, H(15), { anyBarber: true, preferredBarberId: null }), null);
});

test("canChangeBooking: só marcado e antes do início", () => {
  const now = new Date("2026-12-15T15:00:00Z");
  const later = new Date("2026-12-15T16:00:00Z");
  assert.equal(canChangeBooking({ status: "SCHEDULED", startsAt: later }, now), true);
  assert.equal(canChangeBooking({ status: "SCHEDULED", startsAt: now }, now), false);
  assert.equal(canChangeBooking({ status: "CANCELLED", startsAt: later }, now), false);
  assert.equal(canChangeBooking({ status: "IN_PROGRESS", startsAt: later }, now), false);
});

test("splitBookings: próximos em ordem e anteriores do mais recente", () => {
  const now = new Date("2026-12-15T15:00:00Z");
  const b = (id: string, status: keyof typeof BOOKING_STATUS_LABELS, start: string, minutes = 45) => ({
    id,
    status,
    startsAt: new Date(start),
    endsAt: new Date(new Date(start).getTime() + minutes * 60_000),
  });
  const list = [
    b("futuro2", "SCHEDULED", "2026-12-20T13:00:00Z"),
    b("futuro1", "SCHEDULED", "2026-12-16T13:00:00Z"),
    b("agora", "IN_PROGRESS", "2026-12-15T14:30:00Z"),
    b("cancelado", "CANCELLED", "2026-12-18T13:00:00Z"),
    b("passado", "DONE", "2026-12-01T13:00:00Z"),
    b("esquecido", "SCHEDULED", "2026-12-10T13:00:00Z"),
  ];
  const { upcoming, previous } = splitBookings(list, now);
  assert.deepEqual(upcoming.map((x) => x.id), ["agora", "futuro1", "futuro2"]);
  assert.deepEqual(previous.map((x) => x.id), ["cancelado", "esquecido", "passado"]);
  assert.equal(BOOKING_STATUS_LABELS.NO_SHOW, "Não compareceu");
});
