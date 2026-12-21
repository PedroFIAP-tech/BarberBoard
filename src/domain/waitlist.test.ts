import assert from "node:assert/strict";
import { test } from "node:test";
import {
  candidatesFor,
  clientStatusText,
  isExpired,
  offerDeadline,
  offerModeFor,
  openingPushText,
  planOffer,
  queueOrder,
  queuePositions,
  type FitEntry,
} from "./waitlist";

const NOW = new Date("2027-03-16T15:00:00Z"); // ter 12:00 em Brasília
const at = (min: number) => new Date(NOW.getTime() + min * 60_000);
const entry = (id: string, joinedMin: number, over: Partial<FitEntry> = {}): FitEntry => ({ id, joinedAt: at(joinedMin), status: "WAITING", barberId: null, durationMin: 45, ...over });

test("fila: só os ativos, na ordem em que entraram (empate pelo id)", () => {
  const list = [entry("c", -10), entry("a", -30), entry("b", -30), entry("x", -60, { status: "LEFT" }), entry("d", -5, { status: "OFFERED" })];
  assert.deepEqual(queueOrder(list).map((e) => e.id), ["a", "b", "c", "d"]);
  assert.deepEqual([...queuePositions(list)], [["a", 1], ["b", 2], ["c", 3], ["d", 4]]);
});

test("quem cabe no horário: aguardando, mesmo barbeiro ou qualquer um, serviço que cabe", () => {
  const list = [
    entry("luiz", -50, { barberId: "L" }),
    entry("paulo", -40, { barberId: "P" }),
    entry("longo", -30, { durationMin: 90 }),
    entry("qualquer", -20),
    entry("ja-com-vez", -60, { status: "OFFERED" }),
  ];
  const fits = (d: number) => d <= 60; // o buraco tem 60 min
  assert.deepEqual(candidatesFor(list, { barberId: "L", startsAt: at(180) }, fits).map((e) => e.id), ["luiz", "qualquer"]);
});

test("vez de 30 min para o 1º (fila); menos de 60 min para o horário: sem fila, todos podem aceitar", () => {
  const cands = [entry("a", -30), entry("b", -20)];
  const queue = planOffer(cands, { barberId: "L", startsAt: at(120) }, NOW)!;
  assert.equal(queue.mode, "QUEUE");
  assert.deepEqual(queue.offered.map((e) => e.id), ["a"]);
  assert.equal(queue.deadline.getTime(), at(30).getTime());
  const quick = planOffer(cands, { barberId: "L", startsAt: at(59) }, NOW)!;
  assert.equal(quick.mode, "FIRST");
  assert.deepEqual(quick.offered.map((e) => e.id), ["a", "b"]);
  assert.equal(quick.deadline.getTime(), at(59).getTime());
  // Exatamente 60 min ainda é fila.
  assert.equal(offerModeFor(at(60), NOW), "QUEUE");
  // Horário que já começou ou ninguém que caiba: nada a oferecer.
  assert.equal(planOffer(cands, { barberId: "L", startsAt: at(0) }, NOW), null);
  assert.equal(planOffer([], { barberId: "L", startsAt: at(120) }, NOW), null);
  // O prazo nunca passa do início do horário.
  assert.equal(offerDeadline("QUEUE", at(70), at(50)).getTime(), at(70).getTime());
  assert.equal(isExpired(at(30), at(30)), true);
  assert.equal(isExpired(at(30), at(29)), false);
});

test("textos do cliente e do aviso", () => {
  assert.equal(clientStatusText({ position: 2, status: "WAITING", mode: null, deadline: null, offeredPosition: 1 }, NOW), "Você é o 2º da fila — aguardando o 1º responder.");
  assert.equal(clientStatusText({ position: 1, status: "OFFERED", mode: "QUEUE", deadline: at(30), offeredPosition: 1 }, NOW), "Sua vez! Você tem 30 min para aceitar.");
  assert.match(clientStatusText({ position: 3, status: "WAITING", mode: null, deadline: null, offeredPosition: null }, NOW), /^Você é o 3º da fila\. Avisamos/);
  assert.match(clientStatusText({ position: 2, status: "OFFERED", mode: "FIRST", deadline: at(40), offeredPosition: 1 }, NOW), /primeiro que aceitar leva/);
  assert.deepEqual(openingPushText({ slot: "qui 18/12 às 15:00", mode: "QUEUE", role: "offered" }), {
    title: "Sua vez na lista de espera",
    body: "Liberou horário qui 18/12 às 15:00. Você tem 30 min para aceitar.",
  });
  assert.equal(
    openingPushText({ slot: "qui 18/12 às 15:00", mode: "QUEUE", role: "waiting", position: 2, offeredPosition: 1 }).body,
    "Liberou horário qui 18/12 às 15:00. Você é o 2º da fila: aguardando o 1º responder.",
  );
});
