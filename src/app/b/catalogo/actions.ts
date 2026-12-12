"use server";

// Catálogo: serviços, combos e produtos. Cada action verifica a sessão (requireOwner).
// O retorno vai pela URL (?ok=, ?erro=, ?aviso=). As taxas saíram daqui: ficam em /b/taxas.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { comboSchema, productSchema, serviceSchema } from "@/schemas/catalog";
import { formText, isId } from "@/server/action-helpers";
import { requireOwner } from "@/server/auth/session";
import { activeCombosUsing, CatalogError, saveCombo, saveProduct, saveService, setProductActive, setServiceActive } from "@/server/catalog";

type Tab = "servicos" | "produtos";

function back(tab: Tab, params: Record<string, string>): never {
  redirect(`/b/catalogo?${new URLSearchParams({ aba: tab, ...params })}`);
}

function failure(error: unknown, where: string): string {
  if (error instanceof CatalogError) return error.message;
  logActionError("catalogo", where, error);
  return "Não foi possível salvar agora. Tente de novo.";
}

const list = (items: string[]) => items.map((r) => `"${r}"`).join(", ");

function usageWarning(what: string, rules: string[], combos: string[]): string | null {
  const parts: string[] = [];
  if (rules.length > 0) parts.push(`${rules.length === 1 ? "a regra de valor" : "as regras de valor"} ${list(rules)}`);
  if (combos.length > 0) parts.push(`${combos.length === 1 ? "o combo" : "os combos"} ${list(combos)}`);
  if (parts.length === 0) return null;
  const many = rules.length + combos.length > 1;
  return `Atenção: ${parts.join(" e ")} ainda ${many ? "usam" : "usa"} este ${what}. Revise para não ficar com uma parte desativada.`;
}

export async function saveServiceAction(formData: FormData) {
  await requireOwner();
  const id = formText(formData, "id") || null;
  if (id !== null && !isId(id)) back("servicos", { erro: "Serviço inválido." });
  const parsed = serviceSchema.safeParse({
    name: formText(formData, "name"),
    category: formText(formData, "category"),
    price: formText(formData, "price"),
    duration: formText(formData, "duration"),
  });
  if (!parsed.success) back("servicos", { erro: parsed.error.issues[0]?.message ?? "Confira os campos." });

  let error: string | null = null;
  try {
    const { name, category, price, duration } = parsed.data;
    await saveService(getDb(), id, { name, category, defaultPriceCents: price, durationMin: duration });
  } catch (e) {
    error = failure(e, "salvar serviço");
  }
  revalidatePath("/", "layout");
  back("servicos", error ? { erro: error } : { ok: id ? "Serviço atualizado. Comandas já fechadas não mudam." : "Serviço adicionado." });
}

/** Combo: os componentes chegam em campos repetidos (componentServiceId[i] + componentPrice[i]). */
export async function saveComboAction(formData: FormData) {
  await requireOwner();
  const id = formText(formData, "id") || null;
  if (id !== null && !isId(id)) back("servicos", { erro: "Combo inválido." });
  const serviceIds = formData.getAll("componentServiceId").map(String);
  const prices = formData.getAll("componentPrice").map(String);
  const parsed = comboSchema.safeParse({
    name: formText(formData, "name"),
    duration: formText(formData, "duration"),
    components: serviceIds.map((serviceId, i) => ({ serviceId, price: prices[i] ?? "" })),
  });
  if (!parsed.success) back("servicos", { erro: parsed.error.issues[0]?.message ?? "Confira o combo." });

  let error: string | null = null;
  try {
    const { name, duration, components } = parsed.data;
    await saveCombo(getDb(), id, { name, durationMin: duration, components: components.map((c) => ({ serviceId: c.serviceId, priceCents: c.price })) });
  } catch (e) {
    error = failure(e, "salvar combo");
  }
  revalidatePath("/", "layout");
  back("servicos", error ? { erro: error } : { ok: id ? "Combo atualizado. Comandas já fechadas não mudam." : "Combo adicionado." });
}

export async function toggleServiceAction(id: string, active: boolean) {
  await requireOwner();
  let params: Record<string, string> = {};
  if (isId(id)) {
    try {
      const db = getDb();
      const { affectedRules } = await setServiceActive(db, id, active);
      const warning = active ? null : usageWarning("serviço", affectedRules, await activeCombosUsing(db, id));
      params = warning ? { aviso: warning } : { ok: active ? "Reativado." : "Desativado: some da agenda e da comanda, continua no histórico." };
    } catch (e) {
      params = { erro: failure(e, "ativar/desativar serviço") };
    }
  }
  revalidatePath("/", "layout");
  back("servicos", params);
}

export async function saveProductAction(formData: FormData) {
  await requireOwner();
  const id = formText(formData, "id") || null;
  if (id !== null && !isId(id)) back("produtos", { erro: "Produto inválido." });
  const parsed = productSchema.safeParse({
    name: formText(formData, "name"),
    price: formText(formData, "price"),
    cost: formText(formData, "cost"),
  });
  if (!parsed.success) back("produtos", { erro: parsed.error.issues[0]?.message ?? "Confira os campos." });

  let error: string | null = null;
  try {
    await saveProduct(getDb(), id, { name: parsed.data.name, priceCents: parsed.data.price, costCents: parsed.data.cost });
  } catch (e) {
    error = failure(e, "salvar produto");
  }
  revalidatePath("/", "layout");
  back("produtos", error ? { erro: error } : { ok: id ? "Produto atualizado. Vendas já feitas não mudam." : "Produto adicionado." });
}

export async function toggleProductAction(id: string, active: boolean) {
  await requireOwner();
  let params: Record<string, string> = {};
  if (isId(id)) {
    try {
      const { affectedRules } = await setProductActive(getDb(), id, active);
      const warning = active ? null : usageWarning("produto", affectedRules, []);
      params = warning ? { aviso: warning } : { ok: active ? "Produto reativado." : "Produto desativado: some da comanda, continua no histórico." };
    } catch (e) {
      params = { erro: failure(e, "ativar/desativar produto") };
    }
  }
  revalidatePath("/", "layout");
  back("produtos", params);
}
