import assert from "node:assert/strict";
import { test } from "node:test";
import { ConsoleOtpSender, NotConfiguredOtpSender, OtpNotConfiguredError, chooseOtpSender, maskPhone } from "./otp-sender";
import { WebhookVerificationError, signWebhook, verifyWebhook } from "./webhook-signature";

const SECRET = `v1,whsec_${Buffer.from("segredo-de-teste-0123456789").toString("base64")}`;
const NOW = new Date("2026-12-12T15:00:00Z");
const TS = String(Math.floor(NOW.getTime() / 1000));
const BODY = JSON.stringify({ user: { phone: "5511900000000" }, sms: { otp: "123456" } });

const headersOf = (h: Record<string, string>) => new Headers(h);
const signed = (over: Partial<{ id: string; ts: string; sig: string }> = {}) => {
  const id = over.id ?? "msg_1";
  const ts = over.ts ?? TS;
  return headersOf({ "webhook-id": id, "webhook-timestamp": ts, "webhook-signature": over.sig ?? `v1,${signWebhook(SECRET, id, ts, BODY)}` });
};

test("assinatura válida passa (inclusive entre várias assinaturas)", () => {
  assert.doesNotThrow(() => verifyWebhook({ secret: SECRET, headers: signed(), body: BODY, now: NOW }));
  const good = signWebhook(SECRET, "msg_1", TS, BODY);
  assert.doesNotThrow(() => verifyWebhook({ secret: SECRET, headers: signed({ sig: `v1,AAAA v1,${good}` }), body: BODY, now: NOW }));
  // Segredo sem o prefixo "v1," também vale.
  assert.doesNotThrow(() => verifyWebhook({ secret: SECRET.slice(3), headers: signed(), body: BODY, now: NOW }));
});

test("recusa corpo alterado, segredo errado, cabeçalho ausente e versão desconhecida", () => {
  const fails = (fn: () => void) => assert.throws(fn, WebhookVerificationError);
  fails(() => verifyWebhook({ secret: SECRET, headers: signed(), body: BODY.replace("123456", "654321"), now: NOW }));
  fails(() => verifyWebhook({ secret: `v1,whsec_${Buffer.from("outro").toString("base64")}`, headers: signed(), body: BODY, now: NOW }));
  fails(() => verifyWebhook({ secret: undefined, headers: signed(), body: BODY, now: NOW }));
  fails(() => verifyWebhook({ secret: SECRET, headers: headersOf({ "webhook-id": "msg_1", "webhook-timestamp": TS }), body: BODY, now: NOW }));
  fails(() => verifyWebhook({ secret: SECRET, headers: signed({ sig: `v2,${signWebhook(SECRET, "msg_1", TS, BODY)}` }), body: BODY, now: NOW }));
  fails(() => verifyWebhook({ secret: SECRET, headers: signed({ ts: "abc" }), body: BODY, now: NOW }));
});

test("recusa horário com mais de 5 minutos de diferença", () => {
  const old = String(Number(TS) - 301);
  const future = String(Number(TS) + 301);
  assert.throws(() => verifyWebhook({ secret: SECRET, headers: signed({ ts: old }), body: BODY, now: NOW }), /fora do horário/);
  assert.throws(() => verifyWebhook({ secret: SECRET, headers: signed({ ts: future }), body: BODY, now: NOW }), /fora do horário/);
  assert.doesNotThrow(() => verifyWebhook({ secret: SECRET, headers: signed({ ts: String(Number(TS) - 299) }), body: BODY, now: NOW }));
});

test("sender: console só em desenvolvimento fora da Vercel", () => {
  assert.equal(chooseOtpSender({ NODE_ENV: "development" }).name, "console");
  assert.equal(chooseOtpSender({}).name, "console");
  assert.equal(chooseOtpSender({ NODE_ENV: "production" }).name, "not-configured");
  assert.equal(chooseOtpSender({ NODE_ENV: "development", VERCEL: "1" }).name, "not-configured");
  assert.equal(chooseOtpSender({ NODE_ENV: "development", VERCEL_ENV: "preview" }).name, "not-configured");
});

test("console loga só os 2 últimos dígitos; não configurado recusa", async () => {
  const lines: string[] = [];
  await new ConsoleOtpSender((l) => lines.push(l)).send("+5511987654321", "123456");
  assert.equal(lines.length, 1);
  assert.match(lines[0], /…21: 123456/);
  assert.doesNotMatch(lines[0], /98765|5511/);
  assert.equal(maskPhone("+5511987654321"), "…21");
  await assert.rejects(new NotConfiguredOtpSender().send(), OtpNotConfiguredError);
});
