// Agenda (servidor): lê agendamentos, encaixes (comandas sem agendamento), bloqueios e as faixas de
// trabalho de um ou mais dias e monta a lista (buildAgendaDay) ou as colunas da grade
// (GridColumnInput). Também dá a lotação dos dias (mini calendário e visão Mês), remarca pelo
// arrastar (moveBookingByStaff), grava os bloqueios ("Bloquear") e dá os horários livres do encaixe.

import type { PrismaClient } from "@/generated/prisma/client";
import { buildAgendaDay, type AgendaBlockInput, type AgendaBookingInput, type AgendaComanda, type AgendaDay, type AgendaWalkInInput, type DayMoment } from "@/domain/agenda-day";
import { closedDayLabel, type GridColumnInput } from "@/domain/agenda-grid";
import { canMove, type MoveActor } from "@/domain/agenda-move";
import type { MinuteRange } from "@/domain/availability";
import { dayLoad, type LoadLevel } from "@/domain/month-load";
import type { PaymentMethodValue } from "@/domain/payments";
import { dayBoundsBR, shiftDayKey, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";
import { ACTIVE_BOOKING_STATUSES, freeSlotsByBarber } from "./availability";
import { isOverlapViolation } from "./booking";
import { ComandaError } from "./comanda";
import { releaseSlot } from "./waitlist";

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

export function dayMoment(dayKey: string, now: Date): DayMoment {
  const todayKey = toDayKeyBR(now);
  if (dayKey < todayKey) return { kind: "past" };
  if (dayKey > todayKey) return { kind: "future" };
  return { kind: "today", nowMin: minuteOf(now, dayBoundsBR(dayKey).start) };
}

/** O que a agenda mostra num dia, já em minutos do dia (todos os barbeiros pedidos juntos). */
export type AgendaDayInputs = {
  bookings: AgendaBookingInput[];
  walkIns: AgendaWalkInInput[];
  blocks: AgendaBlockInput[];
  workRanges: { barberId: string; ranges: MinuteRange[] }[];
};

/** Lê de uma vez os dias pedidos (um para o Dia e a Lista; 3 ou 7 para a Semana). */
async function loadAgendaDays(db: PrismaClient, input: { dayKeys: string[]; barberIds: string[] }): Promise<Record<string, AgendaDayInputs>> {
  const sorted = [...input.dayKeys].sort();
  const start = dayBoundsBR(sorted[0]).start;
  const end = dayBoundsBR(sorted[sorted.length - 1]).end;
  const barberFilter = { in: input.barberIds };
  const [hours, bookings, walkIns, blocks] = await Promise.all([
    db.workingHours.findMany({ where: { barberId: barberFilter }, orderBy: { startMin: "asc" }, select: { barberId: true, weekday: true, startMin: true, endMin: true } }),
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
        customer: { select: { name: true, whatsapp: true } },
        service: { select: { name: true, category: true } },
        comanda: { select: COMANDA_SELECT },
      },
    }),
    db.appointment.findMany({
      // Encaixes: comandas do app sem agendamento (ver isAppComanda).
      where: { barberId: barberFilter, bookingId: null, menuServiceId: { not: null }, performedAt: { gte: start, lte: end } },
      orderBy: { performedAt: "asc" },
      select: {
        ...COMANDA_SELECT,
        barberId: true,
        performedAt: true,
        customer: { select: { name: true } },
        menuService: { select: { name: true, durationMin: true, category: true } },
      },
    }),
    db.scheduleBlock.findMany({
      where: { startsAt: { lt: end }, endsAt: { gt: start }, OR: [{ barberId: null }, { barberId: barberFilter }] },
      orderBy: { startsAt: "asc" },
      select: { id: true, barberId: true, kind: true, startsAt: true, endsAt: true, reason: true },
    }),
  ]);

  const out: Record<string, AgendaDayInputs> = {};
  for (const dayKey of sorted) {
    const bounds = dayBoundsBR(dayKey);
    const weekday = weekdayOfDayKey(dayKey);
    const inDay = (d: Date) => d >= bounds.start && d <= bounds.end;
    out[dayKey] = {
      bookings: bookings
        .filter((b) => inDay(b.startsAt))
        .map((b) => ({
          id: b.id,
          barberId: b.barberId,
          startMin: minuteOf(b.startsAt, bounds.start),
          endMin: minuteOf(b.endsAt, bounds.start),
          status: b.status,
          customerName: b.customer.name,
          serviceName: b.service.name,
          durationMin: b.durationMin,
          priceCents: b.priceCents,
          comanda: b.comanda ? comandaOf(b.comanda) : null,
          serviceCategory: b.service.category,
          customerWhatsapp: b.customer.whatsapp,
          startsAtIso: b.startsAt.toISOString(),
        })),
      walkIns: walkIns
        .filter((w) => inDay(w.performedAt))
        .map((w) => {
          const startMin = minuteOf(w.performedAt, bounds.start);
          return {
            barberId: w.barberId,
            startMin,
            customerName: w.customer?.name ?? null,
            serviceName: w.menuService?.name ?? null,
            comanda: comandaOf(w),
            endMin: w.menuService?.durationMin ? Math.min(1440, startMin + w.menuService.durationMin) : undefined,
            serviceCategory: w.menuService?.category,
          };
        }),
      blocks: blocks
        .filter((b) => b.startsAt < bounds.end && b.endsAt > bounds.start)
        .map((b) => ({ id: b.id, barberId: b.barberId, kind: b.kind, startMin: minuteOf(b.startsAt, bounds.start), endMin: minuteOf(b.endsAt, bounds.start), reason: b.reason })),
      workRanges: input.barberIds.map((barberId) => ({
        barberId,
        ranges: hours.filter((h) => h.barberId === barberId && h.weekday === weekday).map((h) => ({ start: h.startMin, end: h.endMin })),
      })),
    };
  }
  return out;
}

