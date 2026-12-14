"use client";

// Interação da tela Lançar: confirmar comandas do App Barber (uma a uma ou em lote nos dias
// passados), lançar cliente sem agendamento (serviço + pagamento) e desfazer pelo toast.
// Enquanto salva, todos os botões ficam desabilitados; o lançamento rápido manda um requestId
// (UUID) por toque, e o servidor recusa o repetido (toque duplo).

import Link from "next/link";
import { useCallback, useState, useTransition } from "react";
import { confirmAction, quickLaunchAction, undoAction, type LaunchActionResult, type UndoRef } from "@/app/b/lancar/actions";
import { ServiceButton, ServiceLink } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { PaymentBadge, PaymentButton } from "@/components/ui-barber/payment";
import { SectionTitle } from "@/components/ui-barber/screen-top";
import { Toast } from "@/components/ui-barber/toast";
import { PAYMENT_METHODS } from "@/domain/payments";
import { launchOptionKey, type LaunchOption, type LaunchPayment } from "@/domain/quick-launch";
import { formatTimeBR } from "@/lib/dates";
import { plural } from "@/lib/labels";
import { cn } from "@/lib/utils";
import type { LaunchedRow, PendingCard } from "@/server/launch";

const PAYMENTS: LaunchPayment[] = [...PAYMENT_METHODS, "CLUB"];

type ToastState = { message: string; undo: UndoRef | null } | null;

