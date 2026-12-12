// Verificação da assinatura Standard Webhooks (usada pelos Auth Hooks do Supabase).
//
// Headers: webhook-id, webhook-timestamp (segundos) e webhook-signature ("v1,<base64>", podendo vir
// várias separadas por espaço). Segredo no formato do painel do Supabase: "v1,whsec_<base64>".
// Assinatura = base64(HMAC-SHA256(segredo decodificado, `${id}.${timestamp}.${corpo}`)).

import { createHmac, timingSafeEqual } from "node:crypto";

/** Diferença máxima entre o relógio do Supabase e o nosso (contra reenvio de requisição antiga). */
export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

export class WebhookVerificationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WebhookVerificationError";
  }
}

/** "v1,whsec_<base64>" (ou "whsec_<base64>") → bytes da chave. */
export function decodeWebhookSecret(secret: string): Buffer {
  const raw = secret.trim().replace(/^v1,/, "").replace(/^whsec_/, "");
  const key = Buffer.from(raw, "base64");
  if (raw.length === 0 || key.length === 0) throw new WebhookVerificationError("segredo do hook inválido");
  return key;
}

export function signWebhook(secret: string, id: string, timestamp: string, body: string): string {
  return createHmac("sha256", decodeWebhookSecret(secret)).update(`${id}.${timestamp}.${body}`).digest("base64");
}

type HeaderSource = { get(name: string): string | null };

/** Lança WebhookVerificationError se a assinatura ou o horário não baterem. */
export function verifyWebhook({
  secret,
  headers,
  body,
  now = new Date(),
}: {
  secret: string | undefined;
  headers: HeaderSource;
  body: string;
  now?: Date;
}): void {
  if (!secret) throw new WebhookVerificationError("segredo do hook não configurado");
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const signatures = headers.get("webhook-signature");
  if (!id || !timestamp || !signatures) throw new WebhookVerificationError("cabeçalhos do webhook ausentes");
  if (!/^\d{1,12}$/.test(timestamp)) throw new WebhookVerificationError("horário do webhook inválido");
  const age = Math.abs(Math.floor(now.getTime() / 1000) - Number(timestamp));
  if (age > WEBHOOK_TOLERANCE_SECONDS) throw new WebhookVerificationError("webhook fora do horário permitido");

  const expected = Buffer.from(signWebhook(secret, id, timestamp, body), "base64");
  const ok = signatures
    .split(" ")
    .map((s) => s.trim())
    .filter((s) => s.startsWith("v1,"))
    .some((s) => {
      const given = Buffer.from(s.slice(3), "base64");
      return given.length === expected.length && timingSafeEqual(given, expected);
    });
  if (!ok) throw new WebhookVerificationError("assinatura do webhook inválida");
}
