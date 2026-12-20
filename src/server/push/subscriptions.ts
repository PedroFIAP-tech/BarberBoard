// Inscrições de push: ligar e desligar os avisos de um aparelho. O dono da inscrição é o profile
// (equipe, cliente com conta) ou a chave do aparelho (cliente sem conta). Inscrever de novo o mesmo
// endpoint atualiza a linha (ex.: o cliente criou conta, ou outro usuário entrou no mesmo aparelho).

import type { PrismaClient } from "@/generated/prisma/client";

export type PushOwner = { profileId: string | null; deviceKeyHash: string | null };

export type SubscriptionInput = { endpoint: string; p256dh: string; auth: string; device: string | null };

export class PushSubscriptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PushSubscriptionError";
  }
}

const B64URL = /^[A-Za-z0-9_-]+={0,2}$/;

/** Confere o formato do que o navegador mandou (endpoint https e chaves em base64url). */
export function parseSubscription(raw: unknown, device: string | null): SubscriptionInput {
  const r = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = typeof r?.endpoint === "string" ? r.endpoint : "";
  const p256dh = typeof r?.keys?.p256dh === "string" ? r.keys.p256dh : "";
  const auth = typeof r?.keys?.auth === "string" ? r.keys.auth : "";
  let ok = endpoint.length <= 2000 && p256dh.length <= 200 && auth.length <= 100;
  try {
    ok &&= new URL(endpoint).protocol === "https:";
  } catch {
    ok = false;
  }
  if (!ok || !B64URL.test(p256dh) || !B64URL.test(auth)) throw new PushSubscriptionError("Inscrição de aviso inválida. Tente de novo.");
  return { endpoint, p256dh, auth, device: device?.slice(0, 40) ?? null };
}

export async function savePushSubscription(db: PrismaClient, owner: PushOwner, sub: SubscriptionInput): Promise<void> {
  if (!owner.profileId && !owner.deviceKeyHash) throw new PushSubscriptionError("Aparelho não identificado. Atualize a tela.");
  const data = { profileId: owner.profileId, deviceKeyHash: owner.deviceKeyHash, p256dh: sub.p256dh, auth: sub.auth, device: sub.device, lastError: null, lastErrorAt: null };
  await db.pushSubscription.upsert({ where: { endpoint: sub.endpoint }, create: { endpoint: sub.endpoint, ...data }, update: data });
}

/** Desliga os avisos deste aparelho (o endpoint é segredo do navegador). */
export async function removePushSubscription(db: PrismaClient, endpoint: string): Promise<void> {
  if (typeof endpoint !== "string" || endpoint.length > 2000) return;
  await db.pushSubscription.deleteMany({ where: { endpoint } });
}

/** Este aparelho (endpoint) está inscrito para este dono? */
export async function hasPushSubscription(db: PrismaClient, owner: PushOwner, endpoint: string | null): Promise<boolean> {
  if (!endpoint || endpoint.length > 2000) return false;
  const or = [
    ...(owner.profileId ? [{ profileId: owner.profileId }] : []),
    ...(owner.deviceKeyHash ? [{ deviceKeyHash: owner.deviceKeyHash }] : []),
  ];
  if (or.length === 0) return false;
  return (await db.pushSubscription.count({ where: { endpoint, OR: or } })) > 0;
}
