import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { AgendaBookingInput } from "./agenda-day";
import { assignLanes, blockLabel, bookingSlotsOf, buildGridColumn, closedDayLabel, emptySlotAt, gridWindow, nowLineMin, openGapsOf, unavailableBands } from "./agenda-grid";

const H = (h: number, m = 0) => h * 60 + m;
const WORK = [{ start: H(9), end: H(12) }, { start: H(13), end: H(19) }];

const booking = (over: Partial<AgendaBookingInput> & { id: string; startMin: number }): AgendaBookingInput => ({
  barberId: "p",
  endMin: over.startMin + 45,
  status: "SCHEDULED",
  customerName: "Cliente",
  serviceName: "Corte",
  durationMin: 45,
  priceCents: 5000,
  comanda: null,
  ...over,
});

describe("gridWindow", () => {
  test("horas cheias que cobrem o expediente e os blocos de todas as colunas", () => {
    const window = gridWindow([
      { workRanges: WORK, bookings: [], walkIns: [] },
      { workRanges: [{ start: H(10), end: H(18) }], bookings: [booking({ id: "b", startMin: H(19, 15) })], walkIns: [] },
    ]);
    assert.deepEqual(window, { start: H(9), end: H(20) }); // 19:15 + 45 min termina às 20:00
  });
  test("sem nada: 08:00–20:00; cancelado não estica a janela", () => {
    assert.deepEqual(gridWindow([]), { start: H(8), end: H(20) });
    assert.deepEqual(gridWindow([{ workRanges: WORK, bookings: [booking({ id: "x", startMin: H(21), status: "CANCELLED" })], walkIns: [] }]), { start: H(9), end: H(19) });
  });
});

describe("unavailableBands", () => {
  const window = { start: H(8), end: H(20) };
  test("fora do expediente nas pontas e intervalo entre as faixas, com o motivo escrito", () => {
    const bands = unavailableBands({ workRanges: WORK, closedLabel: "x", blocks: [] }, window);
    assert.deepEqual(
      bands.map((b) => [b.startMin, b.endMin, b.kind, b.label]),
      [
        [H(8), H(9), "off", "Fora do expediente"],
        [H(12), H(13), "break", "Intervalo"],
        [H(19), H(20), "off", "Fora do expediente"],
      ],
    );
  });
  test("dia sem expediente: a janela toda com o motivo do dia", () => {
    const bands = unavailableBands({ workRanges: [], closedLabel: closedDayLabel(1), blocks: [] }, window);
    assert.deepEqual(bands.map((b) => [b.startMin, b.endMin, b.label]), [[H(8), H(20), "Fechado (segunda)"]]);
    assert.equal(closedDayLabel(0), "Não atende neste dia");
  });
  test("bloqueio tem o próprio motivo e tira o texto repetido de fora do expediente", () => {
    const bands = unavailableBands(
      { workRanges: WORK, closedLabel: "x", blocks: [{ id: "k", barberId: "p", kind: "BLOCK", startMin: H(18), endMin: H(20), reason: "Dentista" }] },
      window,
    );
    assert.deepEqual(
      bands.map((b) => [b.startMin, b.endMin, b.label, b.blockId]),
      [
        [H(8), H(9), "Fora do expediente", null],
        [H(12), H(13), "Intervalo", null],
        [H(18), H(20), "Bloqueado · Dentista", "k"],
      ],
    );
  });
  test("motivos de bloqueio e folga", () => {
    assert.equal(blockLabel({ kind: "BLOCK", reason: null, barberId: "p" }), "Bloqueado");
    assert.equal(blockLabel({ kind: "TIME_OFF", reason: "  ", barberId: "p" }), "Folga");
    assert.equal(blockLabel({ kind: "TIME_OFF", reason: null, barberId: null }), "Barbearia fechada");
    assert.equal(blockLabel({ kind: "TIME_OFF", reason: "Férias", barberId: "p" }), "Férias");
  });
});

describe("assignLanes", () => {
  test("sobrepostos lado a lado; o grupo seguinte começa do zero", () => {
    const out = assignLanes([
      { id: "a", startMin: 0, endMin: 60 },
      { id: "b", startMin: 30, endMin: 90 },
      { id: "c", startMin: 60, endMin: 120 },
      { id: "d", startMin: 120, endMin: 150 },
    ]);
    assert.deepEqual(
      out.map((o) => [o.id, o.lane, o.lanes]),
      [
        ["a", 0, 2],
        ["b", 1, 2],
        ["c", 0, 2],
        ["d", 0, 1],
      ],
    );
  });
});

