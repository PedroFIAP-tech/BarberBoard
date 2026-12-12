// Barra do barbeiro com contadores que dependem do banco (visitas a classificar acendem o "Mais").
// Renderizada dentro de <Suspense> no layout; o fallback é a barra sem contador.

import { connection } from "next/server";
import { getDb } from "@/lib/db";
import { pendingBadgeCount } from "@/server/classify";
import { BottomNav, type NavBadges } from "./bottom-nav";

async function badges(): Promise<NavBadges | undefined> {
  await connection();
  const pending = await pendingBadgeCount(getDb());
  return pending ? { "/b/mais": pending } : undefined;
}

export async function BarberBottomNav() {
  return <BottomNav area="barbeiro" badges={await badges()} />;
}
