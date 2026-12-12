import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildAgendaDay, type AgendaBookingInput, type AgendaComanda } from "./agenda-day";

const H = (h: number, m = 0) => h * 60 + m;
const WORK = [{ barberId: "p", ranges: [{ start: H(9), end: H(12) }, { start: H(13), end: H(19) }] }];

const booking = (over: Partial<AgendaBookingInput> & { id: string; startMin: number }): AgendaBookingInput => ({
  barberId: "p",
  endMin: over.startMin + 45,
  status: "SCHEDULED",
  customerName: "Cliente",
  serviceName: "Corte",
  durationMin: 45,
  priceCents: 4000,
  comanda: null,
  ...over,
});

const comanda = (over: Partial<AgendaComanda> = {}): AgendaComanda => ({
  id: "c",
  status: "CLOSED",
  totalCents: 5000,
  paidCents: 5000,
  club: false,
  mainMethod: "PIX",
  ...over,
});

describe("buildAgendaDay", () => {
  test("lista por horário em Manhã e Tarde, com os trechos livres", () => {
    const day = buildAgendaDay({
      bookings: [booking({ id: "b1", startMin: H(9) }), booking({ id: "b2", startMin: H(14), endMin: H(15) })],
      walkIns: [],
      blocks: [{ id: "x", barberId: "p", kind: "BLOCK", startMin: H(16), endMin: H(17), reason: "Dentista" }],
      workRanges: WORK,
      moment: { kind: "future" },
    });
    assert.deepEqual(
      day.sections.map((s) => [s.title, s.rows.map((r) => `${r.type}@${r.startMin}-${"endMin" in r ? r.endMin : ""}`)]),
      [
        ["Manhã", ["booking@540-585", "free@585-720"]],
        ["Tarde", ["free@780-840", "booking@840-900", "free@900-960", "block@960-1020", "free@1020-1140"]],
      ],
    );
    assert.equal(day.current, null, "dia futuro não tem cartão Agora");
  });

  test("hoje: o que já passou não aparece livre (arredonda para o passo) e trecho curto some", () => {
    const day = buildAgendaDay({
      bookings: [booking({ id: "b1", startMin: H(9), endMin: H(11, 50) })],
      walkIns: [],
      blocks: [],
      workRanges: WORK,
      moment: { kind: "today", nowMin: H(13, 7) },
    });
    const free = day.sections.flatMap((s) => s.rows).filter((r) => r.type === "free");
    assert.deepEqual(free.map((r) => [r.startMin, r.endMin]), [[H(13, 15), H(19)]]);
  });

  test("dia passado: sem trechos livres", () => {
    const day = buildAgendaDay({ bookings: [], walkIns: [], blocks: [], workRanges: WORK, moment: { kind: "past" } });
    assert.deepEqual(day.sections, []);
  });

  test("cancelado some; 'não veio' fica, mas não conta nem ocupa", () => {
    const day = buildAgendaDay({
      bookings: [booking({ id: "c", startMin: H(9), status: "CANCELLED" }), booking({ id: "n", startMin: H(10), status: "NO_SHOW" })],
      walkIns: [],
      blocks: [],
      workRanges: WORK,
      moment: { kind: "future" },
    });
    const rows = day.sections.flatMap((s) => s.rows);
    assert.deepEqual(rows.filter((r) => r.type === "booking").map((r) => (r.type === "booking" ? r.id : "")), ["n"]);
    assert.deepEqual(rows.filter((r) => r.type === "free").map((r) => [r.startMin, r.endMin])[0], [H(9), H(12)]);
    assert.equal(day.stats.expected, 0);
  });

  test("topo: atendidos, já entrou e previsto", () => {
    const day = buildAgendaDay({
      bookings: [
        booking({ id: "pago", startMin: H(9), status: "DONE", comanda: comanda({ paidCents: 5000 }) }),
        booking({ id: "clube", startMin: H(10), status: "DONE", comanda: comanda({ totalCents: 0, paidCents: 0, club: true, mainMethod: null }) }),
        booking({ id: "aberta", startMin: H(11), status: "IN_PROGRESS", comanda: comanda({ status: "OPEN", totalCents: 9500, paidCents: 0 }) }),
        booking({ id: "depois", startMin: H(15), priceCents: 8000 }),
        booking({ id: "faltou", startMin: H(16), status: "NO_SHOW", priceCents: 4000 }),
      ],
      walkIns: [{ barberId: "p", startMin: H(17), customerName: null, serviceName: null, comanda: comanda({ paidCents: 4000, totalCents: 4000 }) }],
      blocks: [],
      workRanges: WORK,
      moment: { kind: "today", nowMin: H(11, 10) },
    });
    assert.deepEqual(day.stats, { attended: 3, expected: 5, entrouCents: 9000, previstoCents: 5000 + 0 + 9500 + 8000 + 4000 });
  });

  test("cartão Agora: comanda aberta primeiro; senão o agendamento atual ou o próximo", () => {
    const base = { walkIns: [], blocks: [], workRanges: WORK };
    const open = buildAgendaDay({
      ...base,
      bookings: [booking({ id: "a", startMin: H(9) }), booking({ id: "b", startMin: H(10), status: "IN_PROGRESS", comanda: comanda({ status: "OPEN" }) })],
      moment: { kind: "today", nowMin: H(9, 5) },
    });
    assert.equal(open.current?.label, "Em atendimento");
    assert.equal(open.current?.row.type === "booking" && open.current.row.id, "b");

    const now = buildAgendaDay({ ...base, bookings: [booking({ id: "a", startMin: H(9) }), booking({ id: "b", startMin: H(10) })], moment: { kind: "today", nowMin: H(9, 10) } });
    assert.deepEqual([now.current?.label, now.current?.row.type === "booking" && now.current.row.id], ["Agora", "a"]);

    const next = buildAgendaDay({ ...base, bookings: [booking({ id: "a", startMin: H(9) }), booking({ id: "b", startMin: H(10) })], moment: { kind: "today", nowMin: H(9, 50) } });
    assert.deepEqual([next.current?.label, next.current?.row.type === "booking" && next.current.row.id], ["Próximo", "b"]);

    const none = buildAgendaDay({ ...base, bookings: [booking({ id: "a", startMin: H(9) })], moment: { kind: "today", nowMin: H(18) } });
    assert.equal(none.current, null);
  });

  test("bloqueio da barbearia toda ocupa a agenda de todos", () => {
    const day = buildAgendaDay({
      bookings: [],
      walkIns: [],
      blocks: [{ id: "x", barberId: null, kind: "TIME_OFF", startMin: 0, endMin: 1440, reason: "Natal" }],
      workRanges: WORK,
      moment: { kind: "future" },
    });
    assert.deepEqual(day.sections.flatMap((s) => s.rows).map((r) => r.type), ["block"]);
  });
});
