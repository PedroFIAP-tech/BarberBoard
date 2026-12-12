"use server";

// Clientes: editar nome e WhatsApp. Barbeiro e dono podem (requireStaff).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { formText, isId } from "@/server/action-helpers";
import { requireStaff } from "@/server/auth/session";
import { CustomerError, updateCustomer } from "@/server/customers";

export async function updateCustomerAction(id: string, formData: FormData) {
  await requireStaff();
  if (!isId(id)) redirect("/b/clientes");
  const name = formText(formData, "name").slice(0, 80);
  const whatsapp = formText(formData, "whatsapp").slice(0, 30);
  let params: Record<string, string> = { ok: "Cliente atualizado." };
  try {
    await updateCustomer(getDb(), id, { name, whatsapp: whatsapp || null });
  } catch (e) {
    if (e instanceof CustomerError) params = { erro: e.message };
    else {
      logActionError("clientes", "editar cliente", e);
      params = { erro: "Não foi possível salvar agora. Tente de novo." };
    }
  }
  revalidatePath("/", "layout");
  redirect(`/b/clientes/${id}?${new URLSearchParams(params)}`);
}
