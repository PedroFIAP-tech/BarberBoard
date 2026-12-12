// Horários de atendimento (/b/horarios): faixas por barbeiro e dia da semana (WorkingHours), folgas e
// férias (ScheduleBlock TIME_OFF, de um barbeiro ou da barbearia toda) e a configuração da agenda
// (ShopSettings). Faixas do mesmo dia não se sobrepõem: validadas aqui (domain/work-week) e, por
// garantia, pela EXCLUDE "working_hours_no_overlap" do banco.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { MinuteRange } from "@/domain/availability";
import { validateWeek, type WorkDay } from "@/domain/work-week";
import { normalizeWhatsApp } from "@/domain/phone";
import { dayBoundsBR, isValidDayKey, shiftDayKey, toDayKeyBR } from "@/lib/dates";
import { freezeClosedGoalMonths } from "./goals";

type Db = PrismaClient | Prisma.TransactionClient;

export class ScheduleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScheduleError";
  }
}

/** Passos aceitos pelo banco (CHECK shop_settings_single_row). */
export const SLOT_INTERVALS = [5, 10, 15, 20, 30, 60] as const;

const pgCode = (e: unknown): string => {
  const meta = (e as { meta?: { code?: string; driverAdapterError?: { cause?: { originalCode?: string } } } })?.meta;
  const text = e instanceof Error ? e.message : String(e);
  return meta?.code ?? meta?.driverAdapterError?.cause?.originalCode ?? /\b(23P01)\b/.exec(text)?.[1] ?? "";
};

export type TimeOffRow = { id: string; barberId: string | null; barberName: string | null; startKey: string; endKey: string; reason: string | null };

export type ShopSettingsView = {
  name: string;
  address: string | null;
  /** Só dígitos, com DDI (5511943266755). */
  whatsapp: string | null;
  /** Sem o "@". */
  instagram: string | null;
  slotIntervalMin: number;
  bookingHorizonDays: number;
};

/** Antes de mudar Horários ou folgas: congela os dias de trabalho das metas dos meses já fechados. */
const freezeGoals = (db: Db) => freezeClosedGoalMonths(db, toDayKeyBR(new Date()));

