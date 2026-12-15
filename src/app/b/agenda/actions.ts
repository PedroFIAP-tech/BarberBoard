"use server";

// Server Actions da Agenda: abrir comanda, não veio (e desfazer), encaixar cliente, bloquear e
// remarcar pelo arrastar (com Desfazer).
// Cada action verifica a sessão (requireStaff) e devolve { ok } ou a mensagem de erro pronta.

import { revalidatePath } from "next/cache";
import type { DayMoment } from "@/domain/agenda-day";
import type { GridColumnInput } from "@/domain/agenda-grid";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import {
  blockDaySchema,
  blockSchema,
  bookingRefSchema,
  moveBookingSchema,
  removeBlockSchema,
  walkInSchema,
  type BlockInput,
  type BookingRefInput,
  type MoveBookingInput,
  type WalkInActionInput,
} from "@/schemas/comanda";
import { columnOf, createAgendaBlock, getAgendaDays, moveBookingByStaff, removeAgendaBlock, type MovedBooking } from "@/server/agenda";
import { moveActorRole } from "@/domain/roles";
import { requireStaff } from "@/server/auth/session";
import { ComandaError, createWalkIn, openComandaFromBooking, undoBookingNoShow } from "@/server/comanda";

/** comandaId: para onde ir depois (abrir comanda, encaixe agora). */
export type AgendaActionResult = { ok: true; message: string; comandaId: string | null } | { ok: false; error: string };

const fail = (error: string): AgendaActionResult => ({ ok: false, error });

async function run(where: string, fn: () => Promise<{ message: string; comandaId?: string | null }>): Promise<AgendaActionResult> {
  let result: { message: string; comandaId?: string | null };
  try {
    result = await fn();
  } catch (error) {
    if (error instanceof ComandaError) return fail(error.message);
    logActionError("agenda", where, error);
    return fail("Não foi possível salvar agora. Tente de novo.");
  }
  revalidatePath("/", "layout");
  return { ok: true, message: result.message, comandaId: result.comandaId ?? null };
}

export async function openComandaAction(input: BookingRefInput): Promise<AgendaActionResult> {
  await requireStaff();
  const parsed = bookingRefSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Agendamento inválido.");
  return run("abrir comanda", async () => ({
    message: "Comanda aberta",
    comandaId: await openComandaFromBooking(getDb(), { bookingId: parsed.data.bookingId, now: new Date() }),
  }));
}

export async function undoNoShowAction(input: BookingRefInput): Promise<AgendaActionResult> {
  await requireStaff();
  const parsed = bookingRefSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Agendamento inválido.");
  return run("desfazer não veio", async () => {
    await undoBookingNoShow(getDb(), { bookingId: parsed.data.bookingId });
    return { message: "O cliente voltou para a agenda" };
  });
}

export async function walkInAction(input: WalkInActionInput): Promise<AgendaActionResult> {
  await requireStaff();
  const parsed = walkInSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Confira o encaixe.");
  return run("encaixar", async () => {
    const r = await createWalkIn(getDb(), { ...parsed.data, now: new Date() });
    return r.kind === "comanda" ? { message: "Comanda aberta", comandaId: r.appointmentId } : { message: "Horário marcado na agenda" };
  });
}

export async function blockAction(input: BlockInput): Promise<AgendaActionResult> {
  await requireStaff();
  const parsed = blockSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Confira o bloqueio.");
  return run("bloquear", async () => {
    await createAgendaBlock(getDb(), { ...parsed.data, reason: parsed.data.reason || null, now: new Date() });
    return { message: "Horário bloqueado" };
  });
}

export type BlockDayResult = { ok: true; moment: DayMoment; input: GridColumnInput } | { ok: false; error: string };

/** A agenda de um dia que não está na tela, para o Bloquear oferecer os trechos livres dele. */
export async function blockDayAction(input: { barberId: string; dayKey: string }): Promise<BlockDayResult> {
  await requireStaff();
  const parsed = blockDaySchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Dia inválido." };
  const { barberId, dayKey } = parsed.data;
  try {
    const [day] = await getAgendaDays(getDb(), { dayKeys: [dayKey], barberIds: [barberId], now: new Date() });
    return { ok: true, moment: day.moment, input: columnOf(day.inputs, barberId, dayKey) };
  } catch (error) {
    logActionError("agenda", "dia do bloqueio", error);
    return { ok: false, error: "Não foi possível abrir esse dia. Tente de novo." };
  }
}

export async function removeBlockAction(input: { id: string }): Promise<AgendaActionResult> {
  await requireStaff();
  const parsed = removeBlockSchema.safeParse(input);
  if (!parsed.success) return fail("Bloqueio inválido.");
  return run("remover bloqueio", async () => {
    await removeAgendaBlock(getDb(), parsed.data);
    return { message: "Bloqueio removido" };
  });
}

export type MoveActionResult = { ok: true; moved: MovedBooking } | { ok: false; error: string };

/** Remarca (arrastar) ou desfaz a remarcação. O barbeiro só move os próprios; o dono move todos. */
export async function moveBookingAction(input: MoveBookingInput): Promise<MoveActionResult> {
  const session = await requireStaff();
  const parsed = moveBookingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Confira o horário." };
  let moved: MovedBooking;
  try {
    moved = await moveBookingByStaff(getDb(), {
      ...parsed.data,
      expectedStartsAt: new Date(parsed.data.expectedStartsAt),
      actor: { role: moveActorRole(session.role), barberId: session.barberId },
      now: new Date(),
    });
  } catch (error) {
    if (error instanceof ComandaError) return { ok: false, error: error.message };
    logActionError("agenda", "remarcar", error);
    return { ok: false, error: "Não foi possível remarcar agora. Tente de novo." };
  }
  revalidatePath("/", "layout");
  return { ok: true, moved };
}
