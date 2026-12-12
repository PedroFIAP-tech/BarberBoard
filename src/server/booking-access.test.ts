import assert from "node:assert/strict";
import { test } from "node:test";
import {
  MAX_DEVICE_TOKENS,
  accessFrom,
  accessWhere,
  addDeviceToken,
  canAccessBooking,
  hashAccessToken,
  isAccessToken,
  newAccessToken,
  parseDeviceTokens,
} from "./booking-access";

test("token novo: 43 caracteres base64url, diferente a cada vez", () => {
  const a = newAccessToken();
  const b = newAccessToken();
  assert.equal(isAccessToken(a), true);
  assert.notEqual(a, b);
  assert.match(hashAccessToken(a), /^[0-9a-f]{64}$/);
  assert.equal(hashAccessToken(a), hashAccessToken(a));
});

test("cookie do aparelho: ignora lixo, não repete e guarda no máximo o limite", () => {
  const t1 = newAccessToken();
  const t2 = newAccessToken();
  assert.deepEqual(parseDeviceTokens(`${t1}.lixo..${t2}.${t1}`), [t1, t2]);
  assert.deepEqual(parseDeviceTokens(undefined), []);
  assert.equal(addDeviceToken(t1, t2), `${t1}.${t2}`);
  assert.equal(addDeviceToken(`${t1}.${t2}`, t1), `${t2}.${t1}`);
  assert.throws(() => addDeviceToken("", "curto"));
  let cookie = "";
  const all = Array.from({ length: MAX_DEVICE_TOKENS + 5 }, () => newAccessToken());
  for (const t of all) cookie = addDeviceToken(cookie, t);
  const kept = parseDeviceTokens(cookie);
  assert.equal(kept.length, MAX_DEVICE_TOKENS);
  assert.deepEqual(kept, all.slice(-MAX_DEVICE_TOKENS));
  assert.ok(cookie.length < 3600);
});

test("acesso: token do aparelho ou conta dona", () => {
  const token = newAccessToken();
  const booking = { customerId: "c1", accessTokenHash: hashAccessToken(token) };
  assert.equal(canAccessBooking(booking, accessFrom(token, null)), true);
  assert.equal(canAccessBooking(booking, accessFrom(newAccessToken(), null)), false);
  assert.equal(canAccessBooking(booking, accessFrom(null, "c1")), true);
  assert.equal(canAccessBooking(booking, accessFrom(null, "c2")), false);
  assert.equal(canAccessBooking({ customerId: "c1", accessTokenHash: null }, accessFrom(token, null)), false);
  assert.deepEqual(accessWhere(accessFrom(null, null)), { id: { in: [] } });
  assert.deepEqual(accessWhere(accessFrom(null, "c1")), { OR: [{ customerId: "c1" }] });
});
