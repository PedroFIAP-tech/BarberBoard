"use client";

// Formulários de metas do mês.
// - Barbeiro: a meta principal é UMA meta de faturamento total; "Dividir por tipo" (Serviço, Extra,
//   Produto) é opcional e fica fechado por padrão (abre sozinho se já houver meta por tipo). Meta diária
//   ao vivo pela geral, ajuste opcional dos dias de trabalho e "Copiar metas do mês anterior" (preenche o
//   formulário; só grava ao tocar em "Salvar metas").
// - Unidade: só a meta geral; vazio = soma das metas dos barbeiros.

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveGoalAction, saveUnitGoalAction, type GoalFormState } from "@/app/b/metas/editar/actions";
import { bigActionClass, pillClass } from "@/components/ui-barber/buttons";
import { fieldClass, MoneyField } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { formatCentsForInput, parseBRLToCents } from "@/lib/money";

export type GoalValues = { totalCents: number; serviceCents: number; extraCents: number; productCents: number; workDaysOverride: number | null };

const toText = (cents: number) => (cents === 0 ? "" : formatCentsForInput(cents));
const cents = (text: string) => (text.trim() === "" ? 0 : (parseBRLToCents(text) ?? 0));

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
  const [total, setTotal] = useState(toText(initial?.totalCents ?? 0));
  const [service, setService] = useState(toText(initial?.serviceCents ?? 0));
  const [extra, setExtra] = useState(toText(initial?.extraCents ?? 0));
  const [product, setProduct] = useState(toText(initial?.productCents ?? 0));
  const [byType, setByType] = useState(initial !== null && initial.serviceCents + initial.extraCents + initial.productCents > 0);
  const [days, setDays] = useState(initial?.workDaysOverride ? String(initial.workDaysOverride) : "");
  const [manual, setManual] = useState(initial?.workDaysOverride != null);

  const totalCents = cents(total);
  const typesCents = cents(service) + cents(extra) + cents(product);
  const manualDays = /^\d{1,2}$/.test(days.trim()) && Number(days) >= 1 && Number(days) <= 31 ? Number(days) : null;
  const usedDays = manual && manualDays !== null ? manualDays : workDaysTotal;
  const daily = usedDays === 0 ? 0 : Math.round(totalCents / usedDays);

  function copyPrevious() {
    if (!previous) return;
    setTotal(toText(previous.totalCents));
    setService(toText(previous.serviceCents));
    setExtra(toText(previous.extraCents));
    setProduct(toText(previous.productCents));
    setByType(previous.serviceCents + previous.extraCents + previous.productCents > 0);
    setManual(previous.workDaysOverride !== null);
    setDays(previous.workDaysOverride ? String(previous.workDaysOverride) : "");
  }

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="barberId" value={barberId} />
      <input type="hidden" name="month" value={monthKey} />
      <input type="hidden" name="workDays" value={manual ? days : ""} />
      {/* Fechado = sem meta por tipo (os campos somem e vão vazios). */}
      {!byType && (
        <>
          <input type="hidden" name="service" value="" />
          <input type="hidden" name="extra" value="" />
          <input type="hidden" name="product" value="" />
        </>
      )}

      {state.error && <Notice tone="erro">{state.error}</Notice>}

      <section className="space-y-3.5" aria-labelledby="quanto">
        <h2 id="quanto" className="text-2xl font-bold">
          Meta do mês
        </h2>
        <MoneyField label="Faturamento total do mês" name="total" value={total} onChange={(e) => setTotal(e.target.value)} hint="Tudo o que entrar: serviços, extras e produtos." />

        <div className="rounded-md border border-linha bg-cartao">
          <button
            type="button"
            aria-expanded={byType}
            aria-controls="por-tipo"
            onClick={() => setByType(!byType)}
            className="flex min-h-12 w-full items-center justify-between gap-2 px-3.5 text-left font-semibold"
          >
            Dividir por tipo (opcional)
            <span className="text-sm font-normal text-tinta-2">{byType ? "Fechar" : "Serviço, Extra, Produto"}</span>
          </button>
          {byType && (
            <div id="por-tipo" className="space-y-3 border-t border-linha p-3.5">
              <MoneyField label="Serviço" name="service" value={service} onChange={(e) => setService(e.target.value)} />
              <MoneyField label="Extra" name="extra" value={extra} onChange={(e) => setExtra(e.target.value)} />
              <MoneyField label="Produto" name="product" value={product} onChange={(e) => setProduct(e.target.value)} />
              <p className={typesCents > totalCents ? "text-sm text-alerta" : "text-sm text-tinta-2"} aria-live="polite">
                Por tipo somam <MoneyValue cents={typesCents} />
                {typesCents > totalCents ? ": passa da meta do mês." : ". O acompanhamento usa a meta do mês."}
              </p>
            </div>
          )}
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

export function UnitGoalForm({ monthKey, initialCents, barbersSumCents, previousCents, previousLabel }: {
  monthKey: string;
  initialCents: number | null;
  barbersSumCents: number;
  previousCents: number | null;
  previousLabel: string;
}) {
  const [state, action, pending] = useActionState<GoalFormState, FormData>(saveUnitGoalAction, { error: null });
  const [total, setTotal] = useState(initialCents === null ? "" : formatCentsForInput(initialCents));
  return (
    <form action={action} className="space-y-5">
      <input type="hidden" name="month" value={monthKey} />
      {state.error && <Notice tone="erro">{state.error}</Notice>}
      <section className="space-y-3.5" aria-labelledby="unidade">
        <h2 id="unidade" className="text-2xl font-bold">
          Meta da Unidade
        </h2>
        <MoneyField
          label="Faturamento total do mês"
          name="total"
          value={total}
          onChange={(e) => setTotal(e.target.value)}
          hint="Com a recorrência do clube. Vazio = a soma das metas dos barbeiros."
        />
        <div className="flex items-baseline justify-between gap-3 border-t border-linha pt-2.5">
          <span className="text-tinta-2">Soma das metas dos barbeiros</span>
          <MoneyValue cents={barbersSumCents} className="font-semibold" />
        </div>
      </section>
      <div className="space-y-2.5">
        <button type="submit" disabled={pending} className={bigActionClass("primaria")}>
          {pending ? "Salvando…" : total.trim() === "" ? "Usar a soma dos barbeiros" : "Salvar meta da Unidade"}
        </button>
        {previousCents !== null && (
          <button type="button" onClick={() => setTotal(formatCentsForInput(previousCents))} className={bigActionClass("contorno", "min-h-12 text-base font-medium")}>
            Copiar a meta de {previousLabel}
          </button>
        )}
      </div>
    </form>
  );
}
