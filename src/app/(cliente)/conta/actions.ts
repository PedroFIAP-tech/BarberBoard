"use server";

// Conta do cliente: salvar nome e WhatsApp do próprio cadastro (só o cliente da sessão).

import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { getSession } from "@/server/auth/session";
import { CustomerError, updateOwnCustomer } from "@/server/customers-public";
import { accountSchema, formFields } from "@/schemas/booking";

export type AccountState = { error?: string; saved?: boolean; values?: { nome: string; whatsapp: string } };

export async function saveAccountAction(_prev: AccountState, formData: FormData): Promise<AccountState> {
  const session = await getSession();
  if (!session) redirect("/entrar?volta=/conta");
  if (session.role !== "CLIENT") return { error: "Conta da barbearia: o cadastro de cliente não se aplica." };
  const parsed = accountSchema.safeParse(formFields(formData));
  if (!parsed.success) return { error: "Confira os dados." };
  const values = parsed.data;
  try {
    await updateOwnCustomer(getDb(), { userId: session.userId, customerId: session.customerId, name: values.nome, whatsapp: values.whatsapp });
  } catch (error) {
    if (error instanceof CustomerError) return { error: error.message, values };
    logActionError("conta", "updateOwnCustomer", error);
    return { error: "Não deu para salvar agora. Tente de novo.", values };
  }
  return { saved: true };
}
