// Acesso do cliente na requisição atual: tokens do aparelho (cookie bb_horarios) + cliente da conta.
// Usado pelas telas e actions públicas da visão do cliente (Agendar, Meus horários).

import { cookies } from "next/headers";
import { DEVICE_BOOKINGS_COOKIE, DEVICE_COOKIE_MAX_AGE, accessFrom, addDeviceToken, type BookingAccess } from "@/server/booking-access";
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
