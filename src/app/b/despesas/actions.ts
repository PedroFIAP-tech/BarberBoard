"use server";

// Despesas e despesas fixas. Cada action verifica a sessão (requireOwner): só o dono lança despesas.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isValidMonthKey, monthKeyOf, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { categorySchema, expenseFormSchema, recurringSchema } from "@/schemas/expenses";
import { formText, isId } from "@/server/action-helpers";
import { requireOwner } from "@/server/auth/session";
import {
  createCategory,
  createRecurringExpense,
  deleteExpense,
  ExpenseError,
  getExpense,
  saveExpense,
  setCategoryActive,
  setRecurringActive,
  updateRecurring,
} from "@/server/expenses";
import { hasFile, ReceiptError, removeReceiptQuietly, storeReceipt } from "@/server/receipts";
import { getReceiptStorage } from "@/server/receipts/storage";

export type ExpenseFormState = { error: string | null };

function back(month: string, params: Record<string, string>): never {
  const mes = isValidMonthKey(month) ? month : "";
  redirect(`/b/despesas?${new URLSearchParams({ ...(mes ? { mes } : {}), ...params })}`);
}

function failure(error: unknown, where: string): string {
  if (error instanceof ExpenseError || error instanceof ReceiptError) return error.message;
  logActionError("despesas", where, error);
  return "Não foi possível salvar agora. Tente de novo.";
}