export function LaunchBoard({
  dayKey,
  isToday,
  barberId,
  barberName,
  pending,
  options,
  launched,
}: {
  dayKey: string;
  isToday: boolean;
  barberId: string;
  barberName: string;
  pending: PendingCard[];
  options: LaunchOption[];
  launched: LaunchedRow[];
}) {
  const [busy, startTransition] = useTransition();
  const [toast, setToast] = useState<ToastState>(null);
  const [undoing, setUndoing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [optionKey, setOptionKey] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [time, setTime] = useState("");

  const closeToast = useCallback(() => setToast(null), []);

  function run(action: () => Promise<LaunchActionResult>, onOk?: () => void) {
    if (busy) return;
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        setToast({ message: result.message, undo: result.undo });
        onOk?.();
      } else {
        setError(result.error);
      }
    });
  }

  function undo() {
    if (!toast?.undo || undoing) return;
    const ref = toast.undo;
    setUndoing(true);
    startTransition(async () => {
      const result = await undoAction(ref);
      setUndoing(false);
      if (result.ok) setToast({ message: "Desfeito", undo: null });
      else setError(result.error);
    });
  }

  const confirmOne = (id: string, choice: LaunchPayment | "NO_SHOW") =>
    run(() => confirmAction({ ids: [id], choice }), () => setSelectedIds((ids) => ids.filter((x) => x !== id)));
  const confirmSelected = (choice: LaunchPayment | "NO_SHOW") => run(() => confirmAction({ ids: selectedIds, choice }), () => setSelectedIds([]));

  function chooseOption(key: string) {
    setOptionKey((current) => (current === key ? null : key));
    setRequestId(crypto.randomUUID());
  }

  function pay(payment: LaunchPayment) {
    if (!optionKey || !requestId) {
      setError("Escolha primeiro o que foi feito.");
      return;
    }
    run(
      () => quickLaunchAction({ requestId, barberId, option: optionKey, payment, dayKey, time: isToday ? "" : time }),
      () => {
        setOptionKey(null);
        setRequestId(null);
      },
    );
  }

  const allSelected = pending.length > 0 && selectedIds.length === pending.length;

  return (
    <div className="space-y-8">
      {error && (
        <Notice tone="erro" action={<button type="button" onClick={() => setError(null)} className="min-h-11 font-semibold underline underline-offset-4">Fechar</button>}>
          {error}
        </Notice>
      )}

      {/* ─── Agendados no App Barber ─────────────────────────────────── */}
      <div className="space-y-8 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-8 lg:space-y-0 lg:[&>section:last-child]:col-span-2">
        <section aria-labelledby="agendados" className="space-y-3">
          <SectionTitle
            id="agendados"
            action={
              !isToday && pending.length > 1 ? (
                <button
                  type="button"
                  onClick={() => setSelectedIds(allSelected ? [] : pending.map((p) => p.id))}
                  className="min-h-11 font-semibold text-tinta underline underline-offset-4"
                >
                  {allSelected ? "Desmarcar todas" : "Selecionar todas"}
                </button>
              ) : undefined
            }
          >
            Agendados no App Barber
          </SectionTitle>
          {pending.length === 0 ? (
            <Notice>Nenhum agendamento do App Barber neste dia. Importe o Histórico de Comandas.</Notice>
          ) : (
            <ul className="space-y-3">
              {pending.map((p) => {
                const selected = selectedIds.includes(p.id);
                return (
                  <li key={p.id} className={cn("rounded-md border bg-cartao p-4", selected ? "border-tinta" : "border-linha")}>
                    <div className="flex items-start gap-3">
                      {!isToday && (
                        <input
                          type="checkbox"
                          checked={selected}
                          onChange={() => setSelectedIds((ids) => (selected ? ids.filter((x) => x !== p.id) : [...ids, p.id]))}
                          aria-label={`Selecionar a comanda das ${formatTimeBR(p.scheduledAt)}`}
                          className="mt-1 size-6 shrink-0 accent-tinta"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="font-condensed text-[1.375rem] leading-7 font-bold">{formatTimeBR(p.scheduledAt)}</p>
                        <p className={cn("truncate", !p.ruleLabel && "text-tinta-2")}>{p.ruleLabel ?? "A classificar depois"}</p>
                      </div>
                      <MoneyValue cents={p.valueCents} size="lg" />
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label={`Como pagou a comanda das ${formatTimeBR(p.scheduledAt)}`}>
                      {PAYMENTS.map((method) => (
                        <PaymentButton key={method} method={method} suggested={p.suggested === method} disabled={busy} onClick={() => confirmOne(p.id, method)} />
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => confirmOne(p.id, "NO_SHOW")}
                      className="mt-2 min-h-11 font-semibold text-tinta-2 underline underline-offset-4 disabled:opacity-50"
                    >
                      Cliente não veio
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {selectedIds.length > 0 && (
            <div className="sticky bottom-[calc(var(--bottom-nav-h)+0.5rem)] z-10 space-y-2 rounded-md border border-tinta bg-cartao p-3">
              <p className="font-semibold">
                Aplicar a mesma forma em {plural(selectedIds.length, "comanda", "comandas")}
              </p>
              <div className="grid grid-cols-3 gap-2">
                {PAYMENTS.map((method) => (
                  <PaymentButton key={method} method={method} disabled={busy} onClick={() => confirmSelected(method)} />
                ))}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => confirmSelected("NO_SHOW")}
                  className="min-h-12 rounded-lg border border-campo bg-cartao px-2 font-semibold disabled:opacity-50"
                >
                  Não veio
                </button>
              </div>
            </div>
          )}
        </section>

        {/* ─── Cliente sem agendamento ─────────────────────────────────── */}
        <section aria-labelledby="sem-agendamento" className="space-y-4">
          <SectionTitle id="sem-agendamento">Cliente sem agendamento</SectionTitle>
          <div className="space-y-2">
            <h3 className="text-lg font-semibold">1. O que foi feito</h3>
            <div className="grid grid-cols-2 gap-2">
              {options.map((o) => {
                const key = launchOptionKey(o);
                return (
                  <ServiceButton key={key} name={o.label} priceCents={o.priceCents} selected={optionKey === key} disabled={busy} onClick={() => chooseOption(key)} />
                );
              })}
              <ServiceLink href={`/b/visitas/nova?dia=${dayKey}&barbeiro=${barberId}`}>Outro valor ou mais itens</ServiceLink>
            </div>
          </div>

          {!isToday && (
            <label className="block space-y-1">
              <span className="block font-semibold">Horário (opcional)</span>
              <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={cn(fieldClass, "max-w-40")} />
              <span className="block text-sm text-tinta-2">Sem horário, a visita conta nos totais mas fica fora do mapa de horários.</span>
            </label>
          )}

          <div className="space-y-2">
            <h3 className="text-lg font-semibold">2. Como pagou</h3>
            {!optionKey && <p className="text-tinta-2">Toque no serviço acima e depois na forma de pagamento.</p>}
            <div className="grid grid-cols-2 gap-2">
              {PAYMENT_METHODS.map((method) => (
                <PaymentButton key={method} method={method} variant="pill" disabled={busy || !optionKey} onClick={() => pay(method)} />
              ))}
              <PaymentButton method="CLUB" variant="pill" disabled={busy || !optionKey} onClick={() => pay("CLUB")} className="col-span-2" />
            </div>
          </div>
        </section>

        {/* ─── Lançados ─────────────────────────────────────────────────── */}
        <section aria-labelledby="lancados" className="space-y-1">
          <SectionTitle id="lancados">{isToday ? "Lançados hoje" : "Lançados no dia"}</SectionTitle>
          {launched.length === 0 ? (
            <p className="text-tinta-2">Nada lançado para {barberName} neste dia.</p>
          ) : (
            <ul className="divide-y divide-linha">
              {launched.map((row) =>
                row.kind === "noShow" ? (
                  <li key={`ns-${row.id}`} className="flex min-h-14 items-center gap-3 py-2">
                    <span className="w-12 shrink-0 tabular-nums">{formatTimeBR(row.scheduledAt)}</span>
                    <span className="min-w-0 flex-1 text-tinta-2">Não veio</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(() => undoAction({ kind: "confirmation", id: row.id }))}
                      className="min-h-11 shrink-0 font-semibold text-tinta underline underline-offset-4 disabled:opacity-50"
                    >
                      Desfazer
                    </button>
                  </li>
                ) : (
                  <li key={row.id} className="flex min-h-14 items-center gap-3 py-2">
                    <Link href={`/b/visitas/${row.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                      <span className="w-12 shrink-0 tabular-nums">{row.approximate ? "—" : formatTimeBR(row.performedAt)}</span>
                      <span className="min-w-0 flex-1 truncate">{row.label ?? <span className="text-tinta-2">A classificar</span>}</span>
                      <PaymentBadge method={row.payment} className="shrink-0" />
                      <MoneyValue cents={row.totalCents} className="w-20 shrink-0 text-right font-semibold" />
                    </Link>
                    {row.confirmationId && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => run(() => undoAction({ kind: "confirmation", id: row.confirmationId! }))}
                        aria-label={`Desfazer a confirmação das ${formatTimeBR(row.performedAt)}`}
                        className="min-h-11 shrink-0 text-sm font-semibold text-tinta underline underline-offset-4 disabled:opacity-50"
                      >
                        Desfazer
                      </button>
                    )}
                  </li>
                ),
              )}
            </ul>
          )}
        </section>
      </div>

      <Toast message={toast?.message ?? null} onUndo={toast?.undo ? undo : undefined} undoing={undoing} onClose={closeToast} />
    </div>
  );
}
