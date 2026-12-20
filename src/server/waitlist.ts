// Lista de espera (servidor): entrar, oferecer o horário que vagou, passar a vez, aceitar (cria o
// agendamento), recusar, sair, reavaliar prazos e as listas das telas.
//
// Regras (as contas puras estão em domain/waitlist.ts):
// - Toda mudança na lista de um dia acontece numa transação com a trava do dia (pg_advisory_xact_lock):
//   duas liberações ao mesmo tempo nunca dão a vez para a mesma pessoa duas vezes.
// - Aceitar cria o agendamento com a mesma validação do Agendar (horário livre agora) e a EXCLUDE do banco;
//   se alguém pegou antes, "esse horário já foi preenchido" e a entrada volta a aguardar (mesma posição).
// - Os prazos não dependem de cron: `processDueOffers` roda quando alguém abre Meus horários, a Agenda ou o
//   Agendar, em toda ação da lista e pela rota /api/lista-espera/tick (GitHub Actions a cada 5 min).
// - Os avisos no celular saem DEPOIS do commit; falha neles nunca desfaz a lista nem o agendamento.
// - "Não veio" não libera horário (o horário já passou ou está passando).

import { randomUUID } from "node:crypto";
import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { isWithinHorizon, resolveSlotBarber } from "@/domain/booking-rules";
import { normalizeWhatsApp } from "@/domain/phone";
import { pushSlotLabel, type PushPayload } from "@/domain/push";
import {
  candidatesFor,
  clientStatusText,
  isExpired,
  openingPushText,
  planOffer,
  queueOrder,
  queuePositions,
  WAITLIST_STATUS_LABELS,
  type OfferMode,
  type Opening,
  type WaitlistStatus,
} from "@/domain/waitlist";
import { dayBoundsBR, dayKeyFromDbDate, formatTimeBR, isValidDayKey, toDayKeyBR, toDbDate } from "@/lib/dates";
import { logActionError } from "@/lib/log";
import { freeSlotsByBarber } from "./availability";
import { hashAccessToken, newAccessToken } from "./booking-access";
import { isOverlapViolation } from "./booking";
import { notifyClientAction, pushStaff, type StaffPush } from "./notifications";
import { sendPush, type PushAudience } from "./push/send";
import { hasPushSubscription, type PushOwner } from "./push/subscriptions";
import { openRangesByDay } from "./shop";

type Tx = Prisma.TransactionClient;

export type WaitlistErrorCode = "INVALID" | "NEEDS_PUSH" | "HAS_SLOTS" | "DUPLICATE" | "NOT_FOUND" | "EXPIRED" | "TAKEN";

export class WaitlistError extends Error {
  constructor(
    message: string,
    readonly code: WaitlistErrorCode,
  ) {
    super(message);
    this.name = "WaitlistError";
  }
}

export const SLOT_FILLED_MESSAGE = "Esse horário já foi preenchido. Você continua na lista, no mesmo lugar.";

/** Quem está pedindo: profile (com conta), chave do aparelho (sem conta) e o cadastro da conta. */
export type WaitlistAccess = { profileId: string | null; deviceKeyHash: string | null; customerId: string | null };

function accessWhere(a: WaitlistAccess): Prisma.WaitlistEntryWhereInput {
  const or: Prisma.WaitlistEntryWhereInput[] = [];
  if (a.profileId) or.push({ profileId: a.profileId });
  if (a.deviceKeyHash) or.push({ deviceKeyHash: a.deviceKeyHash });
  if (a.customerId) or.push({ customerId: a.customerId });
  return or.length > 0 ? { OR: or } : { id: { in: [] } };
}

const audienceOf = (e: { profileId: string | null; deviceKeyHash: string | null }): PushAudience =>
  e.profileId ? { profileIds: [e.profileId] } : { deviceKeyHashes: e.deviceKeyHash ? [e.deviceKeyHash] : [] };

type QueuedPush = { audience: PushAudience; payload: PushPayload };