/** Coluna da grade de um barbeiro num dia, a partir do que foi lido para o dia. */
export function columnOf(inputs: AgendaDayInputs, barberId: string, dayKey: string): GridColumnInput {
  return {
    workRanges: inputs.workRanges.find((w) => w.barberId === barberId)?.ranges ?? [],
    closedLabel: closedDayLabel(weekdayOfDayKey(dayKey)),
    blocks: inputs.blocks.filter((b) => b.barberId === null || b.barberId === barberId),
    bookings: inputs.bookings.filter((b) => b.barberId === barberId),
    walkIns: inputs.walkIns.filter((w) => w.barberId === barberId),
  };
}

export type AgendaView = {
  dayKey: string;
  todayKey: string;
  moment: DayMoment;
  /** Barbeiros ativos (para o seletor). */
  barbers: { id: string; name: string }[];
  /** Nome de cada barbeiro (para "Todos"). */
  barberNames: Record<string, string>;
  day: AgendaDay;
  /** Os mesmos dados, para montar a grade (visão Dia). */
  inputs: AgendaDayInputs;
};

export async function getAgendaView(db: PrismaClient, input: { dayKey: string; barberIds: string[]; now: Date }): Promise<AgendaView> {
  const [barbers, days] = await Promise.all([
    db.barber.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    loadAgendaDays(db, { dayKeys: [input.dayKey], barberIds: input.barberIds }),
  ]);
  const inputs = days[input.dayKey];
  const moment = dayMoment(input.dayKey, input.now);
  return {
    dayKey: input.dayKey,
    todayKey: toDayKeyBR(input.now),
    moment,
    barbers,
    barberNames: Object.fromEntries(barbers.map((b) => [b.id, b.name])),
    day: buildAgendaDay({ ...inputs, moment }),
    inputs,
  };
}

/** Vários dias seguidos para a visão Semana (3 no celular, 7 no desktop). */
export async function getAgendaDays(
  db: PrismaClient,
  input: { dayKeys: string[]; barberIds: string[]; now: Date },
): Promise<{ dayKey: string; moment: DayMoment; inputs: AgendaDayInputs }[]> {
  const days = await loadAgendaDays(db, input);
  return input.dayKeys.map((dayKey) => ({ dayKey, moment: dayMoment(dayKey, input.now), inputs: days[dayKey] }));
}

// ─── Lotação dos dias ───────────────────────────────────────────────────────

/**
 * Lotação de cada dia pedido somando os barbeiros (mini calendário, faixa de dias, visão Mês).
 * "Lotado" = não cabe o serviço mais curto do catálogo; hoje, só a partir de agora.
 */
