"use server";

// Server Actions da tela Lançar. Chamadas pelo cliente com objetos (não formulários): tudo passa
// pelos schemas de src/schemas/launch.ts. Devolvem o texto do toast e o que "Desfazer" precisa.
// Cada action verifica a sessão (requireStaff).

import { requireStaff } from "@/server/auth/session";
import { revalidatePath } from "next/cache";
import { launchedMessage } from "@/domain/quick-launch";
import { instantFromDayAndTime, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { plural } from "@/lib/labels";
import { logActionError } from "@/lib/log";
import { confirmSchema, quickLaunchSchema, undoSchema, type ConfirmInput, type QuickLaunchInput, type UndoInput } from "@/schemas/launch";
import { VisitItemsError } from "@/server/appointments";
import { ConfirmationError, confirmPending, markNoShow, resolveMany, undoConfirmation } from "@/server/confirmations";
import { createQuickVisit, deleteManualVisit } from "@/server/manual-visits";

export type UndoRef = { kind: "visit" | "confirmation"; id: string };
export type LaunchActionResult = { ok: true; message: string; undo: UndoRef | null } | { ok: false; error: string };

const fail = (error: string): LaunchActionResult => ({ ok: false, error });

function known(error: unknown): string | null {
  return error instanceof ConfirmationError || error instanceof VisitItemsError ? error.message : null;
}

/** Confirma uma ou várias comandas a confirmar: forma de pagamento, Clube ou "não veio". */
export async function confirmAction(input: ConfirmInput): Promise<LaunchActionResult> {
  await requireStaff();
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Confira a escolha.");
  const { ids, choice } = parsed.data;
  const now = new Date();
  const db = getDb();
  let result: LaunchActionResult;
  try {
    if (choice === "NO_SHOW" && ids.length === 1) {
      await markNoShow(db, { id: ids[0], now });
      result = { ok: true, message: "Marcado: cliente não veio", undo: { kind: "confirmation", id: ids[0] } };
    } else if (choice !== "NO_SHOW" && ids.length === 1) {
      const r = await confirmPending(db, { id: ids[0], payment: choice, now });
      result = {
        ok: true,
        message: launchedMessage({ label: r.ruleLabel, verb: "confirmado", totalCents: r.totalCents, payment: r.payment }),
        undo: { kind: "confirmation", id: ids[0] },
      };
    } else {
      const r = await resolveMany(db, { ids, choice, now });
      const what = choice === "NO_SHOW" ? "marcadas como não veio" : "confirmadas";
      const skipped = r.skipped > 0 ? ` (${plural(r.skipped, "já estava resolvida", "já estavam resolvidas")})` : "";
      result = { ok: true, message: `${plural(r.done, "comanda", "comandas")} ${what}${skipped}`, undo: null };
    }
  } catch (error) {
    const message = known(error);
    if (!message) logActionError("lancar", "confirmar comanda", error);
    return fail(message ?? "Não foi possível salvar agora. Tente de novo.");
  }
  revalidatePath("/", "layout");
  return result;
}

/** Cliente sem agendamento: serviço + pagamento = visita MANUAL. */
export async function quickLaunchAction(input: QuickLaunchInput): Promise<LaunchActionResult> {
  await requireStaff();
  const parsed = quickLaunchSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Confira o lançamento.");
  const { requestId, barberId, option, payment, dayKey, time } = parsed.data;

  const now = new Date();
  const today = toDayKeyBR(now);
  if (dayKey > today) return fail("Não dá para lançar visita num dia que ainda não chegou.");
  // Hoje = hora do toque. Dia passado = hora escolhida; sem hora, meio-dia com horário aproximado.
  const performedAt = dayKey === today ? now : instantFromDayAndTime(dayKey, time || "12:00");
  if (!performedAt) return fail("Data ou hora inválida.");

  let message: string;
  let visitId: string;
  try {
    const r = await createQuickVisit(getDb(), {
      requestId,
      barberId,
      optionKey: option,
      payment,
      performedAt,
      performedAtApproximate: dayKey !== today && time === "",
    });
    visitId = r.visitId;
    message = launchedMessage({ label: r.option.label, verb: "lançado", totalCents: r.totalCents, payment });
  } catch (error) {
    const known_ = known(error);
    if (!known_) logActionError("lancar", "lançamento rápido", error);
    return fail(known_ ?? "Não foi possível lançar agora. Tente de novo.");
  }
  revalidatePath("/", "layout");
  return { ok: true, message, undo: { kind: "visit", id: visitId } };
}

/** Desfazer: apaga a visita criada no lançamento rápido ou volta a comanda para "a confirmar". */
export async function undoAction(input: UndoInput): Promise<LaunchActionResult> {
  await requireStaff();
  const parsed = undoSchema.safeParse(input);
  if (!parsed.success) return fail("Nada para desfazer.");
  try {
    if (parsed.data.kind === "visit") await deleteManualVisit(getDb(), parsed.data.id);
    else await undoConfirmation(getDb(), { id: parsed.data.id });
  } catch (error) {
    const message = known(error);
    if (!message) logActionError("lancar", "desfazer", error);
    return fail(message ?? "Não foi possível desfazer agora. Tente de novo.");
  }
  revalidatePath("/", "layout");
  return { ok: true, message: "Desfeito", undo: null };
}
