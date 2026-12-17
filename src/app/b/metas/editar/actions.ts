"use server";

// Metas do mês: salvar (upsert por barbeiro e mês). Só o dono.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { goalSchema, unitGoalSchema } from "@/schemas/goals";
import { formText } from "@/server/action-helpers";
import { requireOwner } from "@/server/auth/session";
import { GoalError, saveGoal, saveUnitGoal } from "@/server/goals";

export type GoalFormState = { error: string | null };

export async function saveGoalAction(_prev: GoalFormState, formData: FormData): Promise<GoalFormState> {
  await requireOwner();
  const parsed = goalSchema.safeParse({
    barberId: formText(formData, "barberId"),
    month: formText(formData, "month"),
    total: formText(formData, "total"),
    service: formText(formData, "service"),
    extra: formText(formData, "extra"),
    product: formText(formData, "product"),
    workDays: formText(formData, "workDays"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira os campos." };

  const { barberId, month, total, service, extra, product, workDays } = parsed.data;
  try {
    await saveGoal(getDb(), { barberId, monthKey: month, totalCents: total, serviceCents: service, extraCents: extra, productCents: product, workDaysOverride: workDays });
  } catch (e) {
    if (e instanceof GoalError) return { error: e.message };
    logActionError("metas", "salvar meta", e);
    return { error: "Não foi possível salvar agora. Tente de novo." };
  }
  revalidatePath("/b/metas", "layout");
  revalidatePath("/b/numeros");
  redirect(`/b/metas?${new URLSearchParams({ mes: month, recorte: barberId, ok: "1" })}`);
}

/** Meta geral da Unidade (vazio = soma das metas dos barbeiros). */
export async function saveUnitGoalAction(_prev: GoalFormState, formData: FormData): Promise<GoalFormState> {
  await requireOwner();
  const parsed = unitGoalSchema.safeParse({ month: formText(formData, "month"), total: formText(formData, "total") });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira o valor." };
  try {
    await saveUnitGoal(getDb(), { monthKey: parsed.data.month, totalCents: parsed.data.total });
  } catch (e) {
    if (e instanceof GoalError) return { error: e.message };
    logActionError("metas", "salvar meta da Unidade", e);
    return { error: "Não foi possível salvar agora. Tente de novo." };
  }
  revalidatePath("/b/metas", "layout");
  revalidatePath("/b/numeros");
  redirect(`/b/metas?${new URLSearchParams({ mes: parsed.data.month, recorte: "unidade", ok: "1" })}`);
}
