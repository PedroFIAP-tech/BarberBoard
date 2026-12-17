"use server";

// Clube e assinantes. Cada action verifica a sessão (requireOwner).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { formatDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { methodSchema, newSubscriberSchema, paidDaySchema, planSchema, requestIdSchema } from "@/schemas/club";
import { formText, isId } from "@/server/action-helpers";
import { requireOwner } from "@/server/auth/session";
import { cancelSubscription, ClubError, createSubscriber, registerPayment, savePlan, setPlanActive, setResponsibleBarber } from "@/server/club-admin";
import { CustomerError } from "@/server/customers";

function back(params: Record<string, string>, path = "/b/clube"): never {
  redirect(`${path}?${new URLSearchParams(params)}`);
}

function failure(error: unknown, where: string): string {
  if (error instanceof ClubError || error instanceof CustomerError) return error.message;
  logActionError("clube", where, error);
  return "Não foi possível salvar agora. Tente de novo.";
}

/** Registrar mensalidade: o botão da forma de pagamento manda `method`. */
export async function registerPaymentAction(subscriptionId: string, formData: FormData) {
  await requireOwner();
  const method = methodSchema.safeParse(formText(formData, "method"));
  const requestId = requestIdSchema.safeParse(formText(formData, "requestId"));
  if (!isId(subscriptionId) || !method.success || !requestId.success) back({ erro: "Escolha a forma de pagamento." });
  const paidDay = paidDaySchema.safeParse(formText(formData, "paidDay"));
  if (!paidDay.success) back({ erro: "Escolha o dia do pagamento." });
  let params: Record<string, string>;
  try {
    const { dueKey } = await registerPayment(getDb(), subscriptionId, { method: method.data, requestId: requestId.data, paidDayKey: paidDay.data, now: new Date() });
    params = { ok: `Mensalidade registrada. Próximo vencimento: ${formatDayKeyBR(dueKey)}.` };
  } catch (e) {
    params = { erro: failure(e, "registrar mensalidade") };
  }
  revalidatePath("/", "layout");
  back(params);
}

/** Troca o barbeiro responsável pelo assinante (comissão das próximas mensalidades). */
export async function setResponsibleAction(subscriptionId: string, formData: FormData) {
  await requireOwner();
  const barberId = formText(formData, "responsibleBarberId");
  let params: Record<string, string> = { ok: "Responsável atualizado. Vale para as próximas mensalidades." };
  if (!isId(subscriptionId) || !isId(barberId)) params = { erro: "Escolha o barbeiro responsável." };
  else {
    try {
      await setResponsibleBarber(getDb(), subscriptionId, barberId);
    } catch (e) {
      params = { erro: failure(e, "responsável do assinante") };
    }
  }
  revalidatePath("/b/clube");
  back(params);
}

export async function cancelSubscriptionAction(subscriptionId: string) {
  await requireOwner();
  let params: Record<string, string> = { ok: "Assinatura cancelada. As mensalidades pagas continuam nos números." };
  if (isId(subscriptionId)) {
    try {
      await cancelSubscription(getDb(), subscriptionId, new Date());
    } catch (e) {
      params = { erro: failure(e, "cancelar assinatura") };
    }
  }
  revalidatePath("/", "layout");
  back(params);
}

export async function createSubscriberAction(formData: FormData) {
  await requireOwner();
  const q = formText(formData, "q");
  const parsed = newSubscriberSchema.safeParse({
    customerId: formText(formData, "customerId"),
    name: formText(formData, "name"),
    whatsapp: formText(formData, "whatsapp"),
    planId: formText(formData, "planId"),
    responsibleBarberId: formText(formData, "responsibleBarberId"),
    method: formText(formData, "method"),
    paidDay: formText(formData, "paidDay"),
    requestId: formText(formData, "requestId"),
  });
  if (!parsed.success) back({ q, erro: parsed.error.issues[0]?.message ?? "Confira os campos." }, "/b/clube/novo");
  const { customerId, name, whatsapp, planId, responsibleBarberId, method, paidDay, requestId } = parsed.data;
  let error: string | null = null;
  try {
    await createSubscriber(getDb(), {
      customer: customerId === "novo" ? { name, whatsapp: whatsapp || null } : { id: customerId },
      planId,
      responsibleBarberId,
      method,
      paidDayKey: paidDay,
      requestId,
      now: new Date(),
    });
  } catch (e) {
    error = failure(e, "novo assinante");
  }
  revalidatePath("/", "layout");
  if (error) back({ q, erro: error }, "/b/clube/novo");
  back({ ok: "Assinante adicionado, com a primeira mensalidade registrada." });
}

export async function savePlanAction(formData: FormData) {
  await requireOwner();
  const id = formText(formData, "id") || null;
  if (id !== null && !isId(id)) back({ erro: "Plano inválido." });
  const parsed = planSchema.safeParse({
    name: formText(formData, "name"),
    price: formText(formData, "price"),
    cuts: formText(formData, "cuts"),
    description: formText(formData, "description"),
  });
  if (!parsed.success) back({ erro: parsed.error.issues[0]?.message ?? "Confira o plano." });
  let error: string | null = null;
  try {
    const { name, price, cuts, description } = parsed.data;
    await savePlan(getDb(), id, { name, priceCents: price, cutsPerCycle: cuts, description });
  } catch (e) {
    error = failure(e, "salvar plano");
  }
  revalidatePath("/", "layout");
  back(error ? { erro: error } : { ok: id ? "Plano atualizado. Vale para as próximas mensalidades." : "Plano criado." });
}

export async function togglePlanAction(id: string, active: boolean) {
  await requireOwner();
  let params: Record<string, string> = { ok: active ? "Plano reativado." : "Plano desativado: não entra em assinaturas novas; quem assina continua." };
  if (isId(id)) {
    try {
      await setPlanActive(getDb(), id, active);
    } catch (e) {
      params = { erro: failure(e, "ativar/desativar plano") };
    }
  }
  revalidatePath("/", "layout");
  back(params);
}
