"use server";

// Classificar com um toque: uma visita ou todas as de um valor.
// Cada action verifica a sessão (requireStaff).

import { requireStaff } from "@/server/auth/session";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { formText, isId, parseOption, safeReturnPath } from "@/server/action-helpers";
import {
  applyRuleToPending,
  applyRuleToVisit,
  applyServiceToVisit,
  classifyPendingByAmount,
  VisitItemsError,
} from "@/server/appointments";

function fail(error: unknown, returnTo: string): never {
  const message = error instanceof VisitItemsError ? error.message : "Não foi possível classificar agora. Tente de novo.";
  if (!(error instanceof VisitItemsError)) logActionError("classificar", "classificação", error);
  redirect(`${returnTo.split("?")[0]}?erro=${encodeURIComponent(message)}`);
}

/** Uma visita: aplica a regra ou o serviço escolhido. */
export async function classifyOneAction(formData: FormData) {
  await requireStaff();
  const appointmentId = formText(formData, "appointmentId");
  const option = parseOption(formText(formData, "option"));
  const returnTo = safeReturnPath(formText(formData, "returnTo"), "/b/classificar");
  if (!isId(appointmentId) || !option) fail(new VisitItemsError("Escolha inválida."), returnTo);

  try {
    const db = getDb();
    if (option.kind === "RULE") await applyRuleToVisit(db, { appointmentId, ruleId: option.id });
    else await applyServiceToVisit(db, { appointmentId, serviceId: option.id });
  } catch (error) {
    fail(error, returnTo);
  }
  revalidatePath("/", "layout");
  redirect(returnTo);
}

/** Todas as visitas a classificar de um valor, com a mesma opção. */
export async function classifyAllAction(formData: FormData) {
  await requireStaff();
  const amountCents = Number(formText(formData, "amountCents"));
  const option = parseOption(formText(formData, "option"));
  if (!Number.isInteger(amountCents) || amountCents < 0 || !option) fail(new VisitItemsError("Escolha inválida."), "/b/classificar");

  let count = 0;
  try {
    const db = getDb();
    count =
      option.kind === "RULE"
        ? await applyRuleToPending(db, option.id)
        : await classifyPendingByAmount(db, {
            amountCents,
            items: [{ serviceId: option.id, productId: null, quantity: 1, unitPriceCents: amountCents }],
            priceRuleId: null,
          });
  } catch (error) {
    fail(error, "/b/classificar");
  }
  revalidatePath("/", "layout");
  redirect(`/b/classificar?feito=${count}`);
}