describe("buildGridColumn", () => {
  const window = { start: H(9), end: H(19) };
  test("agendamentos e encaixes posicionados; cancelado some; encaixe sem duração tem 30 min", () => {
    const col = buildGridColumn(
      {
        workRanges: WORK,
        closedLabel: "x",
        blocks: [],
        bookings: [booking({ id: "b1", startMin: H(10) }), booking({ id: "b2", startMin: H(14), status: "CANCELLED" })],
        walkIns: [{ barberId: "p", startMin: H(15), customerName: null, serviceName: null, comanda: { id: "c", status: "OPEN", totalCents: 0, paidCents: 0, club: false, mainMethod: null } }],
      },
      window,
    );
    assert.deepEqual(
      col.events.map((e) => [e.row.type, e.startMin, e.endMin]),
      [
        ["booking", H(10), H(10, 45)],
        ["walkin", H(15), H(15, 30)],
      ],
    );
  });
});

describe("nowLineMin e emptySlotAt", () => {
  const window = { start: H(9), end: H(19) };
  const col = buildGridColumn({ workRanges: WORK, closedLabel: "x", blocks: [], bookings: [booking({ id: "b", startMin: H(10) })], walkIns: [] }, window);
  test("linha do agora só hoje e dentro da janela", () => {
    assert.equal(nowLineMin({ kind: "today", nowMin: H(11) }, window), H(11));
    assert.equal(nowLineMin({ kind: "today", nowMin: H(22) }, window), null);
    assert.equal(nowLineMin({ kind: "future" }, window), null);
  });
  test("vazio tocado vira o início no passo; bloco, intervalo, passado e dia passado não", () => {
    assert.equal(emptySlotAt(col, H(14, 37), { kind: "future" }), H(14, 30));
    assert.equal(emptySlotAt(col, H(10, 20), { kind: "future" }), null);
    assert.equal(emptySlotAt(col, H(12, 10), { kind: "future" }), null);
    assert.equal(emptySlotAt(col, H(9), { kind: "today", nowMin: H(11) }), null);
    assert.equal(emptySlotAt(col, H(11, 5), { kind: "today", nowMin: H(11, 10) }), H(11));
    assert.equal(emptySlotAt(col, H(15), { kind: "past" }), null);
  });
  test("o horário de quem não veio fica livre para tocar", () => {
    const c = buildGridColumn({ workRanges: WORK, closedLabel: "x", blocks: [], bookings: [booking({ id: "n", startMin: H(10), status: "NO_SHOW" })], walkIns: [] }, window);
    assert.equal(emptySlotAt(c, H(10), { kind: "future" }), H(10));
  });
});

describe("bookingSlotsOf e openGapsOf (painel do horário vazio)", () => {
  const input = {
    workRanges: WORK,
    blocks: [{ id: "k", barberId: "p", kind: "BLOCK" as const, startMin: H(16), endMin: H(19), reason: null }],
    bookings: [booking({ id: "b", startMin: H(10) }), booking({ id: "n", startMin: H(13), status: "NO_SHOW" })],
  };
  test("inícios livres para a duração, sem bloqueio nem agendamento ativo; hoje a partir do próximo passo", () => {
    assert.deepEqual(bookingSlotsOf(input, 45, { kind: "future" }).filter((m) => m < H(12)), [H(9), H(9, 15), H(10, 45), H(11), H(11, 15)]);
    assert.deepEqual(bookingSlotsOf(input, 45, { kind: "today", nowMin: H(14, 50) }), [H(15), H(15, 15)]);
    assert.deepEqual(bookingSlotsOf(input, 45, { kind: "past" }), []);
  });
  test("trechos livres para bloquear (não veio não ocupa)", () => {
    assert.deepEqual(openGapsOf(input, { kind: "future" }), [
      { start: H(9), end: H(10) },
      { start: H(10, 45), end: H(12) },
      { start: H(13), end: H(16) },
    ]);
    assert.deepEqual(openGapsOf(input, { kind: "today", nowMin: H(13, 5) }), [{ start: H(13, 15), end: H(16) }]);
  });
});
