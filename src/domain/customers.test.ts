import assert from "node:assert/strict";
import { test } from "node:test";
import { daysBetween, isMissing, isNewInMonth, lastVisitLabel, shortDayLabel, visitsLabel, whatsAppMessage } from "./customers";

test("isMissing: 60 dias ou mais desde a última visita; quem nunca veio não é sumido", () => {
  assert.equal(daysBetween("2026-10-13", "2026-12-12"), 60);
  assert.equal(isMissing("2026-10-13", "2026-12-12"), true);
  assert.equal(isMissing("2026-10-14", "2026-12-12"), false);
  assert.equal(isMissing(null, "2026-12-12"), false);
});

test("isNewInMonth: pela primeira visita; sem visita, pelo cadastro", () => {
  assert.equal(isNewInMonth({ firstVisitKey: "2026-12-03", createdKey: "2026-01-01" }, "2026-12"), true);
  assert.equal(isNewInMonth({ firstVisitKey: "2026-11-30", createdKey: "2026-12-01" }, "2026-12"), false);
  assert.equal(isNewInMonth({ firstVisitKey: null, createdKey: "2026-12-01" }, "2026-12"), true);
});

test("textos da lista", () => {
  assert.equal(lastVisitLabel("2026-12-12", "2026-12-12"), "Última visita hoje");
  assert.equal(lastVisitLabel("2026-12-11", "2026-12-12"), "Última visita ontem");
  assert.equal(lastVisitLabel("2026-09-28", "2026-12-12"), "Última visita 28/set");
  assert.equal(lastVisitLabel(null, "2026-12-12"), "Ainda não veio");
  assert.equal(shortDayLabel("2025-12-15", "2026-12-12"), "15/dez/2025");
  assert.equal(visitsLabel(1), "primeira vez");
  assert.equal(visitsLabel(23), "23 visitas");
  assert.equal(visitsLabel(0), "nenhuma visita");
});

test("whatsAppMessage: só o primeiro nome", () => {
  assert.equal(whatsAppMessage("Ana Lima", "Barbearia PH", false), "Oi, Ana! Aqui é da Barbearia PH.");
  assert.match(whatsAppMessage("Bruno Alves", "Barbearia PH", true), /^Oi, Bruno! .*Bora marcar um horário\?$/);
});
