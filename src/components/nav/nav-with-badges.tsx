// Navegação do barbeiro com o que depende do banco: os contadores (visitas a classificar acendem o
// "Mais") e quem está logado (menu lateral do desktop). Desenha a barra de baixo (celular) e o menu
// lateral (desktop) com os mesmos dados. Renderizada dentro de <Suspense> no layout; o fallback é
// BarberNavFallback, sem contador e sem destaque.

import { connection } from "next/server";
import { roleLabel } from "@/domain/roles";
import { getDb } from "@/lib/db";
import { getSession, isStaff } from "@/server/auth/session";
import { pendingBadgeCount } from "@/server/classify";
import { BottomNav, BottomNavView, type NavBadges } from "./bottom-nav";
import { SideNav, SideNavView, type NavUser } from "./side-nav";

async function navData(): Promise<{ badges?: NavBadges; user: NavUser | null }> {
  await connection();
  const session = await getSession();
  if (!isStaff(session)) return { user: null };
  const pending = await pendingBadgeCount(getDb());
  return {
    badges: pending ? { "/b/mais": pending } : undefined,
    user: { name: session.name ?? "Equipe", role: roleLabel(session.role) },
  };
}

export async function BarberNav() {
  const { badges, user } = await navData();
  return (
    <>
      <BottomNav area="barbeiro" badges={badges} />
      <SideNav badges={badges} user={user} />
    </>
  );
}

export function BarberNavFallback() {
  return (
    <>
      <BottomNavView area="barbeiro" pathname={null} />
      <SideNavView pathname={null} />
    </>
  );
}
