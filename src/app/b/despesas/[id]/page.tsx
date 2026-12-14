import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { deleteExpenseAction } from "@/app/b/despesas/actions";
import { ExpenseForm } from "@/components/despesas/expense-form";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { monthKeyOf } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { isId } from "@/server/action-helpers";
import { requireOwner } from "@/server/auth/session";
import { getExpense, listActiveBarbers, listCategories } from "@/server/expenses";
import { receiptStorageKind } from "@/server/receipts/storage";
import { FORM_COLUMN } from "@/components/ui-barber/section-columns";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Despesa · Barbearia PH" };

export default function DespesaPage({ params }: PageProps<"/b/despesas/[id]">) {
  return (
    <div>
      <ScreenTop title="Editar despesa" back={{ href: "/b/despesas", label: "Despesas" }} />
      <Suspense fallback={<p className="pt-5 text-tinta-2">Carregando…</p>}>
        <EditExpense params={params} />
      </Suspense>
    </div>
  );
}

async function EditExpense({ params }: { params: PageProps<"/b/despesas/[id]">["params"] }) {
  await requireOwner();
  const { id } = await params;
  await connection();
  if (!isId(id)) notFound();
  const db = getDb();
  const [expense, categories, barbers] = await Promise.all([getExpense(db, id), listCategories(db), listActiveBarbers(db)]);
  if (!expense) notFound();
  const month = monthKeyOf(expense.dayKey);
  return (
    <div className={cn("space-y-8", FORM_COLUMN)}>
      <ExpenseForm
        expense={{ ...expense, recurring: expense.recurringExpenseId !== null }}
        defaultDay={expense.dayKey}
        // Categoria desativada só aparece para a despesa que já usa uma delas.
        categories={categories.filter((c) => c.active || c.id === expense.categoryId)}
        barbers={barbers}
        receiptMode={receiptStorageKind()}
        cancelHref={`/b/despesas?mes=${month}`}
      />
      <details className="rounded-md border border-linha bg-cartao">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-center px-4 text-tinta-2 [&::-webkit-details-marker]:hidden">
          Excluir despesa…
        </summary>
        <form action={deleteExpenseAction.bind(null, expense.id, month)} className="space-y-2 border-t border-linha p-4">
          <p className="text-tinta-2">
            {expense.recurringExpenseId
              ? "É a despesa fixa deste mês: ela sai só deste mês (a fixa continua nos próximos)."
              : "A despesa sai das contas do mês. Não dá para desfazer."}
          </p>
          <button type="submit" className={bigActionClass("contorno", "border-alerta")}>
            Confirmar exclusão de <MoneyValue cents={expense.amountCents} />
          </button>
        </form>
      </details>
    </div>
  );
}
