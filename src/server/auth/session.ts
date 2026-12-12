// Sessão e autorização. A autorização de verdade é feita aqui, no servidor: toda página e toda
// Server Action do barbeiro chama requireStaff() ou requireOwner(); as policies de RLS são só a
// segunda barreira (ver docs/ARQUITETURA.md, 5.1).

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/lib/db";
import { DEV_SESSION_COOKIE, devAuthEnabled, isUuid } from "./dev-auth";
import { supabaseUserId } from "./supabase";

export type Role = "CLIENT" | "BARBER" | "OWNER";

export type Session = {
  userId: string;
  role: Role;
  barberId: string | null;
  customerId: string | null;
  /** Nome para "logado como ..." (barbeiro ou cliente). */
  name: string | null;
};

async function currentUserId(): Promise<string | null> {
  if (devAuthEnabled()) {
    const value = (await cookies()).get(DEV_SESSION_COOKIE)?.value;
    return isUuid(value) ? value : null;
  }
  return supabaseUserId();
}

/** Sessão da requisição atual (uma consulta por requisição). Usuário sem perfil = CLIENT sem cliente. */
export const getSession = cache(async (): Promise<Session | null> => {
  const userId = await currentUserId();
  if (!userId) return null;
  const profile = await getDb().profile.findUnique({
    where: { id: userId },
    select: { role: true, barberId: true, customerId: true, barber: { select: { name: true } }, customer: { select: { name: true } } },
  });
  if (!profile) return { userId, role: "CLIENT", barberId: null, customerId: null, name: null };
  return {
    userId,
    role: profile.role,
    barberId: profile.barberId,
    customerId: profile.customerId,
    name: profile.barber?.name ?? profile.customer?.name ?? null,
  };
});

export const isStaff = (s: Session | null): s is Session => s?.role === "BARBER" || s?.role === "OWNER";

/** Barbeiro ou dono; senão vai para /entrar. Use no topo de toda página e action de /b. */
export async function requireStaff(): Promise<Session> {
  const session = await getSession();
  if (!isStaff(session)) redirect("/entrar?area=barbeiro");
  return session;
}

/** Só o dono (configurações: catálogo, taxas, horários, metas, clube, despesas). */
export async function requireOwner(): Promise<Session> {
  const session = await requireStaff();
  if (session.role !== "OWNER") redirect("/b/mais?sem-permissao=1");
  return session;
}
