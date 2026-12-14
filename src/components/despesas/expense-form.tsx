"use client";

// Formulário da despesa (Nova despesa e Editar), como no canvas DespesaNova: valor grande,
// categoria em pílulas (+ criar categoria), data, descrição, como pagou (Dinheiro abate a gaveta),
// "Repetir todo mês", barbeiro só em Comissão e comprovante opcional (foto reduzida no navegador para até 1600 px em JPEG; PDF até 4 MB).

import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { Paperclip } from "lucide-react";
import { createCategoryInlineAction, saveExpenseFormAction, type ExpenseFormState } from "@/app/b/despesas/actions";
import { chipClass, Field, SwitchRow } from "@/components/mais/form-parts";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { fieldClass, MoneyField } from "@/components/ui-barber/money-field";
import { Notice } from "@/components/ui-barber/notice";
import { PAYMENT_STYLE } from "@/components/ui-barber/payment-style";
import { PAYMENT_METHODS, type PaymentMethodValue } from "@/domain/payments";
import { formatCentsForInput } from "@/lib/money";
import { compressReceiptImage, isPdf, receiptSizeError } from "@/lib/receipt-image";
import { cn } from "@/lib/utils";

export type FormCategory = { id: string; name: string; kind: "GENERAL" | "COMMISSION" };

export type ExpenseFormValues = {
  id: string;
  dayKey: string;
  categoryId: string;
  amountCents: number;
  description: string | null;
  barberId: string | null;
  paymentMethod: PaymentMethodValue | null;
  recurring: boolean;
  hasReceipt: boolean;
};

const initial: ExpenseFormState = { error: null };

