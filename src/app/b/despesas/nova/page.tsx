import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ExpenseForm } from "@/components/despesas/expense-form";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { isValidMonthKey, monthKeyOf, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { requireOwner } from "@/server/auth/session";
import { listActiveBarbers, listCategories } from "@/server/expenses";
import { receiptStorageKind } from "@/server/receipts/storage";

export const metadata: Metadata = { title: "Nova despesa · Barbearia PH" };

export default function NovaDespesaPage({ searchParams }: PageProps<"/b/despesas/nova">) {
  return (
    <div>
      <ScreenTop title="Nova despesa" back={{ href: "/b/despesas", label: "Despesas" }} />
      <Suspense fallback={<p className="pt-5 text-tinta-2">Carregando…</p>}>
        <NewExpense searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function NewExpense({ searchParams }: { searchParams: PageProps<"/b/despesas/nova">["searchParams"] }) {
  await requireOwner();
  const { mes } = await searchParams;
  await connection();
  const today = toDayKeyBR(new Date());
  // Lança no mês que estava na tela: hoje, se for o mês atual; senão o dia 1 daquele mês.
  const month = isValidMonthKey(mes) && mes < monthKeyOf(today) ? mes : null;
  const db = getDb();
  const [categories, barbers] = await Promise.all([listCategories(db), listActiveBarbers(db)]);
  return (
    <ExpenseForm
      defaultDay={month ? `${month}-01` : today}
      categories={categories.filter((c) => c.active)}
      barbers={barbers}
      receiptMode={receiptStorageKind()}
      cancelHref={month ? `/b/despesas?mes=${month}` : "/b/despesas"}
    />
  );
}
