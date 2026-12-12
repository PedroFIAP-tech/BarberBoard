// Leituras públicas da barbearia (visão do cliente): nome, endereço, serviços que dá para agendar,
// horários da semana, "aberto agora", barbeiros e o plano do clube. Nada de dado de cliente aqui.

import type { PrismaClient } from "@/generated/prisma/client";
import { freeGaps, type MinuteRange } from "@/domain/availability";
import { WEEK_ORDER, WEEKDAY_LONG, formatRanges, formatWeekdays, openStatusLabel, shopOpenStatus, unionRanges, type OpenDay } from "@/domain/booking-rules";
import { dayBoundsBR, shiftDayKey, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";

export type ShopService = { id: string; name: string; priceCents: number; durationMin: number; category: "MAIN" | "EXTRA" | "COMBO" };
export type ShopView = {
  name: string;
  address: string | null;
  /** WhatsApp em E.164 ("+5511943266755") ou null. */
  whatsapp: string | null;
  /** Instagram sem o "@" ou null. */
  instagram: string | null;
  services: ShopService[];
};

/** Serviços ativos com duração (sem duração o app não sabe quanto tempo reservar). */
export async function getShopView(db: PrismaClient): Promise<ShopView> {
  const [settings, services] = await Promise.all([
    db.shopSettings.findUnique({ where: { id: 1 } }),
    listBookableServices(db),
  ]);
  return {
    name: settings?.name ?? "Barbearia PH",
    address: settings?.address ?? null,
    whatsapp: settings?.whatsapp ? `+${settings.whatsapp}` : null,
    instagram: settings?.instagram ?? null,
    services,
  };
}

export async function listBookableServices(db: PrismaClient): Promise<ShopService[]> {
  const services = await db.service.findMany({
    where: { active: true, durationMin: { not: null } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, defaultPriceCents: true, durationMin: true, category: true },
  });
  return services.map((s) => ({ id: s.id, name: s.name, priceCents: s.defaultPriceCents, durationMin: s.durationMin!, category: s.category }));
}

// ─── Faixas abertas por dia (trabalho − folgas − bloqueios) ──────────────────

/** Faixas em que cada barbeiro ativo atende em cada dia de [fromKey, fromKey + days), sem folgas e bloqueios. */
export async function openRangesByDay(
  db: PrismaClient,
  fromKey: string,
  days: number,
  barberId?: string,
): Promise<{ dayKey: string; byBarber: { barberId: string; ranges: MinuteRange[] }[] }[]> {
  const keys = Array.from({ length: days }, (_, i) => shiftDayKey(fromKey, i));
  const rangeStart = dayBoundsBR(keys[0]).start;
  const rangeEnd = dayBoundsBR(keys[keys.length - 1]).end;
  const [barbers, blocks] = await Promise.all([
    db.barber.findMany({
      where: { active: true, ...(barberId ? { id: barberId } : {}) },
      orderBy: { name: "asc" },
      select: { id: true, workingHours: { select: { weekday: true, startMin: true, endMin: true } } },
    }),
    db.scheduleBlock.findMany({
      where: { startsAt: { lt: rangeEnd }, endsAt: { gt: rangeStart } },
      select: { barberId: true, startsAt: true, endsAt: true },
    }),
  ]);
  return keys.map((dayKey) => {
    const { start, end } = dayBoundsBR(dayKey);
    const weekday = weekdayOfDayKey(dayKey);
    const minute = (d: Date) => Math.min(1440, Math.max(0, Math.round((d.getTime() - start.getTime()) / 60_000)));
    const dayBlocks = blocks.filter((b) => b.startsAt < end && b.endsAt > start);
    return {
      dayKey,
      byBarber: barbers.map((b) => {
        const work = b.workingHours.filter((w) => w.weekday === weekday).map((w) => ({ start: w.startMin, end: w.endMin }));
        const busy = dayBlocks.filter((x) => x.barberId === null || x.barberId === b.id).map((x) => ({ start: minute(x.startsAt), end: minute(x.endsAt) }));
        return { barberId: b.id, ranges: freeGaps(work, busy) };
      }),
    };
  });
}

// ─── Tela Barbearia ───────────────────────────────────────────────────────────

export type ShopPlan = { id: string; name: string; priceCents: number; cutsPerCycle: number; description: string | null };

export type ShopHome = ShopView & {
  status: { open: boolean; title: string; detail: string | null };
  week: { weekday: number; label: string; hours: string; isToday: boolean }[];
  barbers: { id: string; name: string; initial: string; works: string }[];
  plan: ShopPlan | null;
};

/** Planos ativos do clube, na ordem de exibição. */
export function listActivePlans(db: PrismaClient): Promise<ShopPlan[]> {
  return db.plan.findMany({
    where: { active: true },
    orderBy: [{ sortOrder: "asc" }, { priceCents: "asc" }],
    select: { id: true, name: true, priceCents: true, cutsPerCycle: true, description: true },
  });
}

/** Preço avulso do corte (base da economia do clube): o serviço principal ativo "Corte". */
export async function singleCutPriceCents(db: PrismaClient): Promise<number | null> {
  const corte = await db.service.findFirst({ where: { active: true, category: "MAIN", name: { equals: "Corte", mode: "insensitive" } }, select: { defaultPriceCents: true } });
  return corte?.defaultPriceCents ?? null;
}

export async function getShopHome(db: PrismaClient, now: Date): Promise<ShopHome> {
  const todayKey = toDayKeyBR(now);
  const [view, openDays, barbers, plans] = await Promise.all([
    getShopView(db),
    openRangesByDay(db, todayKey, 8),
    db.barber.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, workingHours: { select: { weekday: true, startMin: true, endMin: true } } },
    }),
    listActivePlans(db),
  ]);

  const days: OpenDay[] = openDays.map((d) => ({ dayKey: d.dayKey, ranges: unionRanges(d.byBarber.flatMap((b) => b.ranges)) }));
  const nowMin = Math.round((now.getTime() - dayBoundsBR(todayKey).start.getTime()) / 60_000);
  const status = shopOpenStatus(days, nowMin);
  const todayWeekday = weekdayOfDayKey(todayKey);
  const allHours = barbers.flatMap((b) => b.workingHours);

  return {
    ...view,
    status: { open: status.open, ...openStatusLabel(status) },
    week: WEEK_ORDER.map((weekday) => ({
      weekday,
      label: WEEKDAY_LONG[weekday],
      hours: formatRanges(allHours.filter((w) => w.weekday === weekday).map((w) => ({ start: w.startMin, end: w.endMin }))),
      isToday: weekday === todayWeekday,
    })),
    barbers: barbers.map((b) => ({
      id: b.id,
      name: b.name,
      initial: b.name.trim().charAt(0).toUpperCase(),
      works: formatWeekdays([...new Set(b.workingHours.map((w) => w.weekday))]),
    })),
    plan: plans[0] ?? null,
  };
}
