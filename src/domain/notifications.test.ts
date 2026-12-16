import assert from "node:assert/strict";
import { test } from "node:test";
import { initialNotifications, markReadLocally, notificationText, receiveFeed, receivedLabel, recipientsOf, type NotificationItem, type RecipientProfile } from "./notifications";

const PROFILES: RecipientProfile[] = [
  { id: "paulo", role: "OWNER", barberId: "b-paulo" },
  { id: "luiz", role: "BARBER", barberId: "b-luiz" },
  { id: "ze", role: "BARBER", barberId: "b-ze" },
  { id: "admin", role: "ADMIN", barberId: null },
  { id: "cliente", role: "CLIENT", barberId: null },
  { id: "sem-barbeiro", role: "BARBER", barberId: null },
];

test("quem recebe: o barbeiro do horário, o dono e o administrador, uma vez cada", () => {
  assert.deepEqual(recipientsOf(PROFILES, ["b-luiz"]), ["paulo", "luiz", "admin"]);
  assert.deepEqual(recipientsOf(PROFILES, ["b-paulo"]), ["paulo", "admin"]);
  // Remarcou trocando de barbeiro: o de antes também fica sabendo.
  assert.deepEqual(recipientsOf(PROFILES, ["b-ze", "b-luiz"]), ["paulo", "luiz", "ze", "admin"]);
});

const at = (iso: string) => new Date(iso);

test("textos: agendou, remarcou (mesmo e outro barbeiro) e cancelou", () => {
  const base = { customerName: "João", serviceName: "Corte", slot: { barberName: "Paulo", startsAt: at("2025-12-18T18:00:00Z") } };
  assert.equal(notificationText({ ...base, kind: "BOOKED" }), "João reservou Corte com Paulo para qui 18/12, 15:00");
  assert.equal(notificationText({ ...base, kind: "CANCELLED" }), "João cancelou Corte com Paulo de qui 18/12, 15:00");
  const from = { barberName: "Paulo", startsAt: at("2025-12-17T13:00:00Z") };
  assert.equal(notificationText({ ...base, kind: "RESCHEDULED", from }), "João remarcou Corte com Paulo de qua 17/12, 10:00 para qui 18/12, 15:00");
  assert.equal(
    notificationText({ ...base, kind: "RESCHEDULED", from: { ...from, barberName: "Luiz" } }),
    "João remarcou Corte de qua 17/12, 10:00 com Luiz para qui 18/12, 15:00 com Paulo",
  );
});

test("hora do aviso no dia de Brasília", () => {
  const now = at("2025-12-18T02:00:00Z"); // 23:00 do dia 17
  assert.equal(receivedLabel(at("2025-12-17T17:32:00Z"), now), "hoje 14:32");
  assert.equal(receivedLabel(at("2025-12-17T01:05:00Z"), now), "ontem 22:05");
  assert.equal(receivedLabel(at("2025-12-12T12:10:00Z"), now), "12/12 09:10");
});

const item = (id: string, read = false): NotificationItem => ({ id, title: "t", text: id, when: "hoje 10:00", createdAt: "2025-12-17T13:00:00.000Z", read, dayKey: "2025-12-18", barberId: "b" });

test("aviso no canto: só o que chega depois de abrir e ainda não foi lido", () => {
  const start = initialNotifications({ unread: 1, items: [item("a")] });
  assert.equal(start.alert, null);
  assert.equal(receiveFeed(start, { unread: 1, items: [item("a")] }).alert, null);

  const two = receiveFeed(start, { unread: 3, items: [item("c"), item("b"), item("a")] });
  assert.deepEqual([two.alert?.item.id, two.alert?.count], ["c", 2]);
  // Nada novo na leitura seguinte: o aviso continua até fechar; lido em outro aparelho, some.
  assert.equal(receiveFeed(two, two.feed).alert?.item.id, "c");
  assert.equal(receiveFeed(two, { unread: 2, items: [item("c", true), item("b"), item("a")] }).alert, null);
  assert.equal(receiveFeed(start, { unread: 1, items: [item("d", true), item("a")] }).alert, null);
});

test("marcar como lida na tela: uma, de novo a mesma, e todas (o contador inclui as que não aparecem)", () => {
  const state = receiveFeed(initialNotifications({ unread: 40, items: [item("a")] }), { unread: 41, items: [item("b"), item("a")] });
  const one = markReadLocally(state, "b");
  assert.deepEqual([one.feed.unread, one.alert, one.feed.items[0].read], [40, null, true]);
  assert.equal(markReadLocally(one, "b").feed.unread, 40);
  const all = markReadLocally(state, null);
  assert.deepEqual([all.feed.unread, all.feed.items.every((i) => i.read), all.alert], [0, true, null]);
});