export async function getDaysLoad(db: PrismaClient, input: { dayKeys: string[]; barberIds: string[]; now: Date }): Promise<Record<string, LoadLevel>> {
  if (input.dayKeys.length === 0) return {};
  const sorted = [...input.dayKeys].sort();
  const start = dayBoundsBR(sorted[0]).start;
  const end = dayBoundsBR(sorted[sorted.length - 1]).end;
  const barberFilter = { in: input.barberIds };
  const [hours, blocks, bookings, shortest] = await Promise.all([
    db.workingHours.findMany({ where: { barberId: barberFilter }, select: { barberId: true, weekday: true, startMin: true, endMin: true } }),
    db.scheduleBlock.findMany({
      where: { startsAt: { lt: end }, endsAt: { gt: start }, OR: [{ barberId: null }, { barberId: barberFilter }] },
      select: { barberId: true, startsAt: true, endsAt: true },
    }),
    db.booking.findMany({
      where: { barberId: barberFilter, startsAt: { lt: end }, endsAt: { gt: start }, status: { in: [...ACTIVE_BOOKING_STATUSES] } },
      select: { barberId: true, startsAt: true, endsAt: true },
    }),
    db.service.aggregate({ where: { active: true, durationMin: { not: null } }, _min: { durationMin: true } }),
  ]);
  const todayKey = toDayKeyBR(input.now);
  const out: Record<string, LoadLevel> = {};
  for (const dayKey of sorted) {
    if (dayKey < todayKey) continue; // dia passado não tem lotação
    const bounds = dayBoundsBR(dayKey);
    const weekday = weekdayOfDayKey(dayKey);
    const clip = (s: Date, e: Date): MinuteRange => ({ start: minuteOf(s, bounds.start), end: minuteOf(e, bounds.start) });
    const overlaps = (s: Date, e: Date) => s < bounds.end && e > bounds.start;
    const barbers = input.barberIds.map((barberId) => ({
      workRanges: hours.filter((h) => h.barberId === barberId && h.weekday === weekday).map((h) => ({ start: h.startMin, end: h.endMin })),
      blocks: blocks.filter((b) => (b.barberId === null || b.barberId === barberId) && overlaps(b.startsAt, b.endsAt)).map((b) => clip(b.startsAt, b.endsAt)),
      bookings: bookings.filter((b) => b.barberId === barberId && overlaps(b.startsAt, b.endsAt)).map((b) => clip(b.startsAt, b.endsAt)),
    }));
    const moment = dayMoment(dayKey, input.now);
    out[dayKey] = dayLoad({
      barbers,
      shortestServiceMin: shortest._min.durationMin,
      notBeforeMin: dayKey === todayKey && moment.kind === "today" ? moment.nowMin : undefined,
    }).level;
  }
  return out;
}

/** Todos os dias do mês ("aaaa-mm") e os da semana mostrada, sem repetir. */
export function loadDayKeys(monthKey: string, extra: string[] = []): string[] {
  const keys = new Set<string>(extra);
  for (let day = `${monthKey}-01`; day.startsWith(monthKey); day = shiftDayKey(day, 1)) keys.add(day);
  return [...keys].sort();
}

// ─── Remarcar (arrastar) ────────────────────────────────────────────────────

export type MovedBooking = {
  bookingId: string;
  from: { barberId: string; dayKey: string; startMin: number; startsAt: string };
  to: { barberId: string; dayKey: string; startMin: number; startsAt: string };
  customerName: string;
  customerWhatsapp: string | null;
  barberName: string;
  shopName: string;
};

const CHANGED = "Esse agendamento mudou enquanto você mexia. A agenda foi atualizada.";

/**
 * Remarca pelo arrastar da agenda. Autorização: o barbeiro só move os próprios; o dono move todos.
 * Revalida com o domain (canMove: expediente, bloqueio, conflito, passo, passado) e só grava se o
 * agendamento ainda estiver no horário que a tela mostrava (`expectedStartsAt`): dois toques ou duas
 * telas não remarcam duas vezes. A EXCLUDE do banco é a garantia final contra sobreposição.
 * `undo`: o "Desfazer" volta para o horário anterior mesmo que ele já tenha passado.
 */
