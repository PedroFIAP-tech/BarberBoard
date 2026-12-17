"use server";

// Comissões: editar a % com vigência, apagar uma regra e registrar o pagamento do mês. Só dono e
// administrador (requireOwner). Erros voltam pela URL (?erro=).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { commissionRuleSchema, payoutSchema } from "@/schemas/commission";
import { formText, isId } from "@/server/action-helpers";
import { requireOwner } from "@/server/auth/session";
import { CommissionError, deleteCommissionRule, registerCommissionPayout, saveCommissionRule } from "@/server/commissions";
import { formatBRL } from "@/lib/money";

function go(path: string, params: Record<string, string>): never {
  redirect(`${path}?${new URLSearchParams(params)}`);
}

function failure(error: unknown, where: string): string {
  if (error instanceof CommissionError) return error.message;
  logActionError("comissoes", where, error);
  return "Não foi possível salvar agora. Tente de novo.";
}

export async function saveRuleAction(formData: FormData) {
  await requireOwner();
  const parsed = commissionRuleSchema.safeParse({
    barberId: formText(formData, "barberId"),
    month: formText(formData, "month"),
    service: formText(formData, "service"),
    product: formText(formData, "product"),
    deductProductCost: formData.get("deductProductCost") === "on",
  });
  const barberId = formText(formData, "barberId");
  if (!parsed.success) go("/b/comissoes/regra", { recorte: barberId, erro: parsed.error.issues[0]?.message ?? "Confira os campos." });
  const { month, service, product, deductProductCost } = parsed.data;
  let error: string | null = null;
  try {
    await saveCommissionRule(getDb(), { barberId: parsed.data.barberId, monthKey: month, serviceBps: service, productBps: product, deductProductCost });
  } catch (e) {
    error = failure(e, "salvar regra");
  }
  revalidatePath("/b/comissoes", "layout");
  if (error) go("/b/comissoes/regra", { recorte: barberId, erro: error });
  go("/b/comissoes/regra", { recorte: barberId, ok: "Comissão salva. Vale para as comandas finalizadas e as mensalidades registradas a partir de agora nesse mês; o que já foi calculado não muda." });
}

export async function deleteRuleAction(id: string, barberId: string) {
  await requireOwner();
  let params: Record<string, string> = { recorte: barberId, ok: "Regra apagada. As comissões já calculadas continuam." };
  if (!isId(id)) params = { recorte: barberId, erro: "Regra inválida." };
  else {
    try {
      await deleteCommissionRule(getDb(), id);
    } catch (e) {
      params = { recorte: barberId, erro: failure(e, "apagar regra") };
    }
  }
  revalidatePath("/b/comissoes", "layout");
  go("/b/comissoes/regra", params);
}

/** Registrar pagamento: paga todas as pendentes do barbeiro no mês e cria a despesa Comissão. */
export async function payoutAction(formData: FormData) {
  await requireOwner();
  const parsed = payoutSchema.safeParse({
    barberId: formText(formData, "barberId"),
    month: formText(formData, "month"),
    method: formText(formData, "method"),
    requestId: formText(formData, "requestId"),
  });
  const back = { mes: formText(formData, "month"), recorte: formText(formData, "barberId") };
  if (!parsed.success) go("/b/comissoes", { ...back, erro: parsed.error.issues[0]?.message ?? "Escolha a forma de pagamento." });
  let params: Record<string, string>;
  try {
    const { amountCents, count } = await registerCommissionPayout(getDb(), {
      barberId: parsed.data.barberId,
      monthKey: parsed.data.month,
      method: parsed.data.method,
      requestId: parsed.data.requestId,
      now: new Date(),
    });
    params = { ...back, ok: `Pagamento registrado: ${formatBRL(amountCents)} (${count} ${count === 1 ? "lançamento" : "lançamentos"}). A despesa Comissão foi criada e não conta duas vezes no lucro.` };
  } catch (e) {
    params = { ...back, erro: failure(e, "registrar pagamento") };
  }
  revalidatePath("/", "layout");
  go("/b/comissoes", params);
}
