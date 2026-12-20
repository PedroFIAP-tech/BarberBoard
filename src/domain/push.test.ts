import assert from "node:assert/strict";
import { test } from "node:test";
import { deviceLabel, firstName, isGoneStatus, pushSlotLabel, pushUiState, staffPushText, type PushSupport } from "./push";

// qui 18/03/2027 15:00 em Brasília = 18:00 UTC
const AT = new Date("2027-03-18T18:00:00Z");

test("texto do aviso: novo agendamento com o primeiro nome, serviço, barbeiro, dia e hora", () => {
  assert.equal(pushSlotLabel(AT), "qui 18/03 às 15:00");
  assert.deepEqual(staffPushText({ kind: "BOOKED", customerName: "João da Silva", serviceName: "Corte", barberName: "Luiz", startsAt: AT }), {
    title: "Novo agendamento",
    body: "João, Corte com Luiz, qui 18/03 às 15:00",
  });
  assert.equal(staffPushText({ kind: "CANCELLED", customerName: "Ana", serviceName: "Barba", barberName: "Paulo", startsAt: AT }).title, "Horário cancelado");
  const moved = staffPushText({ kind: "RESCHEDULED", customerName: "Ana", serviceName: "Corte", barberName: "Luiz", startsAt: AT, from: { barberName: "Paulo", startsAt: new Date("2027-03-17T13:00:00Z") } });
  assert.equal(moved.title, "Horário remarcado");
  assert.equal(moved.body, "Ana, Corte com Luiz, qui 18/03 às 15:00 (era qua 17/03 às 10:00 com Paulo)");
  assert.equal(firstName("  Maria  Clara "), "Maria");
});

test("404 e 410 = inscrição morta; outros erros não", () => {
  assert.equal(isGoneStatus(404), true);
  assert.equal(isGoneStatus(410), true);
  for (const s of [undefined, 400, 413, 429, 500]) assert.equal(isGoneStatus(s), false);
});

test("aparelho pelo User-Agent", () => {
  assert.equal(deviceLabel("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"), "iPhone");
  assert.equal(deviceLabel("Mozilla/5.0 (Linux; Android 15; Pixel)"), "Android");
  assert.equal(deviceLabel("Mozilla/5.0 (Windows NT 10.0)"), "Computador");
  assert.equal(deviceLabel(null), "Computador");
});

test("estado do botão: configuração, iPhone fora da Tela de Início, bloqueado, ligado e desligado", () => {
  const base: PushSupport = { supported: true, ios: false, standalone: false, permission: "default", subscribed: false, configured: true };
  assert.equal(pushUiState({ ...base, configured: false }), "not-configured");
  assert.equal(pushUiState({ ...base, ios: true, supported: false }), "ios-install");
  assert.equal(pushUiState({ ...base, ios: true, standalone: true }), "off");
  assert.equal(pushUiState({ ...base, supported: false }), "unsupported");
  assert.equal(pushUiState({ ...base, permission: "denied" }), "denied");
  assert.equal(pushUiState({ ...base, permission: "granted", subscribed: true }), "on");
  // Inscrito, mas a permissão foi tirada depois: volta a "desligado".
  assert.equal(pushUiState({ ...base, permission: "default", subscribed: true }), "off");
});