export async function listBarbers(db: Db) {
  return db.barber.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

/** Faixas da semana do barbeiro: um item por dia (0–6), sem faixa = fechado. */
export async function getWeek(db: Db, barberId: string): Promise<WorkDay[]> {
  const rows = await db.workingHours.findMany({ where: { barberId }, orderBy: [{ weekday: "asc" }, { startMin: "asc" }], select: { weekday: true, startMin: true, endMin: true } });
  return Array.from({ length: 7 }, (_, weekday) => ({
    weekday,
    ranges: rows.filter((r) => r.weekday === weekday).map((r) => ({ start: r.startMin, end: r.endMin })),
  }));
}

/**
 * Troca a semana inteira do barbeiro (dias que não vierem ficam como estão). Erros em pt-BR com o
 * nome do dia; se o banco recusar por sobreposição (EXCLUDE), a mensagem é a mesma da tela.
 */
export async function saveWeek(db: PrismaClient, barberId: string, days: WorkDay[]): Promise<void> {
  const errors = validateWeek(days);
  if (errors.length > 0) throw new ScheduleError(errors.join(". ") + ".");
  const barber = await db.barber.findUnique({ where: { id: barberId }, select: { id: true } });
  if (!barber) throw new ScheduleError("Barbeiro não encontrado.");
  await freezeGoals(db);
  try {
    await db.$transaction(async (tx) => {
      await tx.workingHours.deleteMany({ where: { barberId, weekday: { in: days.map((d) => d.weekday) } } });
      const rows = days.flatMap((d) => d.ranges.map((r: MinuteRange) => ({ barberId, weekday: d.weekday, startMin: r.start, endMin: r.end })));
      if (rows.length > 0) await tx.workingHours.createMany({ data: rows });
    });
  } catch (error) {
    if (pgCode(error) === "23P01") throw new ScheduleError("Há faixas de horário que se sobrepõem no mesmo dia.");
    throw error;
  }
}

export async function getShopSettings(db: Db): Promise<ShopSettingsView> {
  const s = await db.shopSettings.findUnique({
    where: { id: 1 },
    select: { name: true, address: true, whatsapp: true, instagram: true, slotIntervalMin: true, bookingHorizonDays: true },
  });
  return s ?? { name: "Barbearia PH", address: null, whatsapp: null, instagram: null, slotIntervalMin: 15, bookingHorizonDays: 30 };
}

export async function saveShopSettings(db: Db, data: ShopSettingsView): Promise<void> {
  if (!SLOT_INTERVALS.includes(data.slotIntervalMin as (typeof SLOT_INTERVALS)[number])) throw new ScheduleError("Intervalo inválido.");
  if (!Number.isInteger(data.bookingHorizonDays) || data.bookingHorizonDays < 1 || data.bookingHorizonDays > 365) {
    throw new ScheduleError("Agenda aberta de 1 a 365 dias à frente.");
  }
  const name = data.name.trim();
  if (!name) throw new ScheduleError("Informe o nome da barbearia.");
  let whatsapp: string | null = null;
  if (data.whatsapp?.trim()) {
    const e164 = normalizeWhatsApp(data.whatsapp);
    if (!e164) throw new ScheduleError("WhatsApp da barbearia inválido: use DDD + número, ex.: 11 94326-6755.");
    whatsapp = e164.slice(1); // só dígitos com DDI

  }
  const instagram = data.instagram?.trim().replace(/^@/, "") || null;
  if (instagram && !/^[A-Za-z0-9._]{1,30}$/.test(instagram)) throw new ScheduleError("Instagram inválido: só letras, números, ponto e _ (sem espaços).");
  const fields = {
    name,
    address: data.address?.trim() || null,
    whatsapp,
    instagram,
    slotIntervalMin: data.slotIntervalMin,
    bookingHorizonDays: data.bookingHorizonDays,
  };
  await db.shopSettings.upsert({ where: { id: 1 }, create: { id: 1, ...fields }, update: fields });
}

/** Folgas e férias que ainda não acabaram (do barbeiro e da barbearia toda), em ordem. */
export async function listTimeOff(db: Db, { barberId, now }: { barberId: string | null; now: Date }): Promise<TimeOffRow[]> {
  const rows = await db.scheduleBlock.findMany({
    where: { kind: "TIME_OFF", endsAt: { gt: now }, ...(barberId ? { OR: [{ barberId }, { barberId: null }] } : {}) },
    orderBy: { startsAt: "asc" },
    select: { id: true, barberId: true, startsAt: true, endsAt: true, reason: true, barber: { select: { name: true } } },
  });
  return rows.map((r) => ({
    id: r.id,
    barberId: r.barberId,
    barberName: r.barber?.name ?? null,
    startKey: toDayKeyBR(r.startsAt),
    // endsAt é a meia-noite do dia seguinte ao último dia de folga.
    endKey: toDayKeyBR(new Date(r.endsAt.getTime() - 1)),
    reason: r.reason,
  }));
}

/** Folga de dias inteiros (Brasília), do primeiro ao último dia, inclusive. barberId null = barbearia toda. */
export async function addTimeOff(db: Db, data: { barberId: string | null; startKey: string; endKey: string; reason: string | null }): Promise<string> {
  if (!isValidDayKey(data.startKey) || !isValidDayKey(data.endKey)) throw new ScheduleError("Data inválida.");
  if (data.endKey < data.startKey) throw new ScheduleError("O último dia da folga precisa ser depois do primeiro.");
  if (data.barberId && !(await db.barber.findUnique({ where: { id: data.barberId }, select: { id: true } }))) throw new ScheduleError("Barbeiro não encontrado.");
  await freezeGoals(db);
  const created = await db.scheduleBlock.create({
    data: {
      kind: "TIME_OFF",
      barberId: data.barberId,
      startsAt: dayBoundsBR(data.startKey).start,
      endsAt: dayBoundsBR(shiftDayKey(data.endKey, 1)).start,
      reason: data.reason,
    },
    select: { id: true },
  });
  return created.id;
}

export async function removeTimeOff(db: Db, id: string): Promise<void> {
  await freezeGoals(db);
  await db.scheduleBlock.deleteMany({ where: { id, kind: "TIME_OFF" } });
}
