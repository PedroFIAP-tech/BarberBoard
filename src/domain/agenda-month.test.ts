import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { AgendaBookingInput, AgendaWalkInInput } from "./agenda-day";
import { closedReason, dayChips, monthDays } from "./agenda-month";

const H = (h: number, m = 0) => h * 60 + m;
const WORK = [{ start: H(9), end: H(12) }, { start: H(13), end: H(19) }];
const booking = (id: string, startMin: number, over: Partial<AgendaBookingInput> = {}): AgendaBookingInput => ({
  id, startMin, barberId: "p", endMin: startMin + 45, status: "SCHEDULED", customerName: "Cliente", serviceName: "Corte", durationMin: 45, priceCents: 5000, comanda: null, ...over,
});
const walkIn = (id: string, startMin: number): AgendaWalkInInput => ({
  barberId: "p", startMin, customerName: null, serviceName: "Corte", comanda: { id, status: "OPEN", totalCents: 5000, paidCents: 0, club: false, mainMethod: null },
});
const idsOf = (r: ReturnType<typeof dayChips>) => r.chips.map((c) => (c.row.type === "booking" ? c.row.id : c.row.comanda.id));

describe("monthDays", () => {
  test("completa as semanas com os dias de fora do mês", () => {
    const days = monthDays("2026-12"); // começa na terça e termina na quinta
    assert.equal(days.length, 35);
    assert.deepEqual(days.slice(0, 3), [{ dayKey: "2026-11-29", inMonth: false }, { dayKey: "2026-11-30", inMonth: false }, { dayKey: "2026-12-01", inMonth: true }]);
    assert.deepEqual(days.slice(-3), [{ dayKey: "2026-12-31", inMonth: true }, { dayKey: "2027-01-01", inMonth: false }, { dayKey: "2027-01-02", inMonth: false }]);
    assert.equal(days.filter((d) => d.inMonth).length, 31);
  });
  test("mês exato de 4 semanas e mês de 6 semanas", () => {
    assert.ok(monthDays("2026-02").length === 28 && monthDays("2026-02").every((d) => d.inMonth));
    assert.equal(monthDays("2026-08").length, 42);
  });
});

describe("dayChips", () => {
  test("junta barbeiros e encaixes em ordem de hora, no máximo 3, e conta o resto", () => {
    const paulo = { bookings: [booking("tarde", H(15)), booking("cedo", H(9))], walkIns: [walkIn("encaixe", H(10))] };
    const luiz = { bookings: [booking("luiz", H(9, 30), { barberId: "l" }), booking("fim", H(18), { barberId: "l" })], walkIns: [] };
    const r = dayChips([paulo, luiz]);
    assert.deepEqual(idsOf(r), ["cedo", "luiz", "encaixe"]);
    assert.equal(r.more, 2);
  });
  test("exatamente 3: sem \"Ver mais\"; dia vazio: nada", () => {
    assert.equal(dayChips([{ bookings: [booking("a", H(9)), booking("b", H(10)), booking("c", H(11))], walkIns: [] }]).more, 0);
    assert.deepEqual(dayChips([{ bookings: [], walkIns: [] }]), { chips: [], more: 0 });
  });
  test("cancelado não aparece nem conta; não veio aparece", () => {
    const r = dayChips([{ bookings: [booking("x", H(9), { status: "CANCELLED" }), booking("faltou", H(10), { status: "NO_SHOW" })], walkIns: [] }]);
    assert.deepEqual(idsOf(r), ["faltou"]);
    assert.equal(r.more, 0);
  });
  test("mesma hora: ordem estável entre atualizações", () => {
    const p = { bookings: [booking("p1", H(9))], walkIns: [] };
    const l = { bookings: [booking("l1", H(9), { barberId: "l" })], walkIns: [] };
    assert.deepEqual(idsOf(dayChips([p, l])), idsOf(dayChips([l, p])));
  });
});

describe("closedReason", () => {
  const closed = { workRanges: [], closedLabel: "Fechado (segunda)", blocks: [] };
  const open = { workRanges: WORK, closedLabel: "x", blocks: [] };
  const off = { ...open, blocks: [{ id: "f", barberId: null, kind: "TIME_OFF" as const, startMin: 0, endMin: 1440, reason: "Natal" }] };
  test("sem expediente, folga da barbearia e aberto se alguém atende", () => {
    assert.equal(closedReason([closed, closed]), "Fechado (segunda)");
    assert.equal(closedReason([off, off]), "Natal");
    assert.equal(closedReason([closed, open]), null);
    assert.equal(closedReason([off, open]), null);
  });
  test("bloqueio de parte do dia não fecha", () => {
    assert.equal(closedReason([{ ...open, blocks: [{ id: "b", barberId: "p", kind: "BLOCK", startMin: H(9), endMin: H(12), reason: null }] }]), null);
  });
});
