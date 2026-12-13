// Agenda do dia (servidor): lê agendamentos, encaixes (comandas sem agendamento), bloqueios e as
// faixas de trabalho e monta a lista com o domain (buildAgendaDay). Também grava os bloqueios
// ("Bloquear") e dá os horários livres do encaixe.

import type { PrismaClient } from "@/generated/prisma/client";
import { buildAgendaDay, type AgendaComanda, type AgendaDay, type DayMoment } from "@/domain/agenda-day";
import type { PaymentMethodValue } from "@/domain/payments";
import { dayBoundsBR, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";
import { freeSlotsByBarber } from "./availability";
import { ComandaError } from "./comanda";

const minuteOf = (date: Date, dayStart: Date) => Math.min(1440, Math.max(0, Math.round((date.getTime() - dayStart.getTime()) / 60_000)));

type ComandaRow = {
  id: string;
  status: "OPEN" | "CLOSED";
  totalCents: number;
  subscriptionVisit: boolean;
  payments: { method: PaymentMethodValue; amountCents: number }[];
};

function comandaOf(row: ComandaRow): AgendaComanda {
  const main = [...row.payments].sort((a, b) => b.amountCents - a.amountCents)[0];
  return {
    id: row.id,
    status: row.status,
    totalCents: row.totalCents,
    paidCents: row.status === "CLOSED" ? row.payments.reduce((sum, p) => sum + p.amountCents, 0) : 0,
    club: row.subscriptionVisit,
    mainMethod: main?.method ?? null,
  };
}

const COMANDA_SELECT = {
  id: true,
  status: true,
  totalCents: true,
  subscriptionVisit: true,
  payments: { select: { method: true, amountCents: true } },
} as const;

export type AgendaView = {
  dayKey: string;
  todayKey: string;
  moment: DayMoment;
  /** Barbeiros ativos (para o seletor). */
  barbers: { id: string; name: string }[];
  /** Nome de cada barbeiro (para "Os dois"). */
  barberNames: Record<string, string>;
  day: AgendaDay;
};

export function dayMoment(dayKey: string, now: Date): DayMoment {
  const todayKey = toDayKeyBR(now);
  if (dayKey < todayKey) return { kind: "past" };
  if (dayKey > todayKey) return { kind: "future" };
  return { kind: "today", nowMin: minuteOf(now, dayBoundsBR(dayKey).start) };
}

export async function getAgendaView(db: PrismaClient, input: { dayKey: string; barberIds: string[]; now: Date }): Promise<AgendaView> {
  const { start, end } = dayBoundsBR(input.dayKey);
  const weekday = weekdayOfDayKey(input.dayKey);
  const barberFilter = { in: input.barberIds };
  const [barbers, hours, bookings, walkIns, blocks] = await Promise.all([
    db.barber.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.workingHours.findMany({ where: { weekday, barberId: barberFilter }, orderBy: { startMin: "asc" }, select: { barberId: true, startMin: true, endMin: true } }),
    db.booking.findMany({
      where: { barberId: barberFilter, startsAt: { gte: start, lte: end }, status: { not: "CANCELLED" } },
      orderBy: { startsAt: "asc" },
      select: {
        id: true,
        barberId: true,
        startsAt: true,
        endsAt: true,
        status: true,
        durationMin: true,
        priceCents: true,
        customer: { select: { name: true } },
        service: { select: { name: true } },
        comanda: { select: COMANDA_SELECT },
      },
    }),
    db.appointment.findMany({
      // Encaixes: comandas do app sem agendamento (ver isAppComanda).
      where: { barberId: barberFilter, bookingId: null, menuServiceId: { not: null }, performedAt: { gte: start, lte: end } },
      orderBy: { performedAt: "asc" },
      select: { ...COMANDA_SELECT, barberId: true, performedAt: true, customer: { select: { name: true } }, menuService: { select: { name: true } } },
    }),
    db.scheduleBlock.findMany({
      where: { startsAt: { lt: end }, endsAt: { gt: start }, OR: [{ barberId: null }, { barberId: barberFilter }] },
      orderBy: { startsAt: "asc" },
      select: { id: true, barberId: true, kind: true, startsAt: true, endsAt: true, reason: true },
    }),
  ]);

  const moment = dayMoment(input.dayKey, input.now);
  const day = buildAgendaDay({
    bookings: bookings.map((b) => ({
      id: b.id,
      barberId: b.barberId,
      startMin: minuteOf(b.startsAt, start),
      endMin: minuteOf(b.endsAt, start),
      status: b.status,
      customerName: b.customer.name,
      serviceName: b.service.name,
      durationMin: b.durationMin,
      priceCents: b.priceCents,
      comanda: b.comanda ? comandaOf(b.comanda) : null,
    })),
    walkIns: walkIns.map((w) => ({
      barberId: w.barberId,
      startMin: minuteOf(w.performedAt, start),
      customerName: w.customer?.name ?? null,
      serviceName: w.menuService?.name ?? null,
      comanda: comandaOf(w),
    })),
    blocks: blocks.map((b) => ({ id: b.id, barberId: b.barberId, kind: b.kind, startMin: minuteOf(b.startsAt, start), endMin: minuteOf(b.endsAt, start), reason: b.reason })),
    workRanges: input.barberIds.map((barberId) => ({
      barberId,
      ranges: hours.filter((h) => h.barberId === barberId).map((h) => ({ start: h.startMin, end: h.endMin })),
    })),
    moment,
  });

  return {
    dayKey: input.dayKey,
    todayKey: toDayKeyBR(input.now),
    moment,
    barbers,
    barberNames: Object.fromEntries(barbers.map((b) => [b.id, b.name])),
    day,
  };
}

// ─── Encaixe ────────────────────────────────────────────────────────────────

export type WalkInOptions = {
  services: { id: string; name: string; priceCents: number; durationMin: number }[];
  /** Inícios livres (minutos do dia) por barbeiro e duração: slots[barberId][durationMin]. */
  slots: Record<string, Record<number, number[]>>;
};

/** Serviços que dá para encaixar (ativos, com duração) e os horários livres de cada barbeiro no dia. */
export async function getWalkInOptions(db: PrismaClient, input: { dayKey: string; barberIds: string[]; now: Date }): Promise<WalkInOptions> {
  const services = await db.service.findMany({
    where: { active: true, durationMin: { not: null } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, defaultPriceCents: true, durationMin: true },
  });
  const durations = [...new Set(services.map((s) => s.durationMin!))];
  const slots: WalkInOptions["slots"] = Object.fromEntries(input.barberIds.map((id) => [id, {}]));
  if (input.dayKey >= toDayKeyBR(input.now)) {
    for (const durationMin of durations) {
      const perBarber = await freeSlotsByBarber(db, { dayKey: input.dayKey, durationMin, now: input.now });
      for (const b of perBarber) if (slots[b.barberId]) slots[b.barberId][durationMin] = b.slots;
    }
  }
  return { services: services.map((s) => ({ id: s.id, name: s.name, priceCents: s.defaultPriceCents, durationMin: s.durationMin! })), slots };
}

// ─── Bloquear ───────────────────────────────────────────────────────────────

/**
 * Bloqueia um trecho da agenda do barbeiro (ScheduleBlock BLOCK). Recusa se cruzar um agendamento
 * ativo (marcado ou em atendimento) ou se o fim não vier depois do início.
 */
export async function createAgendaBlock(
  db: PrismaClient,
  input: { barberId: string; dayKey: string; startMin: number; endMin: number; reason: string | null; now: Date },
): Promise<string> {
  if (!(Number.isInteger(input.startMin) && Number.isInteger(input.endMin) && input.startMin >= 0 && input.endMin <= 1440 && input.startMin < input.endMin)) {
    throw new ComandaError("O fim do bloqueio precisa ser depois do início.");
  }
  if (input.dayKey < toDayKeyBR(input.now)) throw new ComandaError("Não dá para bloquear um dia que já passou.");
  const dayStart = dayBoundsBR(input.dayKey).start.getTime();
  const startsAt = new Date(dayStart + input.startMin * 60_000);
  const endsAt = new Date(dayStart + input.endMin * 60_000);
  return db.$transaction(async (tx) => {
    const barber = await tx.barber.findUnique({ where: { id: input.barberId }, select: { active: true } });
    if (!barber?.active) throw new ComandaError("Escolha o barbeiro.");
    const clash = await tx.booking.count({
      where: { barberId: input.barberId, status: { in: ["SCHEDULED", "IN_PROGRESS"] }, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
    });
    if (clash > 0) throw new ComandaError("Já tem cliente marcado nesse horário. Escolha um trecho livre.");
    const block = await tx.scheduleBlock.create({ data: { barberId: input.barberId, kind: "BLOCK", startsAt, endsAt, reason: input.reason }, select: { id: true } });
    return block.id;
  });
}

/** Remove um bloqueio da agenda (só BLOCK; folgas e férias ficam nos Horários). */
export async function removeAgendaBlock(db: PrismaClient, input: { id: string }): Promise<void> {
  const { count } = await db.scheduleBlock.deleteMany({ where: { id: input.id, kind: "BLOCK" } });
  if (count === 0) throw new ComandaError("Esse bloqueio já foi removido.");
}
