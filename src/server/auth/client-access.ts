// Acesso do cliente na requisição atual: tokens do aparelho (cookie bb_horarios) + cliente da conta.
// Usado pelas telas e actions públicas da visão do cliente (Agendar, Meus horários).

import { cookies } from "next/headers";
import { getDb } from "@/lib/db";
import { DEVICE_BOOKINGS_COOKIE, DEVICE_COOKIE_MAX_AGE, accessFrom, addDeviceToken, hashAccessToken, isAccessToken, newAccessToken, type BookingAccess } from "@/server/booking-access";
import type { PushOwner } from "@/server/push/subscriptions";
import type { WaitlistAccess } from "@/server/waitlist";
import type { BookingActor } from "@/server/notifications";
import { getSession, isStaff } from "./session";

/** Cliente da conta logada (só papel CLIENT com cadastro). Staff agenda como "sem conta". */
export async function accountCustomerId(): Promise<string | null> {
  const session = await getSession();
  return session?.role === "CLIENT" ? session.customerId : null;
}

/** Quem está mexendo no agendamento: a equipe logada na visão do cliente não gera aviso para si mesma. */
export async function bookingActor(): Promise<BookingActor> {
  return isStaff(await getSession()) ? "STAFF" : "CLIENT";
}

export async function currentBookingAccess(): Promise<BookingAccess> {
  const [store, customerId] = await Promise.all([cookies(), accountCustomerId()]);
  return accessFrom(store.get(DEVICE_BOOKINGS_COOKIE)?.value, customerId);
}

/** Guarda o token de um agendamento no cookie do aparelho (só em Server Action ou Route Handler). */
export async function rememberDeviceToken(token: string): Promise<void> {
  const store = await cookies();
  store.set(DEVICE_BOOKINGS_COOKIE, addDeviceToken(store.get(DEVICE_BOOKINGS_COOKIE)?.value, token), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !process.env.BARBERBOARD_DEV_AUTH,
    path: "/",
    maxAge: DEVICE_COOKIE_MAX_AGE,
  });
}

// ─── Chave do aparelho (avisos no celular e lista de espera sem conta) ─────────

/** Cookie com a chave aleatória deste aparelho; o banco guarda só o sha256 (push_subscriptions, waitlist). */
export const DEVICE_KEY_COOKIE = "bb_aparelho";

/** sha256 da chave deste aparelho, ou null se ainda não tem. `create` (só em Server Action) cria a chave. */
export async function deviceKeyHash(options: { create?: boolean } = {}): Promise<string | null> {
  const store = await cookies();
  const current = store.get(DEVICE_KEY_COOKIE)?.value;
  if (isAccessToken(current)) return hashAccessToken(current);
  if (!options.create) return null;
  const key = newAccessToken();
  store.set(DEVICE_KEY_COOKIE, key, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production" && !process.env.BARBERBOARD_DEV_AUTH,
    path: "/",
    maxAge: DEVICE_COOKIE_MAX_AGE,
  });
  return hashAccessToken(key);
}

/**
 * Dono das inscrições de aviso deste pedido: o profile de quem entrou (equipe ou cliente com conta) ou,
 * sem conta, a chave do aparelho. `create` cria a chave se faltar (só em Server Action).
 */
export async function currentPushOwner(options: { create?: boolean } = {}): Promise<PushOwner> {
  const session = await getSession();
  if (session && (await getDb().profile.count({ where: { id: session.userId } })) > 0) {
    return { profileId: session.userId, deviceKeyHash: null };
  }
  return { profileId: null, deviceKeyHash: await deviceKeyHash(options) };
}

/** Quem pede, para a lista de espera: o profile, a chave do aparelho e o cadastro da conta. */
export async function currentWaitlistAccess(): Promise<WaitlistAccess> {
  const [owner, customerId, deviceHash] = await Promise.all([currentPushOwner(), accountCustomerId(), deviceKeyHash()]);
  return { profileId: owner.profileId, deviceKeyHash: deviceHash, customerId };
}
