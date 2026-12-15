// Navegação do barbeiro com o que depende do banco: os contadores (comandas abertas na aba Comandas,
// visitas a classificar no "Mais"), as notificações (sininho) e quem está logado (menu lateral do desktop). Desenha a barra de
// baixo (celular) e o menu lateral (desktop) com os mesmos dados. Renderizada dentro de <Suspense> no layout; o fallback é
// BarberNavFallback, sem contador e sem destaque.

import { connection } from "next/server";
import { NotificationCenter, TopBell } from "@/components/notifications/notification-center";
import type { NotificationFeed } from "@/domain/notifications";
import { hasOwnerAccess, roleLabel } from "@/domain/roles";
import { getDb } from "@/lib/db";
import { getSession, isStaff } from "@/server/auth/session";
import { pendingBadgeCount } from "@/server/classify";
import { openComandasCount } from "@/server/comandas";
import { getNotificationFeed } from "@/server/notifications";
import { BottomNav, BottomNavView, type NavBadges } from "./bottom-nav";
import { SideNav, SideNavView, type NavUser } from "./side-nav";

async function navData(): Promise<{ badges?: NavBadges; user: NavUser | null; feed: NotificationFeed }> {
  await connection();
  const session = await getSession();
  if (!isStaff(session)) return { user: null, feed: { unread: 0, items: [] } };
  const db = getDb();
  // Comandas abertas: o barbeiro conta as dele; dono e administrador contam todas.
  const barberIds = hasOwnerAccess(session.role) ? null : session.barberId ? [session.barberId] : [];
  const [pending, open, feed] = await Promise.all([
    pendingBadgeCount(db),
    openComandasCount(db, { barberIds }),
    getNotificationFeed(db, session.userId, new Date()),
  ]);
  const badges: NavBadges = {};
  if (open) badges["/b/comandas"] = open;
  if (pending) badges["/b/mais"] = pending;
  return {
    badges: Object.keys(badges).length ? badges : undefined,
    user: { name: session.name ?? "Equipe", role: roleLabel(session.role) },
    feed,
  };
}

export async function BarberNav() {
  const { badges, user, feed } = await navData();
  return (
    <NotificationCenter feed={feed}>
      <TopBell />
      <BottomNav area="barbeiro" badges={badges} />
      <SideNav badges={badges} user={user} />
    </NotificationCenter>
  );
}

export function BarberNavFallback() {
  return (
    <>
      <TopBell />
      <BottomNavView area="barbeiro" pathname={null} />
      <SideNavView pathname={null} />
    </>
  );
}
