"use server";

// Server Actions da Comanda. Chamadas pelo cliente com objetos (validados por schemas/comanda.ts).
// Cada action verifica a sessão (requireStaff) e devolve { ok } ou a mensagem de erro pronta.

import { revalidatePath } from "next/cache";
import { formatBRL } from "@/lib/money";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import {
  addItemSchema,
  bookingRefSchema,
  comandaRefSchema,
  discountSchema,
  finalizeSchema,
  removeItemSchema,
  type AddItemInput,
  type BookingRefInput,
  type DiscountInput,
  type FinalizeActionInput,
  type RemoveItemInput,
} from "@/schemas/comanda";
import { requireStaff } from "@/server/auth/session";
import {
  addComandaItem,
  ComandaError,
  discardWalkIn,
  finalizeComanda,
  markBookingNoShow,
  removeComandaItem,
  setComandaDiscount,
  undoFinalize,
} from "@/server/comanda";

export type ComandaActionResult = { ok: true; message: string } | { ok: false; error: string };

const fail = (error: string): ComandaActionResult => ({ ok: false, error });

function issue(error: { issues: { message: string }[] }) {
  return fail(error.issues[0]?.message ?? "Confira os dados.");
}

async function run(where: string, fn: () => Promise<string>): Promise<ComandaActionResult> {
  let message: string;
  try {
    message = await fn();
  } catch (error) {
    if (error instanceof ComandaError) return fail(error.message);
    logActionError("comanda", where, error);
    return fail("Não foi possível salvar agora. Tente de novo.");
  }
  revalidatePath("/", "layout");
  return { ok: true, message };
}

export async function addItemAction(input: AddItemInput): Promise<ComandaActionResult> {
  await requireStaff();
  const parsed = addItemSchema.safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  return run("adicionar item", async () => {
    await addComandaItem(getDb(), parsed.data);
    return "Item adicionado";
  });
}

export async function removeItemAction(input: RemoveItemInput): Promise<ComandaActionResult> {
  await requireStaff();
  const parsed = removeItemSchema.safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  return run("tirar item", async () => {
    await removeComandaItem(getDb(), parsed.data);
    return "Item retirado";
  });
}

export async function discountAction(input: DiscountInput): Promise<ComandaActionResult> {
  await requireStaff();
  const parsed = discountSchema.safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  return run("desconto", async () => {
    await setComandaDiscount(getDb(), parsed.data);
    return parsed.data.discountCents === 0 ? "Desconto retirado" : `Desconto de ${formatBRL(parsed.data.discountCents)}`;
  });
}

export async function finalizeAction(input: FinalizeActionInput): Promise<ComandaActionResult> {
  await requireStaff();
  const parsed = finalizeSchema.safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  return run("finalizar", async () => {
    const r = await finalizeComanda(getDb(), { ...parsed.data, now: new Date() });
    if (r.club) return "Comanda finalizada no clube";
    const methods = [...new Set(r.methods)].map((m) => PAYMENT_METHOD_LABELS[m]).join(" + ");
    return `Comanda finalizada: ${formatBRL(r.totalCents)}${methods ? ` no ${methods}` : ""}`;
  });
}

export async function undoFinalizeAction(input: { id: string }): Promise<ComandaActionResult> {
  await requireStaff();
  const parsed = comandaRefSchema.safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  return run("desfazer finalização", async () => {
    await undoFinalize(getDb(), { id: parsed.data.id, now: new Date() });
    return "Finalização desfeita: a comanda está aberta de novo";
  });
}

/** "Cliente não veio" a partir da comanda (ou da agenda): agendamento → NO_SHOW. */
export async function noShowAction(input: BookingRefInput): Promise<ComandaActionResult> {
  await requireStaff();
  const parsed = bookingRefSchema.safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  return run("não veio", async () => {
    await markBookingNoShow(getDb(), { bookingId: parsed.data.bookingId, now: new Date() });
    return "Marcado: cliente não veio";
  });
}

/** Descartar um encaixe aberto por engano. */
export async function discardAction(input: { id: string }): Promise<ComandaActionResult> {
  await requireStaff();
  const parsed = comandaRefSchema.safeParse(input);
  if (!parsed.success) return issue(parsed.error);
  return run("descartar encaixe", async () => {
    await discardWalkIn(getDb(), { id: parsed.data.id, now: new Date() });
    return "Encaixe descartado";
  });
}
