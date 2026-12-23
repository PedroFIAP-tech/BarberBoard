"use server";

// Lista de espera (público): entrar (Agendar, dia sem horário livre), aceitar ou recusar a vez e sair
// (Meus horários). Ações finas: validam com zod, chamam server/waitlist.ts e redirecionam.

import { redirect } from "next/navigation";
import { bookingHref } from "@/components/client/booking-url";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { accountCustomerId, currentPushOwner, currentWaitlistAccess, rememberDeviceToken } from "@/server/auth/client-access";
import { WaitlistError, acceptOffer, declineOffer, joinWaitlist, leaveWaitlist } from "@/server/waitlist";
import { formFields, joinWaitlistSchema, waitlistEntrySchema } from "@/schemas/booking";

export type JoinWaitlistState = { error?: string; values?: { nome: string; whatsapp: string } };

export async function joinWaitlistAction(_prev: JoinWaitlistState, formData: FormData): Promise<JoinWaitlistState> {
  const parsed = joinWaitlistSchema.safeParse(formFields(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira os dados." };
  const f = parsed.data;
  const values = { nome: f.nome, whatsapp: f.whatsapp };
  try {
    await joinWaitlist(getDb(), {
      dayKey: f.dia,
      serviceId: f.servico,
      barberId: f.barbeiro || null,
      name: f.nome,
      whatsapp: f.whatsapp,
      accountCustomerId: await accountCustomerId(),
      owner: await currentPushOwner(),
      pushEndpoint: f.endpoint || null,
    });
  } catch (error) {
    if (error instanceof WaitlistError) {
      if (error.code === "HAS_SLOTS") redirect(bookingHref("/agendar", { servico: f.servico, barbeiro: f.barbeiro || undefined, dia: f.dia }));
      return { error: error.message, values };
    }
    logActionError("lista-espera", "entrar", error);
    return { error: "Não deu para entrar na lista agora. Tente de novo.", values };
  }
  redirect(`/meus-horarios?lista=entrou`);
}

async function entryId(formData: FormData): Promise<string | null> {
  const parsed = waitlistEntrySchema.safeParse(formFields(formData));
  return parsed.success ? parsed.data.entrada : null;
}

const errorTarget = (error: unknown, where: string): string => {
  if (error instanceof WaitlistError) return `/meus-horarios?lista=${error.code === "TAKEN" ? "preenchido" : error.code === "EXPIRED" ? "expirou" : "erro"}`;
  logActionError("lista-espera", where, error);
  return "/meus-horarios?lista=erro";
};

export async function acceptOfferAction(formData: FormData): Promise<void> {
  const id = await entryId(formData);
  if (!id) redirect("/meus-horarios?lista=erro");
  let target: string;
  try {
    const accepted = await acceptOffer(getDb(), { entryId: id, access: await currentWaitlistAccess() });
    if (accepted.accessToken) await rememberDeviceToken(accepted.accessToken);
    target = `/meus-horarios?agendado=${accepted.bookingId}`;
  } catch (error) {
    target = errorTarget(error, "aceitar");
  }
  redirect(target);
}

export async function declineOfferAction(formData: FormData): Promise<void> {
  const id = await entryId(formData);
  if (!id) redirect("/meus-horarios?lista=erro");
  let target = "/meus-horarios?lista=recusou";
  try {
    await declineOffer(getDb(), { entryId: id, access: await currentWaitlistAccess() });
  } catch (error) {
    target = errorTarget(error, "recusar");
  }
  redirect(target);
}

export async function leaveWaitlistAction(formData: FormData): Promise<void> {
  const id = await entryId(formData);
  if (!id) redirect("/meus-horarios?lista=erro");
  let target = "/meus-horarios?lista=saiu";
  try {
    await leaveWaitlist(getDb(), { entryId: id, access: await currentWaitlistAccess() });
  } catch (error) {
    target = errorTarget(error, "sair");
  }
  redirect(target);
}