export function ExpenseForm({
  expense,
  defaultDay,
  categories: initialCategories,
  barbers,
  receiptMode,
  cancelHref,
}: {
  expense?: ExpenseFormValues;
  defaultDay: string;
  categories: FormCategory[];
  barbers: { id: string; name: string }[];
  receiptMode: "supabase" | "local" | "off";
  cancelHref: string;
}) {
  const [state, formAction, saving] = useActionState(saveExpenseFormAction, initial);
  const [categories, setCategories] = useState(initialCategories);
  const [categoryId, setCategoryId] = useState(expense?.categoryId ?? "");
  const [method, setMethod] = useState<PaymentMethodValue | null>(expense ? expense.paymentMethod : "PIX");
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [pendingCreate, startCreate] = useTransition();
  // Campos controlados: o React limpa o formulário depois da action, e um erro não pode apagar o que foi digitado.
  const [amount, setAmount] = useState(expense ? formatCentsForInput(expense.amountCents) : "");
  const [dayKey, setDayKey] = useState(expense?.dayKey ?? defaultDay);
  const [description, setDescription] = useState(expense?.description ?? "");
  const [barberId, setBarberId] = useState(expense?.barberId ?? "");
  const [shownError, setShownError] = useState<ExpenseFormState["error"]>(null);
  if (state.error !== shownError) {
    // Erro novo: o arquivo escolhido foi descartado pelo navegador junto com o formulário.
    setShownError(state.error);
    if (state.error) setFileName(null);
  }

  const commission = categories.find((c) => c.id === categoryId)?.kind === "COMMISSION";

  function createCategory() {
    setCreateError(null);
    startCreate(async () => {
      const result = await createCategoryInlineAction(newName);
      if ("error" in result) return setCreateError(result.error);
      setCategories((list) => [...list, result.category]);
      setCategoryId(result.category.id);
      setCreating(false);
      setNewName("");
    });
  }

  /** Foto: reduz no navegador antes de enviar (bem abaixo do limite da Vercel). PDF: só confere o tamanho. */
  async function onFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    setFileError(null);
    if (!file) return setFileName(null);
    const reject = (message: string) => {
      setFileError(message);
      input.value = "";
      setFileName(null);
    };
    if (isPdf(file)) {
      const error = receiptSizeError(file);
      return error ? reject(error) : setFileName(file.name);
    }
    setPreparing(true);
    try {
      const small = await compressReceiptImage(file);
      if (small && small.size < file.size) {
        const list = new DataTransfer();
        list.items.add(small);
        input.files = list.files;
        return setFileName(small.name);
      }
      // O navegador não abriu a foto (ex.: HEIC) ou ela já era menor: vai como está, se couber.
      const error = receiptSizeError(file);
      return error ? reject(error) : setFileName(file.name);
    } finally {
      setPreparing(false);
    }
  }

  return (
    <form action={formAction} className="space-y-6 pt-5 lg:max-w-3xl">
      {expense && <input type="hidden" name="id" value={expense.id} />}

      <MoneyField
        label="Valor"
        size="lg"
        name="amount"
        required
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        className="[&_input]:border-2 [&_input]:border-tinta"
      />

      <fieldset className="space-y-2">
        <legend className="mb-2 font-semibold">Categoria</legend>
        <div className="flex flex-wrap gap-2">
          {categories.map((c) => (
            <label key={c.id} className={cn(chipClass(categoryId === c.id), "has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-tinta")}>
              <input
                type="radio"
                name="categoryId"
                value={c.id}
                checked={categoryId === c.id}
                onChange={() => setCategoryId(c.id)}
                required
                className="sr-only"
              />
              {c.name}
            </label>
          ))}
          {!creating && (
            <button type="button" onClick={() => setCreating(true)} className="inline-flex min-h-11 items-center rounded-full border border-dashed border-campo px-4 text-[0.9375rem] text-tinta-2 hover:bg-cartao">
              + Criar categoria
            </button>
          )}
        </div>
        {creating && (
          <div className="space-y-2 rounded-md border border-linha bg-cartao p-3">
            <label className="block space-y-1.5">
              <span className="block text-sm text-tinta-2">Nome da categoria nova (ex.: Água)</span>
              <input value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={40} className={fieldClass} />
            </label>
            {createError && <p className="text-sm text-tinta" role="alert">{createError}</p>}
            <div className="flex gap-2">
              <button type="button" onClick={createCategory} disabled={pendingCreate || newName.trim() === ""} className={chipClass(true)}>
                {pendingCreate ? "Criando…" : "Criar"}
              </button>
              <button type="button" onClick={() => setCreating(false)} className={chipClass(false)}>
                Cancelar
              </button>
            </div>
          </div>
        )}
      </fieldset>

      <div className="space-y-4">
        <Field label="Data">
          <input type="date" name="date" required value={dayKey} onChange={(e) => setDayKey(e.target.value)} className={fieldClass} />
        </Field>
        <Field label="Descrição" optional>
          <input name="description" maxLength={200} autoComplete="off" value={description} onChange={(e) => setDescription(e.target.value)} className={fieldClass} />
        </Field>
      </div>

      <fieldset>
        <legend className="mb-2 font-semibold">Como pagou</legend>
        <div className="grid grid-cols-2 gap-2">
          {PAYMENT_METHODS.map((m) => (
            <label
              key={m}
              className={cn(
                "inline-flex min-h-[52px] cursor-pointer items-center justify-center rounded-full font-condensed text-xl font-bold",
                PAYMENT_STYLE[m].solid,
                method === m ? "ring-[3px] ring-tinta ring-offset-2 ring-offset-fundo" : "opacity-85",
                "has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-tinta",
              )}
            >
              <input type="radio" name="paymentMethod" value={m} checked={method === m} onChange={() => setMethod(m)} required className="sr-only" />
              {PAYMENT_STYLE[m].label}
            </label>
          ))}
        </div>
        {method === "CASH" ? (
          <Notice tone="aviso" className="mt-3">
            Paga em dinheiro: sai da gaveta do dia e abate o &quot;Deveria ter&quot; do caixa.
          </Notice>
        ) : (
          <p className="mt-2 text-sm text-tinta-2">Despesa paga em dinheiro sai da gaveta do dia.</p>
        )}
      </fieldset>

      {!expense && (
        <div className="rounded-md border border-linha bg-cartao px-4 py-3">
          <SwitchRow name="repeat" title="Repetir todo mês" hint="Cria sozinho as próximas, no mesmo dia, com o mesmo valor" />
        </div>
      )}
      {expense?.recurring && (
        <p className="rounded-md border border-linha bg-cartao px-4 py-3 text-sm text-tinta-2">
          Despesa fixa: mudar aqui vale só para este mês. Para os próximos, edite a fixa em Despesas.
        </p>
      )}

      {commission && (
        <div className="rounded-md border border-dashed border-contorno px-4 py-3">
          <Field label="Barbeiro" hint="Comissão sempre tem barbeiro.">
            <select name="barberId" required value={barberId} onChange={(e) => setBarberId(e.target.value)} className={fieldClass}>
              <option value="" disabled>
                Escolha o barbeiro
              </option>
              {barbers.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      )}

      {receiptMode === "off" ? (
        <Notice>Comprovante desligado neste ambiente: falta configurar o armazenamento (bucket privado &quot;receipts&quot; do Supabase).</Notice>
      ) : (
        <div className="space-y-2">
          <label
            className={cn(
              "flex min-h-[52px] cursor-pointer items-center justify-center gap-2.5 rounded-xl border border-dashed border-campo px-4 text-center hover:bg-cartao",
              "has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-tinta",
            )}
          >
            <Paperclip aria-hidden className="size-5 shrink-0" />
            <span className="min-w-0 truncate">{preparing ? "Preparando a foto…" : (fileName ?? (expense?.hasReceipt ? "Trocar o comprovante" : "Foto do comprovante (opcional)"))}</span>
            <input
              type="file"
              name="receipt"
              accept="image/*,application/pdf"
              onChange={(e) => void onFile(e.currentTarget)}
              className="sr-only"
            />
          </label>
          <p className="text-sm text-tinta-2">Foto (reduzida aqui antes de enviar) ou PDF de até 4 MB. Só quem é da barbearia consegue abrir.</p>
          {fileError && (
            <p role="alert" className="text-sm text-tinta">
              {fileError}
            </p>
          )}
          {expense?.hasReceipt && !fileName && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <a href={`/b/despesas/${expense.id}/comprovante`} target="_blank" rel="noopener" className="inline-flex min-h-11 items-center underline underline-offset-4">
                Ver o comprovante atual
              </a>
              <label className="inline-flex min-h-11 items-center gap-2 text-tinta-2">
                <input type="checkbox" name="removeReceipt" className="size-5 accent-tinta" /> Tirar o comprovante
              </label>
            </div>
          )}
        </div>
      )}

      {state.error && <Notice tone="erro">{state.error}</Notice>}

      <div className="space-y-1.5">
        <button type="submit" disabled={saving || preparing} className={bigActionClass("primaria")}>
          {saving ? "Salvando…" : "Salvar despesa"}
        </button>
        <Link href={cancelHref} className="flex min-h-11 items-center justify-center text-tinta-2">
          Cancelar
        </Link>
      </div>
    </form>
  );
}
