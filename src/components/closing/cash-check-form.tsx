"use client";

import { useActionState, useMemo, useState } from "react";
import { Check } from "lucide-react";
import { saveCashClosingAction, type CashActionState } from "@/app/fechamento/actions";
import { BigActionButton } from "@/components/ui-barber/buttons";
import { MoneyField, fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { SectionTitle } from "@/components/ui-barber/screen-top";
import { expectedCash } from "@/domain/closing";
import { formatTimeBR } from "@/lib/dates";
import { formatCentsForInput, parseBRLToCents } from "@/lib/money";
import type { SavedClosingView } from "@/server/closing";

const initialState: CashActionState = { error: null };

/** Falta em couro sobre couro-claro; sobra em navalha-texto; "Bateu certinho" em verde dinheiro. */
function Result({ cents }: { cents: number }) {
  if (cents === 0) {
    return (
      <p className="flex items-center gap-2 font-condensed text-[28px] leading-8 font-bold text-dinheiro">
        <Check aria-hidden strokeWidth={3} className="size-7" />
        Bateu certinho
      </p>
    );
  }
  if (cents < 0) {
    return (
      <p className="rounded-md bg-couro-claro px-3 py-2 text-couro">
        <span className="font-semibold">Falta </span>
        <MoneyValue cents={-cents} size="lg" />
      </p>
    );
  }
  return (
    <p className="text-navalha-texto">
      <span className="font-semibold">Sobra </span>
      <MoneyValue cents={cents} size="lg" />
    </p>
  );
}

function Line({ label, children, strong = false }: { label: string; children: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className={strong ? "font-semibold" : "text-navalha-texto"}>{label}</span>
      <span className={strong ? "font-semibold" : undefined}>{children}</span>
    </div>
  );
}

/**
 * Conferência da gaveta: troco do início + dinheiro recebido = deveria ter; compara com o que tem
 * na gaveta. O cálculo aqui é só para mostrar ao vivo; o servidor recalcula ao salvar.
 */
export function CashCheckForm({
  dayKey,
  cashSalesCents,
  suggestedOpeningCashCents,
  closing,
  stale,
}: {
  dayKey: string;
  cashSalesCents: number;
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
  const expected = openingCents !== null && openingCents >= 0 ? expectedCash(openingCents, cashSalesCents) : null;
  const currentExpectedOfSaved = closing ? expectedCash(closing.openingCashCents, cashSalesCents) : null;

  return (
    <section aria-labelledby="gaveta" className="space-y-3 rounded-md border border-linha bg-toalha p-4">
      <SectionTitle id="gaveta">Conferência da gaveta</SectionTitle>

      {closing && stale && (
        <Notice tone="latao" title="O dinheiro do dia mudou depois do fechamento">
          Entraram ou mudaram visitas em dinheiro. Agora deveria ter <MoneyValue cents={currentExpectedOfSaved!} className="font-semibold" /> (era{" "}
          <MoneyValue cents={closing.expectedCashCents} />
          ). Conte de novo e feche o dia.
        </Notice>
      )}

      {closing && !editing && (
        <div className="space-y-2">
          <p className="font-condensed text-[22px] font-bold">Dia fechado às {formatTimeBR(closing.closedAt)}</p>
          <div className="divide-y divide-linha">
            <Line label="Troco do início">
              <MoneyValue cents={closing.openingCashCents} />
            </Line>
            <Line label="Dinheiro recebido">
              <MoneyValue cents={closing.expectedCashCents - closing.openingCashCents} />
            </Line>
            <Line label="Deveria ter" strong>
              <MoneyValue cents={closing.expectedCashCents} />
            </Line>
            <Line label="Tinha na gaveta" strong>
              <MoneyValue cents={closing.countedCashCents} />
            </Line>
          </div>
          <Result cents={closing.differenceCents} />
          {closing.notes && <p className="rounded-md bg-espuma px-3 py-2">{closing.notes}</p>}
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
            hint="O dinheiro que já estava na gaveta ao abrir."
          />
          <div className="divide-y divide-linha">
            <Line label="Dinheiro recebido">
              <MoneyValue cents={cashSalesCents} />
            </Line>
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
            <span className="block text-sm text-navalha-texto">Observação (opcional)</span>
            <input name="notes" maxLength={500} autoComplete="off" defaultValue={closing?.notes ?? ""} className={fieldClass} />
          </label>

          {state.error && <Notice tone="couro">{state.error}</Notice>}

          <BigActionButton type="submit" disabled={pending}>
            {pending ? "Salvando…" : "Fechar o dia"}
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
