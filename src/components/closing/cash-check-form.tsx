"use client";

import { useActionState, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { saveCashClosingAction, type CashActionState } from "@/app/b/caixa/actions";
import { BigActionButton } from "@/components/ui-barber/buttons";
import { MoneyField, fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { SectionTitle } from "@/components/ui-barber/screen-top";
import { drawerExpected } from "@/domain/cash";
import { formatTimeBR } from "@/lib/dates";
import { formatCentsForInput, parseBRLToCents } from "@/lib/money";
import type { SavedClosingView } from "@/server/closing";

const initialState: CashActionState = { error: null };

/** "Faltam na gaveta" em destaque sobre a faixa linha; sobra em tinta-2; "Bateu certinho" com o check ok. */
function Result({ cents }: { cents: number }) {
  if (cents === 0) {
    return (
      <p className="flex items-center gap-2 font-condensed text-[1.75rem] leading-8 font-bold text-ok">
        <Check aria-hidden strokeWidth={3} className="size-7" />
        Bateu certinho
      </p>
    );
  }
  const amount = Math.abs(cents);
  const verb = cents < 0 ? (amount < 200 ? "Falta" : "Faltam") : amount < 200 ? "Sobra" : "Sobram";
  return (
    <p className={cents < 0 ? "flex items-center justify-between gap-3 rounded-md bg-linha px-3.5 py-3 text-tinta" : "flex items-center justify-between gap-3 px-3.5 py-3 text-tinta-2"}>
      <span className="font-semibold">{verb} na gaveta</span>
      <MoneyValue cents={amount} size="lg" className="font-bold" />
    </p>
  );
}

function Line({ label, children, strong = false }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className={strong ? "font-semibold" : "text-tinta-2"}>{label}</span>
      <span className={strong ? "font-semibold" : undefined}>{children}</span>
    </div>
  );
}

/**
 * Conferência da gaveta: troco do início + dinheiro recebido − despesas pagas em dinheiro = deveria
 * ter; compara com o que tem na gaveta. O cálculo aqui é só para mostrar ao vivo; o servidor
 * recalcula ao salvar ("Fechar o caixa").
 */
export function CashCheckForm({
  dayKey,
  cashSalesCents,
  cashExpensesCents,
  suggestedOpeningCashCents,
  closing,
  stale,
}: {
  dayKey: string;
  cashSalesCents: number;
  cashExpensesCents: number;
  suggestedOpeningCashCents: number;
  closing: SavedClosingView | null;
  stale: boolean;
}) {
  const save = useMemo(() => saveCashClosingAction.bind(null, dayKey), [dayKey]);
  const [state, action, pending] = useActionState(save, initialState);
  const [editing, setEditing] = useState(!closing || stale);
  const [opening, setOpening] = useState(formatCentsForInput(closing?.openingCashCents ?? suggestedOpeningCashCents));
  const [counted, setCounted] = useState(closing ? formatCentsForInput(closing.countedCashCents) : "");

  const openingCents = opening.trim() === "" ? 0 : parseBRLToCents(opening);
  const countedCents = counted.trim() === "" ? null : parseBRLToCents(counted);
  const expectedOf = (opening: number) => drawerExpected({ openingCashCents: opening, cashPaymentsCents: cashSalesCents, cashExpensesCents });
  const expected = openingCents !== null && openingCents >= 0 ? expectedOf(openingCents) : null;
  const currentExpectedOfSaved = closing ? expectedOf(closing.openingCashCents) : null;

  return (
    <section aria-labelledby="gaveta" className="space-y-3 rounded-md border border-linha bg-cartao p-4">
      <SectionTitle id="gaveta">Conferência da gaveta</SectionTitle>
      {editing && <p className="text-tinta-2">Conte o dinheiro e digite o valor.</p>}

      {closing && stale && (
        <Notice tone="aviso" title="O dinheiro do dia mudou depois do fechamento">
          Entraram ou mudaram comandas ou despesas em dinheiro. Agora deveria ter <MoneyValue cents={currentExpectedOfSaved!} className="font-semibold" /> (era{" "}
          <MoneyValue cents={closing.expectedCashCents} />
          ). Conte de novo e feche o caixa.
        </Notice>
      )}

      {closing && !editing && (
        <div className="space-y-2">
          <p className="font-condensed text-[1.375rem] font-bold">Caixa fechado às {formatTimeBR(closing.closedAt)}</p>
          <div className="divide-y divide-linha">
            <Line label="Troco do início">
              <MoneyValue cents={closing.openingCashCents} />
            </Line>
            <Line label="Dinheiro recebido">
              <MoneyValue cents={closing.expectedCashCents - closing.openingCashCents + closing.cashExpensesCents} />
            </Line>
            {closing.cashExpensesCents > 0 && (
              <Line label="Despesas pagas em dinheiro">
                − <MoneyValue cents={closing.cashExpensesCents} />
              </Line>
            )}
            <Line label="Deveria ter" strong>
              <MoneyValue cents={closing.expectedCashCents} />
            </Line>
            <Line label="Tinha na gaveta" strong>
              <MoneyValue cents={closing.countedCashCents} />
            </Line>
          </div>
          <Result cents={closing.differenceCents} />
          {closing.notes && <p className="rounded-md bg-fundo px-3 py-2">{closing.notes}</p>}
          <BigActionButton tone="contorno" onClick={() => setEditing(true)}>
            Refazer conferência
          </BigActionButton>
        </div>
      )}

      {editing && (
        <form action={action} className="space-y-3">
          <MoneyField
            label="Troco do início"
            name="opening"
            value={opening}
            onChange={(e) => setOpening(e.target.value)}
            hint="O dinheiro que já estava na gaveta ao abrir. Já vem com o que ficou no último fechamento (a gaveta não é esvaziada); mude se tirou dinheiro."
          />
          <div className="divide-y divide-linha">
            <Line label="Dinheiro recebido hoje">
              <MoneyValue cents={cashSalesCents} />
            </Line>
            {cashExpensesCents > 0 && (
              <Line label="Despesas pagas em dinheiro">
                − <MoneyValue cents={cashExpensesCents} />
              </Line>
            )}
            <Line label="Deveria ter" strong>
              {expected === null ? "—" : <MoneyValue cents={expected} size="md" />}
            </Line>
          </div>
          <MoneyField
            label="Tem na gaveta"
            name="counted"
            size="lg"
            required
            value={counted}
            onChange={(e) => setCounted(e.target.value)}
          />
          <div aria-live="polite">
            {expected !== null && countedCents !== null && countedCents >= 0 && <Result cents={countedCents - expected} />}
          </div>

          <label className="block space-y-1">
            <span className="block text-sm text-tinta-2">Observação (opcional)</span>
            <input name="notes" maxLength={500} autoComplete="off" defaultValue={closing?.notes ?? ""} className={fieldClass} />
          </label>

          {state.error && <Notice tone="erro">{state.error}</Notice>}

          <BigActionButton type="submit" disabled={pending}>
            {pending ? "Salvando…" : "Fechar o caixa"}
          </BigActionButton>
          {closing && !stale && (
            <BigActionButton tone="contorno" onClick={() => setEditing(false)}>
              Cancelar
            </BigActionButton>
          )}
        </form>
      )}
    </section>
  );
}
