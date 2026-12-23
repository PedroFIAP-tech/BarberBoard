// Agendamento pelo cliente (servidor): tela Agendar (serviço, barbeiro, dia, horário livre),
// criar agendamento com ou sem conta, remarcar, cancelar e listar "Meus horários".
//
// Regras:
// - O horário é sempre revalidado aqui (horários livres de agora) antes de gravar; se dois clientes
//   gravarem o mesmo horário ao mesmo tempo, a EXCLUDE do banco (23P01) recusa o segundo.
// - Preço e duração ficam congelados no agendamento (mudar o catálogo não mexe nele).
// - Cliente: reaproveita o Customer do mesmo WhatsApp (único), senão cria (origin BOOKING).
// - Sem conta: o agendamento guarda o sha256 do token do aparelho (ver booking-access.ts).
// - Cada ação do cliente avisa a equipe na mesma transação (ver notifications.ts) e, DEPOIS do commit,
//   no celular (push/send.ts): falha no push nunca desfaz nem quebra o agendamento.
// - Cancelar e remarcar liberam o horário de antes para a lista de espera (waitlist.ts, depois do commit).
// - Remarcar e cancelar: só quem tem acesso (token do aparelho ou conta dona), só antes do início.

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { anyBarberSlots, fromMinutes } from "@/domain/availability";
import {
  BOOKING_STATUS_LABELS,
  WEEKDAY_SHORT,
  bookingDayKeys,
  canChangeBooking,
  isWithinHorizon,
  parseHourParam,
  resolveSlotBarber,
  splitBookings,
  type BookingStatus,
} from "@/domain/booking-rules";
import { bookingMarks, type DayMarks } from "@/domain/date-picker";
import { normalizeWhatsApp } from "@/domain/phone";
import { formatTimeBR, instantFromDayAndTime, isValidDayKey, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";
import { freeDays, freeSlotsByBarber } from "./availability";
import { accessWhere, canAccessBooking, hashAccessToken, isAccessToken, type BookingAccess } from "./booking-access";
import { notifyClientAction, pushStaff, type BookingActor, type StaffPush } from "./notifications";
import { listBookableServices, openRangesByDay, type ShopService } from "./shop";
import { releaseSlot } from "./waitlist";

export const BOOKING_TAKEN_MESSAGE = "Esse horário acabou de ser ocupado. Escolha outro.";

export type BookingErrorCode = "TAKEN" | "INVALID" | "NOT_FOUND" | "LOCKED";

/** Erro de negócio com mensagem pronta para a tela. */
export class BookingError extends Error {
  constructor(
    message: string,
    readonly code: BookingErrorCode,
  ) {
    super(message);
    this.name = "BookingError";
  }
}

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/** Sobreposição recusada pela EXCLUDE de bookings (SQLSTATE 23P01). */
export function isOverlapViolation(e: unknown): boolean {
  const meta = (e as { meta?: { code?: string; driverAdapterError?: { cause?: { originalCode?: string; kind?: string } } } } | null)?.meta;
  if (meta?.code === "23P01" || meta?.driverAdapterError?.cause?.originalCode === "23P01") return true;
  const text = e instanceof Error ? e.message : "";
  return /23P01|bookings_no_overlap|exclusion constraint/i.test(text);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function settingsOf(db: PrismaClient) {
  const s = await db.shopSettings.findUnique({ where: { id: 1 }, select: { slotIntervalMin: true, bookingHorizonDays: true } });
  return { stepMin: s?.slotIntervalMin ?? 15, horizonDays: s?.bookingHorizonDays ?? 30 };
}

// ─── Tela Agendar ─────────────────────────────────────────────────────────────

export type PickerBarber = { id: string; name: string; initial: string };
export type PickerDay = { dayKey: string; weekday: string; dayNumber: number; open: boolean };
export type PickerSlot = { start: number; time: string; barberId: string };

export type PickerView =
  | { kind: "service"; services: ShopService[]; reschedule: null }
  | {
      kind: "slots";
      service: { id: string; name: string; priceCents: number; durationMin: number };
      reschedule: { id: string; dayKey: string; time: string; barberName: string } | null;
      barbers: PickerBarber[];
      /** "any" = Tanto faz. */
      barberChoice: "any" | string;
      days: PickerDay[];
      dayKey: string;
      dayOpen: boolean;
      slots: PickerSlot[];
      /** Horário escolhido (?hora=) ainda livre, com o barbeiro que vai atender. */
      selected: { start: number; time: string; barberId: string; barberName: string } | null;
      /** ?hora= veio, mas o horário não está mais livre. */
      hourUnavailable: boolean;
    };

export type PickerInput = {
  serviceId?: string;
  barberParam?: string;
  dayParam?: string;
  hourParam?: string;
  rescheduleId?: string;
  access: BookingAccess;
  now: Date;
};

/** Tudo o que a tela Agendar (e o Confirmar) precisa, a partir dos parâmetros da URL. */
export async function getBookingPicker(db: PrismaClient, input: PickerInput): Promise<PickerView> {
  const { now } = input;
  const { stepMin, horizonDays } = await settingsOf(db);
  const todayKey = toDayKeyBR(now);

  let service: { id: string; name: string; priceCents: number; durationMin: number } | null = null;
  let reschedule: { id: string; dayKey: string; time: string; barberName: string; barberId: string } | null = null;
  if (input.rescheduleId) {
    const booking = await findAccessibleBooking(db, input.rescheduleId, input.access);
    if (!booking) throw new BookingError("Agendamento não encontrado neste aparelho.", "NOT_FOUND");
    if (!canChangeBooking(booking, now)) throw new BookingError("Esse agendamento não pode mais ser remarcado.", "LOCKED");
    service = { id: booking.serviceId, name: booking.service.name, priceCents: booking.priceCents, durationMin: booking.durationMin };
    reschedule = {
      id: booking.id,
      dayKey: toDayKeyBR(booking.startsAt),
      time: formatTimeBR(booking.startsAt),
      barberName: booking.barber.name,
      barberId: booking.barberId,
    };
  } else {
    const services = await listBookableServices(db);
    const found = services.find((s) => s.id === input.serviceId);
    if (!found) return { kind: "service", services, reschedule: null };
    service = { id: found.id, name: found.name, priceCents: found.priceCents, durationMin: found.durationMin };
  }

  const barberRows = await db.barber.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  const barbers = barberRows.map((b) => ({ id: b.id, name: b.name, initial: b.name.trim().charAt(0).toUpperCase() }));
  const barberChoice = barbers.some((b) => b.id === input.barberParam) ? input.barberParam! : "any";
  const onlyBarber = barberChoice === "any" ? undefined : barberChoice;

  // Dia aberto = algum barbeiro (o escolhido, ou qualquer um no "Tanto faz") tem um trecho livre de
  // folgas e bloqueios que caiba o serviço. Agendamentos não fecham o dia: ele aparece sem horários.
  const keys = bookingDayKeys(todayKey, horizonDays);
  const open = await openRangesByDay(db, todayKey, keys.length, onlyBarber);
  const days: PickerDay[] = open.map(({ dayKey, byBarber }) => ({
    dayKey,
    weekday: WEEKDAY_SHORT[weekdayOfDayKey(dayKey)],
    dayNumber: Number(dayKey.slice(8, 10)),
    open: byBarber.some((b) => b.ranges.some((r) => r.end - r.start >= service.durationMin)),
  }));

  const slotsOf = async (dayKey: string) => {
    const perBarber = await freeSlotsByBarber(db, { dayKey, durationMin: service.durationMin, barberId: onlyBarber, now, stepMin, ignoreBookingId: reschedule?.id });
    return perBarber;
  };

  // Dia: o da URL (se estiver na faixa); senão o primeiro dia aberto com horário livre (até 7 tentativas).
  let dayKey: string;
  let perBarber: Awaited<ReturnType<typeof slotsOf>> | null = null;
  if (isValidDayKey(input.dayParam) && isWithinHorizon(input.dayParam, todayKey, horizonDays)) {
    dayKey = input.dayParam;
  } else {
    const openDays = days.filter((d) => d.open);
    dayKey = openDays[0]?.dayKey ?? todayKey;
    for (const d of openDays.slice(0, 7)) {
      const per = await slotsOf(d.dayKey);
      if (per.some((b) => b.slots.length > 0)) {
        dayKey = d.dayKey;
        perBarber = per;
        break;
      }
    }
  }
  const dayOpen = days.find((d) => d.dayKey === dayKey)?.open ?? false;
  perBarber ??= dayOpen ? await slotsOf(dayKey) : [];

  const slots: PickerSlot[] = anyBarberSlots(perBarber).map(({ start, barberIds }) => ({ start, time: fromMinutes(start), barberId: barberIds[0] }));
  const hour = parseHourParam(input.hourParam);
  let selected: Extract<PickerView, { kind: "slots" }>["selected"] = null;
  if (hour !== null) {
    const barberId = resolveSlotBarber(perBarber, hour, { anyBarber: barberChoice === "any", preferredBarberId: onlyBarber ?? null });
    if (barberId) selected = { start: hour, time: fromMinutes(hour), barberId, barberName: barbers.find((b) => b.id === barberId)?.name ?? "" };
  }

  return {
    kind: "slots",
    service,
    reschedule: reschedule && { id: reschedule.id, dayKey: reschedule.dayKey, time: reschedule.time, barberName: reschedule.barberName },
    barbers,
    barberChoice,
    days,
    dayKey,
    dayOpen,
    slots,
    selected,
    hourUnavailable: hour !== null && !selected,
  };
}

/** Marcas do calendário do Agendar: cada dia da faixa com horário livre, sem horário ou fechado. */
export async function getBookingDayMarks(db: PrismaClient, view: Extract<PickerView, { kind: "slots" }>, now: Date): Promise<DayMarks> {
  const { stepMin } = await settingsOf(db);
  const free = await freeDays(db, {
    dayKeys: view.days.filter((d) => d.open).map((d) => d.dayKey),
    durationMin: view.service.durationMin,
    barberId: view.barberChoice === "any" ? undefined : view.barberChoice,
    now,
    stepMin,
    ignoreBookingId: view.reschedule?.id,
  });
  return bookingMarks(view.days, free);
}

// ─── Criar ────────────────────────────────────────────────────────────────────

export type CreateBookingInput = {
  /** UUID do formulário: o segundo envio (toque duplo) devolve o mesmo agendamento. */
  requestId: string;
  serviceId: string;
  /** Barbeiro mostrado na tela. */
  barberId: string;
  /** "Tanto faz": se o barbeiro mostrado não estiver mais livre, vai o próximo livre. */
  anyBarber: boolean;
  dayKey: string;
  startMin: number;
  name: string;
  whatsapp: string;
  remindMe: boolean;
  /** Cliente da conta logada (CLIENT com cadastro); null = sem conta. */
  accountCustomerId: string | null;
  /** Token do aparelho (sem conta): o banco guarda só o sha256. */
  accessToken: string | null;
  /** Quem está na tela: a equipe logada usando a visão do cliente não gera aviso. Padrão: CLIENT. */
  actor?: BookingActor;
};

export type CreatedBooking = { id: string; barberName: string; startsAt: Date; duplicate: boolean };

function cleanName(name: string): string {
  return name.replace(/\s+/g, " ").trim();
}

export async function createBooking(db: PrismaClient, input: CreateBookingInput, now: Date = new Date()): Promise<CreatedBooking> {
  if (!UUID.test(input.requestId)) throw new BookingError("Envio inválido. Atualize a tela e tente de novo.", "INVALID");
  if (!input.accountCustomerId && !isAccessToken(input.accessToken)) throw new BookingError("Envio inválido. Atualize a tela e tente de novo.", "INVALID");
  const tokenHash = input.accountCustomerId ? null : hashAccessToken(input.accessToken!);

  const existing = async () =>
    db.booking.findUnique({
      where: { requestId: input.requestId },
      select: { id: true, customerId: true, accessTokenHash: true, startsAt: true, barber: { select: { name: true } } },
    });
  const duplicateOf = (row: NonNullable<Awaited<ReturnType<typeof existing>>>): CreatedBooking => {
    const mine = input.accountCustomerId ? row.customerId === input.accountCustomerId : row.accessTokenHash === tokenHash;
    if (!mine) throw new BookingError("Envio inválido. Atualize a tela e tente de novo.", "INVALID");
    return { id: row.id, barberName: row.barber.name, startsAt: row.startsAt, duplicate: true };
  };
  const already = await existing();
  if (already) return duplicateOf(already);

  const name = cleanName(input.name);
  const account = input.accountCustomerId
    ? await db.customer.findUnique({ where: { id: input.accountCustomerId }, select: { id: true, whatsapp: true } })
    : null;
  if (input.accountCustomerId && !account) throw new BookingError("Cadastro não encontrado. Entre de novo.", "INVALID");
  const whatsapp = account?.whatsapp ?? normalizeWhatsApp(input.whatsapp);
  if (!account && (name.length < 2 || name.length > 80)) throw new BookingError("Informe seu nome.", "INVALID");
  if (!whatsapp) throw new BookingError("Informe um WhatsApp válido, com DDD. Ex.: (11) 98765-4321.", "INVALID");
  // Conta sem WhatsApp (entrou pelo Google): grava o informado, se não for de outro cadastro.
  const saveAccountWhatsapp =
    !!account && !account.whatsapp && !(await db.customer.findUnique({ where: { whatsapp }, select: { id: true } }));

  const service = await db.service.findFirst({
    where: { id: input.serviceId, active: true, durationMin: { not: null } },
    select: { id: true, defaultPriceCents: true, durationMin: true },
  });
  if (!service) throw new BookingError("Esse serviço não está mais disponível. Escolha outro.", "INVALID");
  const durationMin = service.durationMin!;

  const { stepMin, horizonDays } = await settingsOf(db);
  if (!isValidDayKey(input.dayKey) || !isWithinHorizon(input.dayKey, toDayKeyBR(now), horizonDays)) {
    throw new BookingError("Escolha um dia dentro da agenda aberta.", "INVALID");
  }
  const perBarber = await freeSlotsByBarber(db, { dayKey: input.dayKey, durationMin, now, stepMin });
  // Toque duplo em paralelo: o primeiro envio pode ter acabado de ocupar o horário; o segundo
  // devolve o agendamento do primeiro em vez de "horário ocupado".
  const takenOrDuplicate = async (): Promise<CreatedBooking> => {
    const row = await existing();
    if (row) return duplicateOf(row);
    throw new BookingError(BOOKING_TAKEN_MESSAGE, "TAKEN");
  };
  const barberId = resolveSlotBarber(perBarber, input.startMin, { anyBarber: input.anyBarber, preferredBarberId: input.barberId });
  if (!barberId) return takenOrDuplicate();
  const startsAt = instantFromDayAndTime(input.dayKey, fromMinutes(input.startMin));
  if (!startsAt) throw new BookingError("Horário inválido.", "INVALID");

  try {
    let push: StaffPush | null = null;
    const created = await db.$transaction(async (tx) => {
      let customerId: string;
      if (account) {
        customerId = account.id;
        if (saveAccountWhatsapp) await tx.customer.update({ where: { id: account.id }, data: { whatsapp } });
      } else {
        // Mesmo WhatsApp = mesmo cliente (o nome já cadastrado não é trocado por quem digitou).
        const customer = await tx.customer.upsert({
          where: { whatsapp },
          create: { name, whatsapp, origin: "BOOKING" },
          update: {},
          select: { id: true },
        });
        customerId = customer.id;
      }
      const created = await tx.booking.create({
        data: {
          customerId,
          barberId,
          serviceId: service.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + durationMin * 60_000),
          priceCents: service.defaultPriceCents,
          durationMin,
          origin: "CLIENT_APP",
          remindMe: input.remindMe,
          accessTokenHash: tokenHash,
          requestId: input.requestId,
        },
        select: { id: true, startsAt: true, barber: { select: { name: true } } },
      });
      push = await notifyClientAction(tx, { kind: "BOOKED", bookingId: created.id, actor: input.actor, now });
      return created;
    });
    await pushStaff(db, push, now);
    return { id: created.id, barberName: created.barber.name, startsAt: created.startsAt, duplicate: false };
  } catch (error) {
    if (isOverlapViolation(error)) return takenOrDuplicate();
    if (isUniqueViolation(error)) {
      const row = await existing();
      if (row) return duplicateOf(row);
    }
    throw error;
  }
}

// ─── Remarcar e cancelar ──────────────────────────────────────────────────────

const bookingDetail = {
  id: true,
  status: true,
  startsAt: true,
  endsAt: true,
  priceCents: true,
  durationMin: true,
  customerId: true,
  accessTokenHash: true,
  serviceId: true,
  barberId: true,
  service: { select: { name: true, active: true, durationMin: true } },
  barber: { select: { name: true, active: true } },
} satisfies Prisma.BookingSelect;

/** O agendamento, se o pedido tem acesso a ele (senão null, sem dizer se existe). */
export async function findAccessibleBooking(db: PrismaClient, id: string, access: BookingAccess) {
  if (typeof id !== "string" || id.length > 64) return null;
  const booking = await db.booking.findUnique({ where: { id }, select: bookingDetail });
  if (!booking || !canAccessBooking(booking, access)) return null;
  return booking;
}

async function changeableBooking(db: PrismaClient, id: string, access: BookingAccess, now: Date) {
  const booking = await findAccessibleBooking(db, id, access);
  if (!booking) throw new BookingError("Agendamento não encontrado neste aparelho.", "NOT_FOUND");
  if (!canChangeBooking(booking, now)) throw new BookingError("Esse agendamento já começou ou não está mais marcado.", "LOCKED");
  return booking;
}

const CHANGED = "Esse agendamento mudou enquanto você mexia. Confira a lista.";

export type RescheduleInput = { bookingId: string; access: BookingAccess; barberId: string; anyBarber: boolean; dayKey: string; startMin: number; actor?: BookingActor };

/** Novo dia/horário (e barbeiro) para o mesmo serviço, com preço e duração congelados. */
export async function rescheduleBooking(db: PrismaClient, input: RescheduleInput, now: Date = new Date()): Promise<{ id: string; barberName: string; startsAt: Date }> {
  const booking = await changeableBooking(db, input.bookingId, input.access, now);
  const { stepMin, horizonDays } = await settingsOf(db);
  if (!isValidDayKey(input.dayKey) || !isWithinHorizon(input.dayKey, toDayKeyBR(now), horizonDays)) {
    throw new BookingError("Escolha um dia dentro da agenda aberta.", "INVALID");
  }
  const perBarber = await freeSlotsByBarber(db, { dayKey: input.dayKey, durationMin: booking.durationMin, now, stepMin, ignoreBookingId: booking.id });
  const barberId = resolveSlotBarber(perBarber, input.startMin, { anyBarber: input.anyBarber, preferredBarberId: input.barberId });
  if (!barberId) throw new BookingError(BOOKING_TAKEN_MESSAGE, "TAKEN");
  const startsAt = instantFromDayAndTime(input.dayKey, fromMinutes(input.startMin));
  if (!startsAt) throw new BookingError("Horário inválido.", "INVALID");

  let push: StaffPush | null = null;
  try {
    // Só muda se continuar como estava ao ler (marcado, no mesmo horário): dois toques não remarcam duas vezes.
    await db.$transaction(async (tx) => {
      const { count } = await tx.booking.updateMany({
        where: { id: booking.id, status: "SCHEDULED", startsAt: booking.startsAt },
        data: { barberId, startsAt, endsAt: new Date(startsAt.getTime() + booking.durationMin * 60_000) },
      });
      if (count === 0) throw new BookingError(CHANGED, "LOCKED");
      const from = { barberId: booking.barberId, barberName: booking.barber.name, startsAt: booking.startsAt };
      push = await notifyClientAction(tx, { kind: "RESCHEDULED", bookingId: booking.id, from, actor: input.actor, now });
    });
  } catch (error) {
    if (isOverlapViolation(error)) throw new BookingError(BOOKING_TAKEN_MESSAGE, "TAKEN");
    throw error;
  }
  await pushStaff(db, push, now);
  if (booking.barberId !== barberId || booking.startsAt.getTime() !== startsAt.getTime()) {
    await releaseSlot(db, { barberId: booking.barberId, startsAt: booking.startsAt }, now);
  }
  const barber = await db.barber.findUnique({ where: { id: barberId }, select: { name: true } });
  return { id: booking.id, barberName: barber?.name ?? "", startsAt };
}

export async function cancelBooking(db: PrismaClient, { bookingId, access, actor }: { bookingId: string; access: BookingAccess; actor?: BookingActor }, now: Date = new Date()): Promise<void> {
  const booking = await changeableBooking(db, bookingId, access, now);
  const push = await db.$transaction(async (tx) => {
    const { count } = await tx.booking.updateMany({
      where: { id: booking.id, status: "SCHEDULED" },
      data: { status: "CANCELLED", cancelledAt: now },
    });
    if (count === 0) throw new BookingError(CHANGED, "LOCKED");
    return notifyClientAction(tx, { kind: "CANCELLED", bookingId: booking.id, actor, now });
  });
  await pushStaff(db, push, now);
  await releaseSlot(db, { barberId: booking.barberId, startsAt: booking.startsAt }, now);
}

// ─── Meus horários ────────────────────────────────────────────────────────────

export type ClientBooking = {
  id: string;
  status: BookingStatus;
  statusLabel: string;
  startsAt: Date;
  endsAt: Date;
  dayKey: string;
  time: string;
  endTime: string;
  serviceId: string;
  serviceName: string;
  barberId: string;
  barberName: string;
  priceCents: number;
  canChange: boolean;
  /** Dá para agendar de novo (serviço e barbeiro ativos, serviço com duração). */
  canRepeat: boolean;
};

function toClientBooking(b: Prisma.BookingGetPayload<{ select: typeof bookingDetail }>, now: Date): ClientBooking {
  return {
    id: b.id,
    status: b.status,
    statusLabel: BOOKING_STATUS_LABELS[b.status],
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    dayKey: toDayKeyBR(b.startsAt),
    time: formatTimeBR(b.startsAt),
    endTime: formatTimeBR(b.endsAt),
    serviceId: b.serviceId,
    serviceName: b.service.name,
    barberId: b.barberId,
    barberName: b.barber.name,
    priceCents: b.priceCents,
    canChange: canChangeBooking(b, now),
    canRepeat: b.service.active && b.service.durationMin !== null && b.barber.active,
  };
}

/** Um agendamento acessível, no formato da lista (para avisos como "Agendado com o Paulo..."). */
export async function getClientBooking(db: PrismaClient, id: string, access: BookingAccess, now: Date): Promise<ClientBooking | null> {
  const b = await findAccessibleBooking(db, id, access);
  return b ? toClientBooking(b, now) : null;
}

/** Sem conta: os do aparelho. Com conta: todos do cliente (e os do aparelho). Até 100 mais recentes. */
export async function listClientBookings(db: PrismaClient, access: BookingAccess, now: Date): Promise<{ upcoming: ClientBooking[]; previous: ClientBooking[] }> {
  const rows = await db.booking.findMany({ where: accessWhere(access), orderBy: { startsAt: "desc" }, take: 100, select: bookingDetail });
  return splitBookings(rows.map((b) => toClientBooking(b, now)), now);
}