export async function moveBookingByStaff(
  db: PrismaClient,
  input: { bookingId: string; barberId: string; dayKey: string; startMin: number; expectedStartsAt: Date; actor: MoveActor; undo?: boolean; now: Date },
): Promise<MovedBooking> {
  let moved: MovedBooking;
  try {
    moved = await db.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({
        where: { id: input.bookingId },
        select: {
          id: true,
          barberId: true,
          startsAt: true,
          durationMin: true,
          status: true,
          customer: { select: { name: true, whatsapp: true } },
          comanda: { select: { status: true } },
        },
      });
      if (!booking) throw new ComandaError("Agendamento não encontrado.");
      if (booking.startsAt.getTime() !== input.expectedStartsAt.getTime()) throw new ComandaError(CHANGED);

      const fromDayKey = toDayKeyBR(booking.startsAt);
      const fromStartMin = minuteOf(booking.startsAt, dayBoundsBR(fromDayKey).start);
      const target = { barberId: input.barberId, dayKey: input.dayKey, startMin: input.startMin };

      const targetBarber = await tx.barber.findUnique({ where: { id: input.barberId }, select: { active: true, name: true } });
      if (!targetBarber?.active) throw new ComandaError("Escolha o barbeiro.");

      const { start, end } = dayBoundsBR(input.dayKey);
      const [hours, blocks, bookings] = await Promise.all([
        tx.workingHours.findMany({ where: { barberId: input.barberId, weekday: weekdayOfDayKey(input.dayKey) }, select: { startMin: true, endMin: true } }),
        tx.scheduleBlock.findMany({
          where: { startsAt: { lt: end }, endsAt: { gt: start }, OR: [{ barberId: null }, { barberId: input.barberId }] },
          select: { kind: true, reason: true, barberId: true, startsAt: true, endsAt: true },
        }),
        tx.booking.findMany({
          where: { barberId: input.barberId, startsAt: { lt: end }, endsAt: { gt: start }, status: { in: [...ACTIVE_BOOKING_STATUSES] } },
          select: { id: true, startsAt: true, endsAt: true, status: true, customer: { select: { name: true } } },
        }),
      ]);
      const moment = dayMoment(input.dayKey, input.now);
      const check = canMove({
        booking: {
          id: booking.id,
          barberId: booking.barberId,
          dayKey: fromDayKey,
          startMin: fromStartMin,
          durationMin: booking.durationMin,
          status: booking.status,
          comandaStatus: booking.comanda?.status ?? null,
        },
        target,
        actor: input.actor,
        day: {
          workRanges: hours.map((h) => ({ start: h.startMin, end: h.endMin })),
          closedLabel: closedDayLabel(weekdayOfDayKey(input.dayKey)),
          blocks: blocks.map((b) => ({ kind: b.kind, reason: b.reason, barberId: b.barberId, startMin: minuteOf(b.startsAt, start), endMin: minuteOf(b.endsAt, start) })),
          bookings: bookings.map((b) => ({ id: b.id, startMin: minuteOf(b.startsAt, start), endMin: minuteOf(b.endsAt, start), status: b.status, customerName: b.customer.name })),
          // O Desfazer devolve ao horário de antes, mesmo que ele já tenha começado.
          moment: input.undo ? { kind: "future" } : moment,
        },
      });
      if (!check.ok) throw new ComandaError(check.reason);

      const startsAt = new Date(start.getTime() + input.startMin * 60_000);
      const { count } = await tx.booking.updateMany({
        where: { id: booking.id, status: "SCHEDULED", startsAt: booking.startsAt },
        data: { barberId: input.barberId, startsAt, endsAt: new Date(startsAt.getTime() + booking.durationMin * 60_000) },
      });
      if (count === 0) throw new ComandaError(CHANGED);

      const shop = await tx.shopSettings.findUnique({ where: { id: 1 }, select: { name: true } });
      return {
        bookingId: booking.id,
        from: { barberId: booking.barberId, dayKey: fromDayKey, startMin: fromStartMin, startsAt: booking.startsAt.toISOString() },
        to: { ...target, startsAt: startsAt.toISOString() },
        customerName: booking.customer.name,
        customerWhatsapp: booking.customer.whatsapp,
        barberName: targetBarber.name,
        shopName: shop?.name ?? "Barbearia PH",
      };
    });
  } catch (error) {
    if (isOverlapViolation(error)) throw new ComandaError("Esse horário acabou de ser ocupado. A agenda foi atualizada.");
    throw error;
  }
  // O horário de antes vagou: a lista de espera daquele dia fica sabendo (depois do commit, nunca lança).
  if (moved.from.barberId !== moved.to.barberId || moved.from.startsAt !== moved.to.startsAt) {
    await releaseSlot(db, { barberId: moved.from.barberId, startsAt: new Date(moved.from.startsAt) }, input.now);
  }
  return moved;
}

// ─── Serviços do painel ─────────────────────────────────────────────────────

export type AgendaService = { id: string; name: string; priceCents: number; durationMin: number };

/** Serviços que dá para agendar ou encaixar pelo painel da grade (ativos, com duração). */
export async function listAgendaServices(db: PrismaClient): Promise<AgendaService[]> {
  const services = await db.service.findMany({
    where: { active: true, durationMin: { not: null } },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, defaultPriceCents: true, durationMin: true },
  });
  return services.map((s) => ({ id: s.id, name: s.name, priceCents: s.defaultPriceCents, durationMin: s.durationMin! }));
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