async function sendAll(db: PrismaClient, pushes: QueuedPush[], now: Date): Promise<void> {
  await Promise.all(pushes.map((p) => sendPush(db, p.audience, p.payload, now)));
}

async function settingsOf(db: PrismaClient | Tx) {
  const s = await db.shopSettings.findUnique({ where: { id: 1 }, select: { slotIntervalMin: true, bookingHorizonDays: true } });
  return { stepMin: s?.slotIntervalMin ?? 15, horizonDays: s?.bookingHorizonDays ?? 30 };
}

/** Trava da lista de um dia até o fim da transação. */
async function lockDay(tx: Tx, dayKey: string): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`waitlist:${dayKey}`}))::text AS locked`;
}

const minuteOfDay = (dayKey: string, at: Date) => Math.round((at.getTime() - dayBoundsBR(dayKey).start.getTime()) / 60_000);

const TX = { timeout: 20_000, maxWait: 10_000 } as const;

const CLEAR_OFFER = { offerBarberId: null, offerStartsAt: null, offerExpiresAt: null, offerMode: null } as const;

// ─── Entrar ─────────────────────────────────────────────────────────────────

export type JoinInput = {
  dayKey: string;
  serviceId: string;
  /** null = qualquer barbeiro. */
  barberId: string | null;
  name: string;
  whatsapp: string;
  /** Cliente da conta (CLIENT com cadastro); null = sem conta. */
  accountCustomerId: string | null;
  /** Dono dos avisos deste aparelho (profile ou chave do aparelho). */
  owner: PushOwner;
  /** Endpoint da inscrição de push deste aparelho (a lista exige avisos ligados). */
  pushEndpoint: string | null;
};

/** Entra na lista de um dia sem horário livre para o serviço (e o barbeiro, ou qualquer um). */
export async function joinWaitlist(db: PrismaClient, input: JoinInput, now: Date = new Date()): Promise<{ id: string }> {
  if (!(await hasPushSubscription(db, input.owner, input.pushEndpoint))) {
    throw new WaitlistError("Ligue os avisos no celular neste aparelho para entrar na lista: é por eles que avisamos quando liberar.", "NEEDS_PUSH");
  }
  const service = await db.service.findFirst({ where: { id: input.serviceId, active: true, durationMin: { not: null } }, select: { id: true, durationMin: true } });
  if (!service) throw new WaitlistError("Esse serviço não está mais disponível.", "INVALID");
  if (input.barberId && !(await db.barber.count({ where: { id: input.barberId, active: true } }))) throw new WaitlistError("Barbeiro não encontrado.", "INVALID");
  const durationMin = service.durationMin!;

  const { stepMin, horizonDays } = await settingsOf(db);
  const todayKey = toDayKeyBR(now);
  if (!isValidDayKey(input.dayKey) || !isWithinHorizon(input.dayKey, todayKey, horizonDays)) throw new WaitlistError("Escolha um dia dentro da agenda aberta.", "INVALID");
  // Dia aberto (alguém trabalha e cabe o serviço), mas sem nenhum horário livre agora.
  const [open] = await openRangesByDay(db, input.dayKey, 1, input.barberId ?? undefined);
  if (!open?.byBarber.some((b) => b.ranges.some((r) => r.end - r.start >= durationMin))) throw new WaitlistError("A barbearia não atende nesse dia.", "INVALID");
  const free = await freeSlotsByBarber(db, { dayKey: input.dayKey, durationMin, barberId: input.barberId ?? undefined, now, stepMin });
  if (free.some((b) => b.slots.length > 0)) throw new WaitlistError("Ainda tem horário livre neste dia: escolha um na lista.", "HAS_SLOTS");

  let customerId: string;
  if (input.accountCustomerId) {
    const account = await db.customer.findUnique({ where: { id: input.accountCustomerId }, select: { id: true } });
    if (!account) throw new WaitlistError("Cadastro não encontrado. Entre de novo.", "INVALID");
    customerId = account.id;
  } else {
    const name = input.name.replace(/\s+/g, " ").trim();
    if (name.length < 2 || name.length > 80) throw new WaitlistError("Informe seu nome.", "INVALID");
    const whatsapp = normalizeWhatsApp(input.whatsapp);
    if (!whatsapp) throw new WaitlistError("Informe um WhatsApp válido, com DDD. Ex.: (11) 98765-4321.", "INVALID");
    // Mesmo WhatsApp = mesmo cliente (o nome já cadastrado não muda).
    customerId = (await db.customer.upsert({ where: { whatsapp }, create: { name, whatsapp, origin: "BOOKING" }, update: {}, select: { id: true } })).id;
  }

  try {
    const entry = await db.waitlistEntry.create({
      data: {
        customerId,
        profileId: input.owner.profileId,
        deviceKeyHash: input.owner.profileId ? null : input.owner.deviceKeyHash,
        day: toDbDate(input.dayKey),
        serviceId: service.id,
        barberId: input.barberId,
        durationMin,
        joinedAt: now,
      },
      select: { id: true },
    });
    return entry;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      throw new WaitlistError("Você já está na lista de espera deste dia.", "DUPLICATE");
    }
    throw error;
  }
}

// ─── Oferecer o horário que vagou ──────────────────────────────────────────

const entrySelect = {
  id: true,
  joinedAt: true,
  status: true,
  barberId: true,
  durationMin: true,
  profileId: true,
  deviceKeyHash: true,
  offerBarberId: true,
  offerStartsAt: true,
  offerMode: true,
} satisfies Prisma.WaitlistEntrySelect;

/** Dá a vez (ou, sem fila, a chance a todos) do horário que vagou, dentro da transação travada. */
async function offerOpening(tx: Tx, dayKey: string, opening: Opening, now: Date): Promise<QueuedPush[]> {
  if (opening.startsAt.getTime() <= now.getTime()) return [];
  const entries = await tx.waitlistEntry.findMany({ where: { day: toDbDate(dayKey), status: { in: ["WAITING", "OFFERED"] } }, select: entrySelect });
  // Esse horário já está oferecido a alguém (vagou, foi pego e vagou de novo): não oferece duas vezes.
  if (entries.some((e) => e.status === "OFFERED" && e.offerBarberId === opening.barberId && e.offerStartsAt?.getTime() === opening.startsAt.getTime())) return [];
  const waiting = entries.filter((e) => e.status === "WAITING");
  if (waiting.length === 0) return [];

  const { stepMin } = await settingsOf(tx);
  const startMin = minuteOfDay(dayKey, opening.startsAt);
  const fits = new Map<number, boolean>();
  for (const durationMin of new Set(waiting.map((e) => e.durationMin))) {
    const [slots] = await freeSlotsByBarber(tx, { dayKey, durationMin, barberId: opening.barberId, now, stepMin });
    fits.set(durationMin, !!slots?.slots.includes(startMin));
  }
  const candidates = candidatesFor(entries, opening, (d) => fits.get(d) ?? false);
  const plan = planOffer(candidates, opening, now);
  if (!plan) return [];

  for (const e of plan.offered) {
    await tx.waitlistEntry.updateMany({
      where: { id: e.id, status: "WAITING" },
      data: { status: "OFFERED", offerBarberId: opening.barberId, offerStartsAt: opening.startsAt, offerExpiresAt: plan.deadline, offerMode: plan.mode },
    });
  }

  const slot = pushSlotLabel(opening.startsAt);
  const positions = queuePositions(entries);
  const offeredIds = new Set(plan.offered.map((e) => e.id));
  const firstOffered = positions.get(plan.offered[0].id);
  const url = "/meus-horarios";
  return candidates.map((e) => ({
    audience: audienceOf(e),
    payload: {
      ...openingPushText({ slot, mode: plan.mode, role: offeredIds.has(e.id) ? "offered" : "waiting", position: positions.get(e.id), offeredPosition: firstOffered }),
      url,
      tag: `lista-${dayKey}`,
    },
  }));
}

/** Passa a vez de quem recusou, saiu ou deixou expirar para o próximo que cabe no mesmo horário. */
async function passTurn(tx: Tx, from: { offerBarberId: string | null; offerStartsAt: Date | null; offerMode: OfferMode | null }, dayKey: string, now: Date): Promise<QueuedPush[]> {
  if (from.offerMode !== "QUEUE" || !from.offerBarberId || !from.offerStartsAt) return [];
  return offerOpening(tx, dayKey, { barberId: from.offerBarberId, startsAt: from.offerStartsAt }, now);
}

/**
 * Um horário vagou (cancelamento do cliente ou do barbeiro, remarcação). Chamado DEPOIS do commit da
 * ação; nunca lança: falha aqui não desfaz o cancelamento.
 */
export async function releaseSlot(db: PrismaClient, opening: Opening, now: Date = new Date()): Promise<void> {
  try {
    if (opening.startsAt.getTime() <= now.getTime()) return;
    const dayKey = toDayKeyBR(opening.startsAt);
    if (!(await db.waitlistEntry.count({ where: { day: toDbDate(dayKey), status: "WAITING" } }))) return;
    const pushes = await db.$transaction(async (tx) => {
      await lockDay(tx, dayKey);
      return offerOpening(tx, dayKey, opening, now);
    }, TX);
    await sendAll(db, pushes, now);
  } catch (error) {
    logActionError("lista-espera", "horário vagou", error);
  }
}

// ─── Prazos ─────────────────────────────────────────────────────────────────

/**
 * Reavalia os prazos: vez vencida (fila) → expira e passa para o próximo; oferta "sem fila" cujo horário
 * começou → volta a aguardar; dia que passou → a entrada expira. Devolve quantas vezes venceram.
 */
export async function processDueOffers(db: PrismaClient, now: Date = new Date(), onlyDayKey?: string): Promise<number> {
  const todayKey = toDayKeyBR(now);
  await db.waitlistEntry.updateMany({
    where: { day: { lt: toDbDate(todayKey) }, status: { in: ["WAITING", "OFFERED"] } },
    data: { status: "EXPIRED", resolvedAt: now },
  });
  const due = await db.waitlistEntry.findMany({
    where: { status: "OFFERED", offerExpiresAt: { lte: now }, ...(onlyDayKey ? { day: toDbDate(onlyDayKey) } : {}) },
    select: { day: true },
    distinct: ["day"],
  });
  let expired = 0;
  for (const { day } of due) {
    const dayKey = dayKeyFromDbDate(day);
    const pushes = await db.$transaction(async (tx) => {
      await lockDay(tx, dayKey);
      const rows = await tx.waitlistEntry.findMany({ where: { day, status: "OFFERED", offerExpiresAt: { lte: now } }, select: entrySelect, orderBy: { joinedAt: "asc" } });
      const out: QueuedPush[] = [];
      for (const e of rows) {
        if (e.offerMode === "FIRST") {
          await tx.waitlistEntry.update({ where: { id: e.id }, data: { status: "WAITING", ...CLEAR_OFFER } });
          continue;
        }
        await tx.waitlistEntry.update({ where: { id: e.id }, data: { status: "EXPIRED", resolvedAt: now } });
        expired++;
        out.push(...(await passTurn(tx, e, dayKey, now)));
      }
      return out;
    }, TX);
    await sendAll(db, pushes, now);
  }
  return expired;
}

/** Versão que nunca lança (para as telas: abrir a tela não pode quebrar por causa da lista). */
export async function refreshWaitlist(db: PrismaClient, now: Date = new Date(), onlyDayKey?: string): Promise<void> {
  try {
    await processDueOffers(db, now, onlyDayKey);
  } catch (error) {
    logActionError("lista-espera", "reavaliar prazos", error);
  }
}

// ─── Responder (aceitar, recusar) e sair ───────────────────────────────────

async function findOwnEntry(db: PrismaClient | Tx, id: string, access: WaitlistAccess) {
  if (typeof id !== "string" || id.length > 64) return null;
  return db.waitlistEntry.findFirst({ where: { id, ...accessWhere(access) }, select: { ...entrySelect, day: true, customerId: true, serviceId: true, offerExpiresAt: true } });
}

export type AcceptedOffer = { bookingId: string; startsAt: Date; barberName: string; /** Sem conta: token do agendamento para o cookie do aparelho. */ accessToken: string | null };

/** Aceita a vez: cria o agendamento na hora (mesma validação do Agendar + EXCLUDE do banco). */
export async function acceptOffer(db: PrismaClient, input: { entryId: string; access: WaitlistAccess }, now: Date = new Date()): Promise<AcceptedOffer> {
  const before = await findOwnEntry(db, input.entryId, input.access);
  if (!before) throw new WaitlistError("Entrada da lista não encontrada neste aparelho.", "NOT_FOUND");
  const dayKey = dayKeyFromDbDate(before.day);
  await processDueOffers(db, now, dayKey);

  let push: StaffPush | null = null;
  try {
    const result = await db.$transaction(async (tx) => {
      await lockDay(tx, dayKey);
      const entry = await findOwnEntry(tx, input.entryId, input.access);
      if (!entry) throw new WaitlistError("Entrada da lista não encontrada neste aparelho.", "NOT_FOUND");
      if (entry.status === "EXPIRED") throw new WaitlistError("O prazo de 30 min acabou e a vez passou para o próximo da fila.", "EXPIRED");
      // Voltou a aguardar enquanto respondia: outro da lista (sem fila) pegou o horário antes.
      if (entry.status === "WAITING") throw new WaitlistError(SLOT_FILLED_MESSAGE, "TAKEN");
      if (entry.status !== "OFFERED" || !entry.offerStartsAt || !entry.offerBarberId) throw new WaitlistError("Essa vez não está mais com você.", "INVALID");
      if (isExpired(entry.offerExpiresAt, now)) throw new WaitlistError("O prazo acabou e a vez passou para o próximo da fila.", "EXPIRED");

      const { stepMin } = await settingsOf(tx);
      const startMin = minuteOfDay(dayKey, entry.offerStartsAt);
      const perBarber = await freeSlotsByBarber(tx, { dayKey, durationMin: entry.durationMin, barberId: entry.barberId ?? undefined, now, stepMin });
      const barberId = resolveSlotBarber(perBarber, startMin, { anyBarber: entry.barberId === null, preferredBarberId: entry.offerBarberId });
      if (!barberId) throw new WaitlistError(SLOT_FILLED_MESSAGE, "TAKEN");

      const service = await tx.service.findUniqueOrThrow({ where: { id: entry.serviceId }, select: { defaultPriceCents: true } });
      // Sem conta: o agendamento ganha um token para aparecer em Meus horários deste aparelho.
      const ownAccount = !!input.access.customerId && input.access.customerId === entry.customerId;
      const accessToken = ownAccount ? null : newAccessToken();
      const startsAt = entry.offerStartsAt;
      const booking = await tx.booking.create({
        data: {
          customerId: entry.customerId,
          barberId,
          serviceId: entry.serviceId,
          startsAt,
          endsAt: new Date(startsAt.getTime() + entry.durationMin * 60_000),
          priceCents: service.defaultPriceCents,
          durationMin: entry.durationMin,
          origin: "CLIENT_APP",
          accessTokenHash: accessToken ? hashAccessToken(accessToken) : null,
          requestId: randomUUID(),
        },
        select: { id: true, startsAt: true, barber: { select: { name: true } } },
      });
      await tx.waitlistEntry.update({ where: { id: entry.id }, data: { status: "ACCEPTED", bookingId: booking.id, resolvedAt: now, ...CLEAR_OFFER } });
      // Quem mais tinha esse horário oferecido (sem fila) volta a aguardar.
      await tx.waitlistEntry.updateMany({
        where: { day: entry.day, status: "OFFERED", offerStartsAt: startsAt, offerBarberId: entry.offerBarberId, id: { not: entry.id } },
        data: { status: "WAITING", ...CLEAR_OFFER },
      });
      push = await notifyClientAction(tx, { kind: "BOOKED", bookingId: booking.id, actor: "CLIENT", now });
      return { bookingId: booking.id, startsAt: booking.startsAt, barberName: booking.barber.name, accessToken };
    }, TX);
    await pushStaff(db, push, now);
    return result;
  } catch (error) {
    const taken = isOverlapViolation(error) || (error instanceof WaitlistError && error.code === "TAKEN");
    if (!taken) throw error;
    // Alguém pegou antes: a entrada volta a aguardar, no mesmo lugar da fila.
    await db.waitlistEntry.updateMany({ where: { id: input.entryId, status: "OFFERED" }, data: { status: "WAITING", ...CLEAR_OFFER } });
    throw new WaitlistError(SLOT_FILLED_MESSAGE, "TAKEN");
  }
}

/** Recusa a vez: sai da lista e, na fila, a vez passa para o próximo. */
export async function declineOffer(db: PrismaClient, input: { entryId: string; access: WaitlistAccess }, now: Date = new Date()): Promise<void> {
  await finish(db, input, "DECLINED", now);
}

/** Sai da lista (se estava com a vez, ela passa para o próximo). */
export async function leaveWaitlist(db: PrismaClient, input: { entryId: string; access: WaitlistAccess }, now: Date = new Date()): Promise<void> {
  await finish(db, input, "LEFT", now);
}

async function finish(db: PrismaClient, input: { entryId: string; access: WaitlistAccess }, status: "DECLINED" | "LEFT", now: Date): Promise<void> {
  const before = await findOwnEntry(db, input.entryId, input.access);
  if (!before) throw new WaitlistError("Entrada da lista não encontrada neste aparelho.", "NOT_FOUND");
  const dayKey = dayKeyFromDbDate(before.day);
  await processDueOffers(db, now, dayKey);
  const pushes = await db.$transaction(async (tx) => {
    await lockDay(tx, dayKey);
    const entry = await findOwnEntry(tx, input.entryId, input.access);
    if (!entry || (entry.status !== "WAITING" && entry.status !== "OFFERED")) return [];
    if (status === "DECLINED" && entry.status !== "OFFERED") throw new WaitlistError("Essa vez não está mais com você.", "INVALID");
    await tx.waitlistEntry.update({ where: { id: entry.id }, data: { status, resolvedAt: now, ...CLEAR_OFFER } });
    return entry.status === "OFFERED" ? passTurn(tx, entry, dayKey, now) : [];
  }, TX);
  await sendAll(db, pushes, now);
}

// ─── Telas ──────────────────────────────────────────────────────────────────

export type WaitlistOfferView = { time: string; barberName: string; deadline: Date; mode: OfferMode };

export type ClientWaitlistItem = {
  id: string;
  dayKey: string;
  serviceName: string;
  barberName: string | null;
  status: WaitlistStatus;
  position: number;
  text: string;
  offer: WaitlistOfferView | null;
};

async function dayQueues(db: PrismaClient, days: Date[]) {
  const rows = await db.waitlistEntry.findMany({
    where: { day: { in: days }, status: { in: ["WAITING", "OFFERED"] } },
    select: { id: true, day: true, joinedAt: true, status: true, offerMode: true },
  });
  const byDay = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = dayKeyFromDbDate(r.day);
    byDay.set(key, [...(byDay.get(key) ?? []), r]);
  }
  return byDay;
}

/** As entradas ativas deste cliente/aparelho (de hoje em diante), com a posição e o texto da situação. */
export async function listClientWaitlist(db: PrismaClient, access: WaitlistAccess, now: Date = new Date()): Promise<ClientWaitlistItem[]> {
  const today = toDbDate(toDayKeyBR(now));
  const mine = await db.waitlistEntry.findMany({
    where: { ...accessWhere(access), status: { in: ["WAITING", "OFFERED"] }, day: { gte: today } },
    orderBy: [{ day: "asc" }, { joinedAt: "asc" }],
    select: {
      id: true,
      day: true,
      status: true,
      offerMode: true,
      offerStartsAt: true,
      offerExpiresAt: true,
      service: { select: { name: true } },
      barber: { select: { name: true } },
      offerBarber: { select: { name: true } },
    },
  });
  if (mine.length === 0) return [];
  const queues = await dayQueues(db, [...new Set(mine.map((m) => m.day.getTime()))].map((t) => new Date(t)));
  return mine.map((m) => {
    const dayKey = dayKeyFromDbDate(m.day);
    const queue = queues.get(dayKey) ?? [];
    const positions = queuePositions(queue);
    const position = positions.get(m.id) ?? 1;
    const holder = queueOrder(queue).find((q) => q.status === "OFFERED" && q.offerMode === "QUEUE");
    const offer =
      m.status === "OFFERED" && m.offerStartsAt && m.offerExpiresAt && m.offerMode
        ? { time: formatTimeBR(m.offerStartsAt), barberName: m.offerBarber?.name ?? "", deadline: m.offerExpiresAt, mode: m.offerMode }
        : null;
    return {
      id: m.id,
      dayKey,
      serviceName: m.service.name,
      barberName: m.barber?.name ?? null,
      status: m.status,
      position,
      offer,
      text: clientStatusText({ position, status: m.status, mode: m.offerMode, deadline: m.offerExpiresAt, offeredPosition: holder ? (positions.get(holder.id) ?? null) : null }, now),
    };
  });
}

export type DayWaitlistItem = {
  id: string;
  position: number;
  customerName: string;
  serviceName: string;
  barberName: string | null;
  status: WaitlistStatus;
  statusLabel: string;
  offer: WaitlistOfferView | null;
};

/** Lista de espera de um dia, na ordem da fila (Agenda, visão Dia). Dia que passou: vazia. */
export async function listDayWaitlist(db: PrismaClient, dayKey: string, now: Date = new Date()): Promise<DayWaitlistItem[]> {
  if (!isValidDayKey(dayKey) || dayKey < toDayKeyBR(now)) return [];
  const rows = await db.waitlistEntry.findMany({
    where: { day: toDbDate(dayKey), status: { in: ["WAITING", "OFFERED"] } },
    select: {
      id: true,
      joinedAt: true,
      status: true,
      offerMode: true,
      offerStartsAt: true,
      offerExpiresAt: true,
      customer: { select: { name: true } },
      service: { select: { name: true } },
      barber: { select: { name: true } },
      offerBarber: { select: { name: true } },
    },
  });
  return queueOrder(rows).map((r, i) => ({
    id: r.id,
    position: i + 1,
    customerName: r.customer.name,
    serviceName: r.service.name,
    barberName: r.barber?.name ?? null,
    status: r.status,
    statusLabel: WAITLIST_STATUS_LABELS[r.status],
    offer:
      r.status === "OFFERED" && r.offerStartsAt && r.offerExpiresAt && r.offerMode
        ? { time: formatTimeBR(r.offerStartsAt), barberName: r.offerBarber?.name ?? "", deadline: r.offerExpiresAt, mode: r.offerMode }
        : null,
  }));
}

/** Este cliente/aparelho já está na lista ativa deste dia? (Agendar mostra o aviso em vez do botão.) */
export async function isOnWaitlist(db: PrismaClient, access: WaitlistAccess, dayKey: string): Promise<boolean> {
  if (!isValidDayKey(dayKey)) return false;
  return (await db.waitlistEntry.count({ where: { ...accessWhere(access), day: toDbDate(dayKey), status: { in: ["WAITING", "OFFERED"] } } })) > 0;
}
