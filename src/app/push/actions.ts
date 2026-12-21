"use server";

// Avisos no celular: ligar, desligar e conferir a inscrição DESTE aparelho. Serve para a equipe (profile)
// e para o cliente com conta (profile) ou sem conta (chave do aparelho, cookie bb_aparelho).

import { headers } from "next/headers";
import { deviceLabel } from "@/domain/push";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { currentPushOwner } from "@/server/auth/client-access";
import { vapidPublicKey } from "@/server/push/sender";
import { PushSubscriptionError, hasPushSubscription, parseSubscription, removePushSubscription, savePushSubscription } from "@/server/push/subscriptions";

export type PushActionResult = { ok: true } | { ok: false; error: string };

/** Chave pública VAPID (null = push não configurado) e se este endpoint está inscrito para quem pede. */
export async function pushStatusAction(endpoint: string | null): Promise<{ publicKey: string | null; registered: boolean }> {
  const publicKey = vapidPublicKey();
  if (!publicKey || !endpoint) return { publicKey, registered: false };
  try {
    return { publicKey, registered: await hasPushSubscription(getDb(), await currentPushOwner(), endpoint) };
  } catch (error) {
    logActionError("push", "status", error);
    return { publicKey, registered: false };
  }
}

export async function subscribePushAction(subscription: unknown): Promise<PushActionResult> {
  if (!vapidPublicKey()) return { ok: false, error: "Os avisos no celular ainda não foram configurados." };
  try {
    const sub = parseSubscription(subscription, deviceLabel((await headers()).get("user-agent")));
    await savePushSubscription(getDb(), await currentPushOwner({ create: true }), sub);
    return { ok: true };
  } catch (error) {
    if (error instanceof PushSubscriptionError) return { ok: false, error: error.message };
    logActionError("push", "inscrever", error);
    return { ok: false, error: "Não deu para ligar os avisos agora. Tente de novo." };
  }
}

export async function unsubscribePushAction(endpoint: string): Promise<PushActionResult> {
  try {
    await removePushSubscription(getDb(), endpoint);
    return { ok: true };
  } catch (error) {
    logActionError("push", "desligar", error);
    return { ok: false, error: "Não deu para desligar agora. Tente de novo." };
  }
}
