// Horários livres de um dia (servidor): lê faixas de trabalho, folgas/bloqueios e agendamentos
// ativos e chama o domain (freeSlots). Usado no Agendar do cliente e no Encaixe da agenda.

import type { PrismaClient } from "@/generated/prisma/client";
import { freeSlots, type MinuteRange } from "@/domain/availability";
import { dayBoundsBR, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";

/** Status de agendamento que ocupam a agenda (iguais aos da EXCLUDE do banco). */
export const ACTIVE_BOOKING_STATUSES = ["SCHEDULED", "IN_PROGRESS", "DONE"] as const;

const minuteOfDayBR = (date: Date, dayStart: Date) => Math.round((date.getTime() - dayStart.getTime()) / 60_000);

export type BarberDay = {
  barberId: string;
  barberName: string;
  /** Faixas de trabalho do dia da semana (vazio = não atende). */
  workRanges: MinuteRange[];
  /** Folgas, bloqueios e agendamentos ativos, em minutos do dia (recortados ao dia). */
  busy: MinuteRange[];
  bookedMinutes: number;
};

/** Agenda de cada barbeiro ativo num dia (ou de um só, com barberId). */
export async function loadBarberDays(db: PrismaClient, dayKey: string, barberId?: string, ignoreBookingId?: string): Promise<BarberDay[]> {
  const { start, end } = dayBoundsBR(dayKey);
  const weekday = weekdayOfDayKey(dayKey);
  const barbers = await db.barber.findMany({
    where: { active: true, ...(barberId ? { id: barberId } : {}) },
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      workingHours: { where: { weekday }, orderBy: { startMin: "asc" }, select: { startMin: true, endMin: true } },
    },
  });
  const [blocks, bookings] = await Promise.all([
    db.scheduleBlock.findMany({
      where: { startsAt: { lt: end }, endsAt: { gt: start }, OR: [{ barberId: null }, ...(barberId ? [{ barberId }] : [{ barberId: { not: null } }])] },
      select: { barberId: true, startsAt: true, endsAt: true },
    }),
    db.booking.findMany({
      where: {
        startsAt: { lt: end },
        endsAt: { gt: start },
        status: { in: [...ACTIVE_BOOKING_STATUSES] },
        ...(barberId ? { barberId } : {}),
        ...(ignoreBookingId ? { id: { not: ignoreBookingId } } : {}),
      },
      select: { barberId: true, startsAt: true, endsAt: true },
    }),
  ]);
  const clip = (s: Date, e: Date): MinuteRange => ({ start: Math.max(0, minuteOfDayBR(s, start)), end: Math.min(1440, minuteOfDayBR(e, start)) });
  return barbers.map((b) => {
    const mine = bookings.filter((x) => x.barberId === b.id).map((x) => clip(x.startsAt, x.endsAt));
    const blocked = blocks.filter((x) => x.barberId === null || x.barberId === b.id).map((x) => clip(x.startsAt, x.endsAt));
    return {
      barberId: b.id,
      barberName: b.name,
      workRanges: b.workingHours.map((w) => ({ start: w.startMin, end: w.endMin })),
      busy: [...blocked, ...mine],
      bookedMinutes: mine.reduce((sum, r) => sum + (r.end - r.start), 0),
    };
  });
}

/**
 * Inícios livres (minutos do dia) por barbeiro para um serviço de `durationMin`. Em "hoje" só
 * entram inícios a partir de agora. O barbeiro menos ocupado vem primeiro ("Tanto faz").
 */
export async function freeSlotsByBarber(
  db: PrismaClient,
  { dayKey, durationMin, barberId, now = new Date(), stepMin = 15, ignoreBookingId }: { dayKey: string; durationMin: number; barberId?: string; now?: Date; stepMin?: number; ignoreBookingId?: string },
): Promise<{ barberId: string; barberName: string; slots: number[] }[]> {
  const days = await loadBarberDays(db, dayKey, barberId, ignoreBookingId);
  const todayKey = toDayKeyBR(now);
  if (dayKey < todayKey) return days.map((d) => ({ barberId: d.barberId, barberName: d.barberName, slots: [] }));
  const notBeforeMin = dayKey === todayKey ? minuteOfDayBR(now, dayBoundsBR(dayKey).start) : undefined;
  return days
    .sort((a, b) => a.bookedMinutes - b.bookedMinutes)
    .map((d) => ({ barberId: d.barberId, barberName: d.barberName, slots: freeSlots({ workRanges: d.workRanges, busy: d.busy, durationMin, stepMin, notBeforeMin }) }));
}
