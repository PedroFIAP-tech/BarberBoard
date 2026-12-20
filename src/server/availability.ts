// Horários livres de um dia (servidor): lê faixas de trabalho, folgas/bloqueios e agendamentos
// ativos e chama o domain (freeSlots). Usado no Agendar do cliente e no Encaixe da agenda.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { freeSlots, type MinuteRange } from "@/domain/availability";
import { dayBoundsBR, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";

/** Status de agendamento que ocupam a agenda (iguais aos da EXCLUDE do banco). */
export const ACTIVE_BOOKING_STATUSES = ["SCHEDULED", "IN_PROGRESS", "DONE"] as const;

/** Também dentro de uma transação (lista de espera: confere o horário com a trava do dia). */
type Db = PrismaClient | Prisma.TransactionClient;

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

/** Agenda de cada barbeiro ativo (ou de um só, com barberId) nos dias pedidos, em 3 consultas no total. */
async function loadBarberDays(db: Db, dayKeys: string[], barberId?: string, ignoreBookingId?: string): Promise<Record<string, BarberDay[]>> {
  const sorted = [...dayKeys].sort();
  const start = dayBoundsBR(sorted[0]).start;
  const end = dayBoundsBR(sorted[sorted.length - 1]).end;
  const barbers = await db.barber.findMany({
    where: { active: true, ...(barberId ? { id: barberId } : {}) },
    orderBy: { name: "asc" },
    select: { id: true, name: true, workingHours: { orderBy: { startMin: "asc" }, select: { weekday: true, startMin: true, endMin: true } } },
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
  const out: Record<string, BarberDay[]> = {};
  for (const dayKey of sorted) {
    const day = dayBoundsBR(dayKey);
    const weekday = weekdayOfDayKey(dayKey);
    const inDay = (x: { startsAt: Date; endsAt: Date }) => x.startsAt < day.end && x.endsAt > day.start;
    const clip = (x: { startsAt: Date; endsAt: Date }): MinuteRange => ({
      start: Math.max(0, minuteOfDayBR(x.startsAt, day.start)),
      end: Math.min(1440, minuteOfDayBR(x.endsAt, day.start)),
    });
    out[dayKey] = barbers.map((b) => {
      const mine = bookings.filter((x) => x.barberId === b.id && inDay(x)).map(clip);
      const blocked = blocks.filter((x) => (x.barberId === null || x.barberId === b.id) && inDay(x)).map(clip);
      return {
        barberId: b.id,
        barberName: b.name,
        workRanges: b.workingHours.filter((w) => w.weekday === weekday).map((w) => ({ start: w.startMin, end: w.endMin })),
        busy: [...blocked, ...mine],
        bookedMinutes: mine.reduce((sum, r) => sum + (r.end - r.start), 0),
      };
    });
  }
  return out;
}

/**
 * Inícios livres (minutos do dia) por barbeiro para um serviço de `durationMin`. Em "hoje" só
 * entram inícios a partir de agora. O barbeiro menos ocupado vem primeiro ("Tanto faz").
 */
export async function freeSlotsByBarber(
  db: Db,
  { dayKey, durationMin, barberId, now = new Date(), stepMin = 15, ignoreBookingId }: { dayKey: string; durationMin: number; barberId?: string; now?: Date; stepMin?: number; ignoreBookingId?: string },
): Promise<{ barberId: string; barberName: string; slots: number[] }[]> {
  const days = (await loadBarberDays(db, [dayKey], barberId, ignoreBookingId))[dayKey];
  const todayKey = toDayKeyBR(now);
  if (dayKey < todayKey) return days.map((d) => ({ barberId: d.barberId, barberName: d.barberName, slots: [] }));
  const notBeforeMin = dayKey === todayKey ? minuteOfDayBR(now, dayBoundsBR(dayKey).start) : undefined;
  return days
    .sort((a, b) => a.bookedMinutes - b.bookedMinutes)
    .map((d) => ({ barberId: d.barberId, barberName: d.barberName, slots: freeSlots({ workRanges: d.workRanges, busy: d.busy, durationMin, stepMin, notBeforeMin }) }));
}

/** Dias em que pelo menos um barbeiro tem horário livre para o serviço (calendário do Agendar). */
export async function freeDays(
  db: PrismaClient,
  { dayKeys, durationMin, barberId, now, stepMin, ignoreBookingId }: { dayKeys: string[]; durationMin: number; barberId?: string; now: Date; stepMin: number; ignoreBookingId?: string },
): Promise<Set<string>> {
  if (dayKeys.length === 0) return new Set();
  const days = await loadBarberDays(db, dayKeys, barberId, ignoreBookingId);
  const todayKey = toDayKeyBR(now);
  return new Set(
    dayKeys.filter((dayKey) => {
      if (dayKey < todayKey) return false;
      const notBeforeMin = dayKey === todayKey ? minuteOfDayBR(now, dayBoundsBR(dayKey).start) : undefined;
      return days[dayKey].some((d) => freeSlots({ workRanges: d.workRanges, busy: d.busy, durationMin, stepMin, notBeforeMin }).length > 0);
    }),
  );
}
