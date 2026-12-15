"use client";

// Formulário de metas do mês de um barbeiro: Serviço, Extra e Produto em R$, total e meta diária
// ao vivo, ajuste opcional dos dias de trabalho e "Copiar metas do mês anterior" (preenche o
// formulário; só grava ao tocar em "Salvar metas").

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveGoalAction, type GoalFormState } from "@/app/b/metas/editar/actions";
import { bigActionClass, pillClass } from "@/components/ui-barber/buttons";
import { fieldClass, MoneyField } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { formatCentsForInput, parseBRLToCents } from "@/lib/money";

export type GoalValues = { serviceCents: number; extraCents: number; productCents: number; workDaysOverride: number | null };

const toText = (cents: number) => (cents === 0 ? "" : formatCentsForInput(cents));

export function GoalForm({
  barberId,
  monthKey,
  monthLabel,
  initial,
  previous,
  previousLabel,
  workDaysTotal,
  explanation,
}: {
  barberId: string;
  monthKey: string;
  /** "dezembro" */
  monthLabel: string;
  initial: GoalValues | null;
  previous: GoalValues | null;
  /** "novembro" */
  previousLabel: string;
  /** Dias de trabalho pelos Horários (sem ajuste). */
  workDaysTotal: number;
  explanation: string;
}) {
  const [state, action, pending] = useActionState<GoalFormState, FormData>(saveGoalAction, { error: null });
  const [service, setService] = useState(toText(initial?.serviceCents ?? 0));
  const [extra, setExtra] = useState(toText(initial?.extraCents ?? 0));
  const [product, setProduct] = useState(toText(initial?.productCents ?? 0));
  const [days, setDays] = useState(initial?.workDaysOverride ? String(initial.workDaysOverride) : "");
  const [manual, setManual] = useState(initial?.workDaysOverride != null);

  const cents = (text: string) => (text.trim() === "" ? 0 : (parseBRLToCents(text) ?? 0));
  const total = cents(service) + cents(extra) + cents(product);
  const manualDays = /^\d{1,2}$/.test(days.trim()) && Number(days) >= 1 && Number(days) <= 31 ? Number(days) : null;
  const usedDays = manual && manualDays !== null ? manualDays : workDaysTotal;
  const daily = usedDays === 0 ? 0 : Math.round(total / usedDays);

  function copyPrevious() {
    if (!previous) return;
    setService(toText(previous.serviceCents));
    setExtra(toText(previous.extraCents));
    setProduct(toText(previous.productCents));
    setManual(previous.workDaysOverride !== null);
    setDays(previous.workDaysOverride ? String(previous.workDaysOverride) : "");
  }

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="barberId" value={barberId} />
      <input type="hidden" name="month" value={monthKey} />
      <input type="hidden" name="workDays" value={manual ? days : ""} />

      {state.error && <Notice tone="erro">{state.error}</Notice>}

      <section className="space-y-3.5" aria-labelledby="quanto">
        <h2 id="quanto" className="text-2xl font-bold">
          Quanto quer fazer no mês
        </h2>
        <MoneyField label="Serviço" name="service" value={service} onChange={(e) => setService(e.target.value)} />
        <MoneyField label="Extra" name="extra" value={extra} onChange={(e) => setExtra(e.target.value)} />
        <MoneyField label="Produto" name="product" value={product} onChange={(e) => setProduct(e.target.value)} />
        <div className="flex items-baseline justify-between border-t border-linha pt-2.5" aria-live="polite">
          <span className="font-semibold">Meta do mês</span>
          <MoneyValue cents={total} size="xl" condensed className="font-bold" />
        </div>
      </section>

      <section className="space-y-2" aria-labelledby="dias">
        <h2 id="dias" className="text-2xl font-bold">
          Dias de trabalho
        </h2>
        <div className="space-y-2.5 rounded-md border border-linha bg-cartao p-3.5">
          <div className="flex items-baseline justify-between gap-3">
            <span>Pelos horários</span>
            <span className="font-condensed text-[1.75rem] font-bold whitespace-nowrap">
              {workDaysTotal} {workDaysTotal === 1 ? "dia" : "dias"}
            </span>
          </div>
          <p className="text-sm text-tinta-2">{explanation}</p>
          {manual && (
            <label className="block space-y-1">
              <span className="block text-sm text-tinta-2">Dias de trabalho em {monthLabel} (ajuste à mão)</span>
              <input
                className={fieldClass}
                inputMode="numeric"
                autoComplete="off"
                value={days}
                onChange={(e) => setDays(e.target.value)}
                placeholder={String(workDaysTotal)}
                aria-invalid={days.trim() !== "" && manualDays === null ? true : undefined}
              />
            </label>
          )}
          <div className="flex gap-2">
            <Link href="/b/horarios" className={pillClass("contorno", "flex-1 font-medium")}>
              Ver horários
            </Link>
            <button
              type="button"
              className={pillClass("contorno", "flex-1 font-medium")}
              onClick={() => {
                setManual(!manual);
                if (manual) setDays("");
              }}
            >
              {manual ? "Usar os horários" : "Ajustar na mão"}
            </button>
          </div>
        </div>
      </section>

      <div>
        <div className="flex items-baseline justify-between gap-3 rounded-md border border-tinta px-4 py-3.5">
          <span>Meta diária</span>
          <span className="whitespace-nowrap">
            <MoneyValue cents={daily} size="lg" condensed className="font-bold" />
            <span className="text-tinta-2"> por dia</span>
          </span>
        </div>
        <p className="mt-2 text-sm text-tinta-2">
          {usedDays === 0 ? "Sem dias de trabalho: confira os horários." : `Meta do mês dividida por ${usedDays} ${usedDays === 1 ? "dia" : "dias"}. Durante o mês ela se atualiza com o que faltar.`}
        </p>
      </div>

      <div className="space-y-2.5">
        <button type="submit" disabled={pending} className={bigActionClass("primaria")}>
          {pending ? "Salvando…" : "Salvar metas"}
        </button>
        {previous && (
          <button type="button" onClick={copyPrevious} className={bigActionClass("contorno", "min-h-12 text-base font-medium")}>
            Copiar metas de {previousLabel}
          </button>
        )}
      </div>
    </form>
  );
}
