"use server";

// Server Actions da Agenda: abrir comanda, não veio (e desfazer), encaixar cliente e bloquear.
// Cada action verifica a sessão (requireStaff) e devolve { ok } ou a mensagem de erro pronta.

import { revalidatePath } from "next/cache";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { blockSchema, bookingRefSchema, removeBlockSchema, walkInSchema, type BlockInput, type BookingRefInput, type WalkInActionInput } from "@/schemas/comanda";
import { createAgendaBlock, removeAgendaBlock } from "@/server/agenda";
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

export async function removeBlockAction(input: { id: string }): Promise<AgendaActionResult> {
  await requireStaff();
  const parsed = removeBlockSchema.safeParse(input);
  if (!parsed.success) return fail("Bloqueio inválido.");
  return run("remover bloqueio", async () => {
    await removeAgendaBlock(getDb(), parsed.data);
    return { message: "Bloqueio removido" };
  });
}
