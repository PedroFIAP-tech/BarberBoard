"use server";

// Taxas da maquininha. Cada action verifica a sessão (requireOwner).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { parseFeesForm } from "@/schemas/fees";
import { formText } from "@/server/action-helpers";
import { requireOwner } from "@/server/auth/session";
import { FeeError, INSTALLMENTS, saveFees } from "@/server/fees";

function back(params: Record<string, string>): never {
  redirect(`/b/taxas?${new URLSearchParams(params)}`);
}

export async function saveFeesAction(formData: FormData) {
  await requireOwner();
  const parsed = parseFeesForm({
    pix: formText(formData, "pix"),
    debit: formText(formData, "debit"),
    credit: formText(formData, "credit"),
    acceptsInstallments: formText(formData, "acceptsInstallments") === "on",
    installments: Object.fromEntries(INSTALLMENTS.map((n) => [n, formText(formData, `x${n}`)])),
  });
  if (!parsed.ok) back({ erro: parsed.error });

  let error: string | null = null;
  try {
    await saveFees(getDb(), { base: parsed.base, acceptsInstallments: parsed.acceptsInstallments, installments: parsed.installments });
  } catch (e) {
    if (e instanceof FeeError) error = e.message;
    else {
      logActionError("taxas", "salvar taxas", e);
      error = "Não foi possível salvar agora. Tente de novo.";
    }
  }
  revalidatePath("/", "layout");
  back(error ? { erro: error } : { ok: "Taxas salvas. Valem para as próximas comandas; as já pagas não mudam." });
}
