import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { canDrag, canMove, isSameSlot, needsConfirmation, rescheduleMessage, snapMinute, whenLabel, type MovableBooking, type MoveDayContext } from "./agenda-move";

const H = (h: number, m = 0) => h * 60 + m;
const WORK = [{ start: H(9), end: H(12) }, { start: H(13), end: H(19) }];

const booking: MovableBooking = { id: "b1", barberId: "p", dayKey: "2026-12-17", startMin: H(10), durationMin: 45, status: "SCHEDULED", comandaStatus: null };
const day = (over: Partial<MoveDayContext> = {}): MoveDayContext => ({
  workRanges: WORK,
  closedLabel: "Fechado (segunda)",
  blocks: [],
  bookings: [{ id: "b1", startMin: H(10), endMin: H(10, 45), status: "SCHEDULED", customerName: "Fulano" }],
  moment: { kind: "future" },
  ...over,
});
const owner = { role: "OWNER" as const, barberId: "p" };
const luiz = { role: "BARBER" as const, barberId: "l" };
const move = (startMin: number, over: { day?: Partial<MoveDayContext>; actor?: typeof owner | typeof luiz; booking?: Partial<MovableBooking>; barberId?: string } = {}) =>
  canMove({ booking: { ...booking, ...over.booking }, target: { barberId: over.barberId ?? "p", dayKey: "2026-12-17", startMin }, actor: over.actor ?? owner, day: day(over.day) });

describe("canMove", () => {
  test("horário livre dentro do expediente: pode (o próprio agendamento não conta como conflito)", () => {
    assert.deepEqual(move(H(14)), { ok: true });
    assert.deepEqual(move(H(10, 15)), { ok: true });
  });
  test("conflito com outro cliente, com o nome e o horário", () => {
    const d = { bookings: [...day().bookings, { id: "b2", startMin: H(14), endMin: H(14, 40), status: "SCHEDULED" as const, customerName: "Beltrano Silva" }] };
    assert.deepEqual(move(H(13, 30), { day: d }), { ok: false, reason: "Choca com Beltrano (14:00–14:40)." });
    // "Não veio" e cancelado não ocupam.
    const gone = { bookings: [{ id: "b2", startMin: H(14), endMin: H(14, 40), status: "NO_SHOW" as const, customerName: "Beltrano" }] };
    assert.deepEqual(move(H(14), { day: gone }), { ok: true });
  });
  test("bloqueio, folga, fora do expediente, intervalo e dia fechado", () => {
    assert.deepEqual(move(H(16), { day: { blocks: [{ kind: "BLOCK", reason: "Dentista", barberId: "p", startMin: H(16), endMin: H(17) }] } }), { ok: false, reason: "Bloqueado · Dentista." });
    assert.deepEqual(move(H(16), { day: { blocks: [{ kind: "TIME_OFF", reason: null, barberId: "p", startMin: 0, endMin: 1440 }] } }), { ok: false, reason: "Folga." });
    assert.deepEqual(move(H(18, 30)), { ok: false, reason: "Fora do expediente." });
    assert.deepEqual(move(H(11, 30)), { ok: false, reason: "Fora do expediente." });
    assert.deepEqual(move(H(8)), { ok: false, reason: "Fora do expediente." });
    assert.deepEqual(move(H(10), { day: { workRanges: [] } }), { ok: false, reason: "Fechado (segunda)." });
  });
  test("passo de 15 min e horário que já passou", () => {
    assert.deepEqual(move(H(14, 10)), { ok: false, reason: "Use horários de 15 em 15 min." });
    assert.deepEqual(move(H(14), { day: { moment: { kind: "today", nowMin: H(14, 5) } } }), { ok: false, reason: "Esse horário já passou." });
    assert.deepEqual(move(H(14), { day: { moment: { kind: "past" } } }), { ok: false, reason: "Esse horário já passou." });
  });
  test("barbeiro só move os próprios; dono move todos (inclusive para outra coluna)", () => {
    assert.deepEqual(move(H(14), { actor: luiz }), { ok: false, reason: "Só o dono move agendamento de outro barbeiro." });
    assert.deepEqual(move(H(14), { actor: luiz, booking: { barberId: "l" }, barberId: "l", day: { bookings: [] } }), { ok: true });
    assert.deepEqual(move(H(14), { barberId: "l", day: { bookings: [] } }), { ok: true });
  });
});

describe("canDrag", () => {
  test("comanda finalizada, em atendimento, não veio e cancelado não arrastam", () => {
    assert.equal(canDrag({ ...booking, comandaStatus: "CLOSED", status: "DONE" }, owner).ok, false);
    assert.deepEqual(canDrag({ ...booking, comandaStatus: "CLOSED", status: "DONE" }, owner), { ok: false, reason: "Comanda finalizada: não dá para remarcar." });
    assert.equal(canDrag({ ...booking, comandaStatus: "OPEN", status: "IN_PROGRESS" }, owner).ok, false);
    assert.equal(canDrag({ ...booking, status: "NO_SHOW" }, owner).ok, false);
    assert.equal(canDrag({ ...booking, status: "CANCELLED" }, owner).ok, false);
    assert.equal(canDrag(booking, owner).ok, true);
  });
});

describe("mesmo lugar, confirmação e encaixe no passo", () => {
  test("confirma só ao trocar de barbeiro ou de dia", () => {
    assert.equal(needsConfirmation(booking, { barberId: "p", dayKey: "2026-12-17", startMin: H(15) }), false);
    assert.equal(needsConfirmation(booking, { barberId: "l", dayKey: "2026-12-17", startMin: H(10) }), true);
    assert.equal(needsConfirmation(booking, { barberId: "p", dayKey: "2026-12-18", startMin: H(10) }), true);
    assert.equal(isSameSlot(booking, { barberId: "p", dayKey: "2026-12-17", startMin: H(10) }), true);
  });
  test("snap: arredonda para o passo mais perto e não deixa passar do fim do dia", () => {
    assert.equal(snapMinute(H(14, 7), 45), H(14));
    assert.equal(snapMinute(H(14, 8), 45), H(14, 15));
    assert.equal(snapMinute(-20, 45), 0);
    assert.equal(snapMinute(H(23, 50), 45), H(23, 15)); // termina às 24:00
  });
});

describe("Avisar no WhatsApp", () => {
  test("mensagem com o primeiro nome, o dia curto e o barbeiro", () => {
    assert.equal(
      rescheduleMessage({ customerName: "Fulano de Tal", shopName: "Barbearia PH", barberName: "Luiz", dayKey: "2026-12-17", startMin: H(14, 30), todayKey: "2026-12-14" }),
      "Oi Fulano, seu horário na Barbearia PH mudou para qui 14:30 com o Luiz. Qualquer coisa me chama!",
    );
  });
  test("hoje, amanhã, até 6 dias e depois com a data", () => {
    assert.equal(whenLabel("2026-12-14", H(9), "2026-12-14"), "hoje 09:00");
    assert.equal(whenLabel("2026-12-15", H(9), "2026-12-14"), "amanhã 09:00");
    assert.equal(whenLabel("2026-12-20", H(9), "2026-12-14"), "dom 09:00");
    assert.equal(whenLabel("2026-12-24", H(9), "2026-12-14"), "qui 24/12 09:00");
  });
});
