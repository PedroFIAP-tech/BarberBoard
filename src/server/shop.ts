// Leituras públicas da barbearia (visão do cliente): nome, endereço e serviços que dá para agendar.

import type { PrismaClient } from "@/generated/prisma/client";

export type ShopService = { id: string; name: string; priceCents: number; durationMin: number; category: "MAIN" | "EXTRA" | "COMBO" };
export type ShopView = { name: string; address: string | null; services: ShopService[] };

/** Serviços ativos com duração (sem duração o app não sabe quanto tempo reservar). */
export async function getShopView(db: PrismaClient): Promise<ShopView> {
  const [settings, services] = await Promise.all([
    db.shopSettings.findUnique({ where: { id: 1 } }),
    db.service.findMany({
      where: { active: true, durationMin: { not: null } },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, defaultPriceCents: true, durationMin: true, category: true },
    }),
  ]);
  return {
    name: settings?.name ?? "Barbearia PH",
    address: settings?.address ?? null,
    services: services.map((s) => ({ id: s.id, name: s.name, priceCents: s.defaultPriceCents, durationMin: s.durationMin!, category: s.category })),
  };
}