/** Nova despesa (com "Repetir todo mês") ou edição. Comprovante opcional. Sucesso → volta para o mês. */
export async function saveExpenseFormAction(_prev: ExpenseFormState, formData: FormData): Promise<ExpenseFormState> {
  await requireOwner();
  const id = formText(formData, "id") || null;
  if (id !== null && !isId(id)) return { error: "Despesa inválida." };
  const parsed = expenseFormSchema.safeParse({
    date: formText(formData, "date"),
    categoryId: formText(formData, "categoryId"),
    amount: formText(formData, "amount"),
    description: formText(formData, "description"),
    barberId: formText(formData, "barberId"),
    paymentMethod: formText(formData, "paymentMethod"),
    repeat: formText(formData, "repeat"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira os campos." };
  const { date, categoryId, amount, description, barberId, paymentMethod, repeat } = parsed.data;

  const db = getDb();
  const storage = getReceiptStorage();
  const file = formData.get("receipt");
  const removeReceipt = formText(formData, "removeReceipt") === "on";
  const previous = id ? await getExpense(db, id) : null;
  if (id && !previous) return { error: "Despesa não encontrada." };

  let newReceipt: string | null = null;
  try {
    if (hasFile(file)) {
      if (!storage) return { error: "O comprovante está desligado neste ambiente." };
      newReceipt = await storeReceipt(storage, file, date);
    }
    const receiptPath = newReceipt ?? (removeReceipt ? null : undefined);
    const data = { dayKey: date, categoryId, amountCents: amount, description, barberId, paymentMethod, receiptPath };
    if (!id && repeat) await createRecurringExpense(db, data);
    else await saveExpense(db, id, data);
  } catch (e) {
    await removeReceiptQuietly(storage, newReceipt);
    return { error: failure(e, "salvar despesa") };
  }
  // O arquivo antigo só sai depois que a despesa já aponta para o novo (ou para nenhum).
  if (previous?.receiptPath && (newReceipt || removeReceipt)) await removeReceiptQuietly(storage, previous.receiptPath);

  revalidatePath("/", "layout");
  const ok = id ? "Despesa atualizada." : repeat ? "Despesa lançada. Ela se repete todo mês." : "Despesa lançada.";
  back(monthKeyOf(date), { ok });
}

/** Excluir (o formulário só aparece depois do "Excluir…", que pede confirmação). */
export async function deleteExpenseAction(id: string, month: string) {
  await requireOwner();
  let params: Record<string, string> = { ok: "Despesa excluída." };
  if (isId(id)) {
    try {
      const deleted = await deleteExpense(getDb(), id);
      await removeReceiptQuietly(getReceiptStorage(), deleted?.receiptPath);
    } catch (e) {
      params = { erro: failure(e, "excluir despesa") };
    }
  }
  revalidatePath("/", "layout");
  back(month, params);
}

export type NewCategoryResult = { category: { id: string; name: string; kind: "GENERAL" | "COMMISSION" } } | { error: string };

/** "+ Criar categoria" dentro do formulário da despesa. "Comissão..." vira categoria de comissão. */
export async function createCategoryInlineAction(name: string): Promise<NewCategoryResult> {
  await requireOwner();
  const parsed = categorySchema.safeParse({ name });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Nome inválido." };
  const kind = /^comiss/i.test(parsed.data.name) ? "COMMISSION" : "GENERAL";
  try {
    const id = await createCategory(getDb(), parsed.data.name, kind);
    revalidatePath("/b/despesas", "layout");
    return { category: { id, name: parsed.data.name, kind } };
  } catch (e) {
    return { error: failure(e, "criar categoria") };
  }
}

export async function createCategoryAction(formData: FormData) {
  await requireOwner();
  const month = formText(formData, "mes");
  const parsed = categorySchema.safeParse({ name: formText(formData, "name") });
  if (!parsed.success) back(month, { erro: parsed.error.issues[0]?.message ?? "Nome inválido." });
  let error: string | null = null;
  try {
    await createCategory(getDb(), parsed.data.name, /^comiss/i.test(parsed.data.name) ? "COMMISSION" : "GENERAL");
  } catch (e) {
    error = failure(e, "criar categoria");
  }
  back(month, error ? { erro: error } : { ok: "Categoria criada." });
}

export async function toggleCategoryAction(id: string, active: boolean, month: string) {
  await requireOwner();
  let params: Record<string, string> = { ok: active ? "Categoria reativada." : "Categoria desativada (as despesas antigas continuam)." };
  if (isId(id)) {
    try {
      await setCategoryActive(getDb(), id, active);
    } catch (e) {
      params = { erro: failure(e, "ativar/desativar categoria") };
    }
  }
  back(month, params);
}

/** Editar a despesa fixa: vale para os próximos meses (as já lançadas não mudam). */
export async function updateRecurringAction(id: string, month: string, formData: FormData) {
  await requireOwner();
  if (!isId(id)) back(month, { erro: "Despesa fixa inválida." });
  const parsed = recurringSchema.safeParse({
    amount: formText(formData, "amount"),
    dayOfMonth: formText(formData, "dayOfMonth"),
    paymentMethod: formText(formData, "paymentMethod"),
    description: formText(formData, "description"),
  });
  if (!parsed.success) back(month, { erro: parsed.error.issues[0]?.message ?? "Confira os campos." });
  let error: string | null = null;
  try {
    const { amount, ...rest } = parsed.data;
    await updateRecurring(getDb(), id, { amountCents: amount, ...rest });
  } catch (e) {
    error = failure(e, "editar despesa fixa");
  }
  revalidatePath("/", "layout");
  back(month, error ? { erro: error } : { ok: "Despesa fixa atualizada. Vale a partir do próximo lançamento; os já feitos não mudam." });
}

export async function toggleRecurringAction(id: string, active: boolean, month: string) {
  await requireOwner();
  let params: Record<string, string> = {
    ok: active ? "Despesa fixa reativada: volta a ser lançada a partir deste mês." : "Despesa fixa desativada: não será mais lançada.",
  };
  if (isId(id)) {
    try {
      await setRecurringActive(getDb(), id, active, toDayKeyBR(new Date()));
    } catch (e) {
      params = { erro: failure(e, "ativar/desativar despesa fixa") };
    }
  }
  revalidatePath("/", "layout");
  back(month, params);
}
