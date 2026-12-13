import assert from "node:assert/strict";
import { test } from "node:test";
import { cancelSchema, createBookingSchema, formFields, otpCodeSchema, rescheduleSchema } from "./booking";

const valid = {
  requestId: "6f1c2b0e-1d2a-4c3b-8a9d-0e1f2a3b4c5d",
  servico: "svc1",
  barbeiro: "barb1",
  tantoFaz: "1",
  dia: "2026-12-15",
  hora: "16:00",
  nome: "Fulano",
  whatsapp: "(11) 98765-4321",
  lembrar: "on",
};

test("agendar: converte hora em minutos e as caixas em booleano", () => {
  const r = createBookingSchema.parse(valid);
  assert.equal(r.hora, 960);
  assert.equal(r.tantoFaz, true);
  assert.equal(r.lembrar, true);
  assert.equal(r.chave, "");
  const semCaixas = createBookingSchema.parse({ ...valid, tantoFaz: undefined, lembrar: undefined });
  assert.equal(semCaixas.tantoFaz, false);
  assert.equal(semCaixas.lembrar, false);
});

test("agendar: recusa dia, hora, id e requestId inválidos", () => {
  assert.equal(createBookingSchema.safeParse({ ...valid, dia: "2026-02-31" }).success, false);
  assert.equal(createBookingSchema.safeParse({ ...valid, hora: "25:00" }).success, false);
  assert.equal(createBookingSchema.safeParse({ ...valid, servico: "../x" }).success, false);
  assert.equal(createBookingSchema.safeParse({ ...valid, requestId: "abc" }).success, false);
});

test("remarcar, cancelar e código", () => {
  assert.equal(rescheduleSchema.parse({ agendamento: "b1", barbeiro: "x", dia: "2026-12-15", hora: "09:15" }).hora, 555);
  assert.equal(cancelSchema.safeParse({ agendamento: "" }).success, false);
  assert.equal(otpCodeSchema.parse(" 123456 "), "123456");
  assert.equal(otpCodeSchema.safeParse("12345").success, false);
});

test("formFields ignora os campos internos do React e arquivos", () => {
  const fd = new FormData();
  fd.set("nome", "A");
  fd.set("$ACTION_ID_x", "y");
  fd.set("arquivo", new Blob(["x"]));
  assert.deepEqual(formFields(fd), { nome: "A" });
});
