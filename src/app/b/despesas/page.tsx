import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight, Paperclip } from "lucide-react";
import { createCategoryAction, toggleCategoryAction, toggleRecurringAction, updateRecurringAction } from "@/app/b/despesas/actions";
import { Field, FlashNotice } from "@/components/mais/form-parts";
import { BigActionLink, pillClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { StatusBadge } from "@/components/ui-barber/notice";
import { BigStat, ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { SectionColumns } from "@/components/ui-barber/section-columns";
import { PAYMENT_METHODS } from "@/domain/payments";
import { formatDayShortBR, formatMonthLongBR, isValidMonthKey, monthKeyOf, shiftMonthKey, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { formatCentsForInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { requireOwner } from "@/server/auth/session";
import { ensureRecurringExpenses, getMonthExpenses, type ExpenseRow, type RecurringRow } from "@/server/expenses";

export const metadata: Metadata = { title: "Despesas · Barbearia PH" };

const arrow = "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-tinta hover:bg-tinta/10";
const rowClass = "flex min-h-14 items-center gap-3 border-b border-linha py-3";

export default function DespesasPage({ searchParams }: PageProps<"/b/despesas">) {
  return (
    <Suspense fallback={<ScreenTop title="Despesas" stripe />}>
      <Expenses searchParams={searchParams} />
    </Suspense>
  );
}

function monthName(month: string) {
  return formatMonthLongBR(month).replace(/ de \d{4}$/, "");
}

async function Expenses({ searchParams }: { searchParams: PageProps<"/b/despesas">["searchParams"] }) {
  await requireOwner();
  const sp = await searchParams;
  await connection();
  const today = toDayKeyBR(new Date());
  const currentMonth = monthKeyOf(today);
  const month = isValidMonthKey(sp.mes) && sp.mes <= currentMonth ? sp.mes : currentMonth;
  const db = getDb();
  // Ao abrir as despesas, as fixas ativas que faltam são lançadas (sem duplicar).
  await ensureRecurringExpenses(db, today);
  const data = await getMonthExpenses(db, month);
  const name = monthName(month);
  const sameYear = month.slice(0, 4) === currentMonth.slice(0, 4);

  const coveredByFixed = new Set(data.recurring.filter((r) => r.active).map((r) => r.categoryId));
  const withVariable = new Set(data.variableByCategory.map((c) => c.categoryId));
  const emptyCategories = data.categories.filter((c) => c.active && !coveredByFixed.has(c.id) && !withVariable.has(c.id));
  const byDay = groupByDay(data.expenses);

  return (
    <div className="space-y-6">
      <ScreenTop
        title="Despesas"
        stripe
        aside={
          <div className="flex items-center">
            <Link href={`/b/despesas?mes=${shiftMonthKey(month, -1)}`} aria-label="Mês anterior" className={arrow}>
              <ChevronLeft aria-hidden className="size-5" />
            </Link>
            <span className="min-w-20 text-center text-[0.9375rem] font-semibold first-letter:uppercase">{sameYear ? name : formatMonthLongBR(month)}</span>
            {month < currentMonth ? (
              <Link href={`/b/despesas?mes=${shiftMonthKey(month, 1)}`} aria-label="Próximo mês" className={arrow}>
                <ChevronRight aria-hidden className="size-5" />
              </Link>
            ) : (
              <span aria-hidden className={cn(arrow, "opacity-30")}>
                <ChevronRight className="size-5" />
              </span>
            )}
          </div>
        }
      >
        <div>
          <p className="text-tinta-2">Saiu em {name}</p>
          <MoneyValue cents={data.totalCents} size="xl" className="text-[3.75rem] leading-none font-bold" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <BigStat value={<MoneyValue cents={data.fixedCents} size="md" className="font-bold" />} label="fixas, todo mês" />
          <BigStat value={<MoneyValue cents={data.variableCents} size="md" className="font-bold" />} label="variáveis" />
        </div>
      </ScreenTop>

      <FlashNotice ok={sp.ok} erro={sp.erro} />

      <BigActionLink href={`/b/despesas/nova?mes=${month}`}>Nova despesa</BigActionLink>

      <SectionColumns>
        <section aria-labelledby="fixas" className="space-y-1.5">
          <SectionTitle id="fixas" action={<span className="text-sm text-tinta-2">se repetem todo mês</span>}>
            Fixas
          </SectionTitle>
          {data.recurring.length === 0 ? (
            <p className="text-tinta-2">Nenhuma despesa fixa. Marque &quot;Repetir todo mês&quot; ao lançar o aluguel, a luz…</p>
          ) : (
            <ul className="border-t border-linha">
              {data.recurring.map((r) => (
                <RecurringItem key={r.id} recurring={r} month={month} />
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="variaveis" className="space-y-1.5">
          <SectionTitle id="variaveis" action={<span className="text-sm text-tinta-2">por categoria</span>}>
            Variáveis
          </SectionTitle>
          <ul className="border-t border-linha">
            {data.variableByCategory.map((c) => (
              <li key={c.categoryId} className={rowClass}>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{c.name}</div>
                  <div className="truncate text-sm text-tinta-2">{c.hint}</div>
                </div>
                <MoneyValue cents={c.totalCents} className="font-semibold" />
              </li>
            ))}
            {emptyCategories.map((c) => (
              <li key={c.id} className={cn(rowClass, "text-tinta-2")}>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{c.name}</div>
                  <div className="text-sm">nenhuma este mês</div>
                </div>
                <MoneyValue cents={0} />
              </li>
            ))}
          </ul>
          <p className="pt-2 text-sm text-tinta-2">
            O custo dos produtos vendidos não entra aqui: ele sai sozinho do preço de custo cadastrado no catálogo.
          </p>
        </section>

        <section aria-labelledby="lancamentos" className="space-y-1.5">
          <SectionTitle id="lancamentos">Lançamentos</SectionTitle>
          {byDay.length === 0 ? (
            <p className="text-tinta-2">Nenhuma despesa em {name}.</p>
          ) : (
            byDay.map(([dayKey, items]) => (
              <div key={dayKey}>
                <h3 className="pt-3 pb-1 text-sm font-semibold text-tinta-2 first-letter:uppercase">{formatDayShortBR(dayKey)}</h3>
                <ul className="border-t border-linha">
                  {items.map((e) => (
                    <li key={e.id}>
                      <Link href={`/b/despesas/${e.id}`} className={cn(rowClass, "hover:bg-cartao")}>
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-semibold">{e.description ?? e.categoryName}</div>
                          <div className="text-sm text-tinta-2">{expenseDetail(e)}</div>
                        </div>
                        {e.hasReceipt && <Paperclip aria-label="Tem comprovante" className="size-4 shrink-0 text-tinta-2" />}
                        <MoneyValue cents={e.amountCents} className="font-semibold" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </section>

        <details className="rounded-md border border-linha bg-cartao">
          <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold">Categorias de despesa</summary>
          <div className="space-y-3 border-t border-linha px-4 py-3">
            <ul className="divide-y divide-linha">
              {data.categories.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-1.5">
                  <span className={cn(!c.active && "text-tinta-2")}>
                    {c.name} {c.kind === "COMMISSION" && <span className="text-sm text-tinta-2">(exige barbeiro)</span>}{" "}
                    {!c.active && <StatusBadge>desativada</StatusBadge>}
                  </span>
                  <form action={toggleCategoryAction.bind(null, c.id, !c.active, month)}>
                    <button type="submit" className={pillClass("contorno")}>
                      {c.active ? "Desativar" : "Reativar"}
                    </button>
                  </form>
                </li>
              ))}
            </ul>
            <form action={createCategoryAction} className="flex gap-2">
              <input type="hidden" name="mes" value={month} />
              <input name="name" required maxLength={40} placeholder="Nova categoria (ex.: Água)" aria-label="Nova categoria" className={fieldClass} />
              <button type="submit" className={pillClass("contorno", "min-h-12")}>
                Criar
              </button>
            </form>
          </div>
        </details>
      </SectionColumns>
    </div>
  );
}

function expenseDetail(e: ExpenseRow) {
  return [
    e.description ? e.categoryName : null,
    e.paymentMethod ? PAYMENT_METHOD_LABELS[e.paymentMethod] : "forma não informada",
    e.barberName,
    e.recurringExpenseId ? "fixa" : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function groupByDay(expenses: ExpenseRow[]): [string, ExpenseRow[]][] {
  const map = new Map<string, ExpenseRow[]>();
  for (const e of expenses) map.set(e.dayKey, [...(map.get(e.dayKey) ?? []), e]);
  return [...map];
}

function RecurringItem({ recurring: r, month }: { recurring: RecurringRow; month: string }) {
  const how = [`dia ${r.dayOfMonth}`, r.paymentMethod ? PAYMENT_METHOD_LABELS[r.paymentMethod] : null, r.barberName].filter(Boolean).join(", ");
  return (
    <li className="border-b border-linha">
      <details className="group">
        <summary className={cn("flex min-h-14 cursor-pointer list-none items-center gap-3 py-3 [&::-webkit-details-marker]:hidden", !r.active && "text-tinta-2")}>
          <div className="min-w-0 flex-1">
            <div className="font-semibold">
              {r.description ?? r.categoryName} {!r.active && <StatusBadge>desativada</StatusBadge>}
            </div>
            <div className="text-sm text-tinta-2">
              {r.description ? `${r.categoryName}, ` : ""}
              {how}
            </div>
          </div>
          <MoneyValue cents={r.amountCents} className="font-semibold" />
        </summary>
        <div className="space-y-3 pb-4">
          <form action={updateRecurringAction.bind(null, r.id, month)} className="space-y-3 rounded-md border border-linha bg-cartao p-3">
            <div className="grid grid-cols-2 gap-2">
              <Field label="Valor (R$)">
                <input name="amount" required inputMode="decimal" defaultValue={formatCentsForInput(r.amountCents)} className={fieldClass} />
              </Field>
              <Field label="Dia do mês">
                <input name="dayOfMonth" required inputMode="numeric" defaultValue={r.dayOfMonth} className={fieldClass} />
              </Field>
            </div>
            <Field label="Como paga">
              <select name="paymentMethod" defaultValue={r.paymentMethod ?? ""} className={fieldClass}>
                <option value="">Não informado</option>
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Descrição" optional>
              <input name="description" maxLength={200} defaultValue={r.description ?? ""} className={fieldClass} />
            </Field>
            <p className="text-sm text-tinta-2">Vale para os próximos meses; o que já foi lançado não muda. Dia 31 em mês de 30 cai no último dia.</p>
            <button type="submit" className={pillClass("primaria", "w-full")}>
              Salvar a fixa
            </button>
          </form>
          <form action={toggleRecurringAction.bind(null, r.id, !r.active, month)}>
            <button type="submit" className={pillClass("contorno", "w-full")}>
              {r.active ? "Parar de repetir (desativar)" : "Voltar a repetir (reativar)"}
            </button>
          </form>
        </div>
      </details>
    </li>
  );
}
