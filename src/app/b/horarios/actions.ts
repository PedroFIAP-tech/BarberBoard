"use server";

// Horários de atendimento. Cada action verifica a sessão (requireOwner).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { shopSettingsSchema, timeOffSchema, weekSchema } from "@/schemas/schedule";
import { formText, isId } from "@/server/action-helpers";
import { requireOwner } from "@/server/auth/session";
import { addTimeOff, removeTimeOff, saveShopSettings, saveWeek, ScheduleError } from "@/server/schedule";

function back(barberId: string, params: Record<string, string>): never {
  redirect(`/b/horarios?${new URLSearchParams({ ...(isId(barberId) ? { barbeiro: barberId } : {}), ...params })}`);
}

function failure(error: unknown, where: string): string {
  if (error instanceof ScheduleError) return error.message;
  logActionError("horarios", where, error);
  return "Não foi possível salvar agora. Tente de novo.";
}

export async function saveWeekAction(barberId: string, formData: FormData) {
  await requireOwner();
  if (!isId(barberId)) back("", { erro: "Barbeiro inválido." });
  const parsed = weekSchema.safeParse(formText(formData, "week"));
  if (!parsed.success) back(barberId, { erro: parsed.error.issues[0]?.message ?? "Horários inválidos." });
  let error: string | null = null;
  try {
    await saveWeek(getDb(), barberId, parsed.data);
  } catch (e) {
    error = failure(e, "salvar horários");
  }
  revalidatePath("/", "layout");
  back(barberId, error ? { erro: error } : { ok: "Horários salvos. A agenda do app já usa os novos horários." });
}

export async function saveShopSettingsAction(barberId: string, formData: FormData) {
  await requireOwner();
  const parsed = shopSettingsSchema.safeParse({
    name: formText(formData, "name"),
    address: formText(formData, "address"),
    whatsapp: formText(formData, "whatsapp"),
    instagram: formText(formData, "instagram"),
    slotIntervalMin: formText(formData, "slotIntervalMin"),
    bookingHorizonDays: formText(formData, "bookingHorizonDays"),
  });
  if (!parsed.success) back(barberId, { erro: parsed.error.issues[0]?.message ?? "Confira os campos." });
  let error: string | null = null;
  try {
    await saveShopSettings(getDb(), parsed.data);
  } catch (e) {
    error = failure(e, "salvar configuração da agenda");
  }
  revalidatePath("/", "layout");
  back(barberId, error ? { erro: error } : { ok: "Configuração da agenda salva." });
}

export async function addTimeOffAction(barberId: string, formData: FormData) {
  await requireOwner();
  const parsed = timeOffSchema.safeParse({
    who: formText(formData, "who"),
    start: formText(formData, "start"),
    end: formText(formData, "end") || formText(formData, "start"),
    reason: formText(formData, "reason"),
  });
  if (!parsed.success) back(barberId, { erro: parsed.error.issues[0]?.message ?? "Confira a folga." });
  let error: string | null = null;
  try {
    const { who, start, end, reason } = parsed.data;
    await addTimeOff(getDb(), { barberId: who === "shop" ? null : who, startKey: start, endKey: end, reason });
  } catch (e) {
    error = failure(e, "adicionar folga");
  }
  revalidatePath("/", "layout");
  back(barberId, error ? { erro: error } : { ok: "Folga adicionada: esses dias somem da agenda do app." });
}

export async function removeTimeOffAction(barberId: string, id: string) {
  await requireOwner();
  let params: Record<string, string> = { ok: "Folga removida." };
  if (isId(id)) {
    try {
      await removeTimeOff(getDb(), id);
    } catch (e) {
      params = { erro: failure(e, "remover folga") };
    }
  }
  revalidatePath("/", "layout");
  back(barberId, params);
}
