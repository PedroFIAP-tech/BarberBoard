"use client";

// Comanda: o que foi feito (itens, + Serviço, + Produto, Desconto), total, como pagou e Finalizar.
// Fechada: resumo, pagamentos e "Desfazer finalização" (só no mesmo dia). Chama as actions de
// app/b/comanda/actions.ts; a tela se atualiza pelo revalidatePath.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState, useTransition } from "react";
import { X } from "lucide-react";
import {
  addItemAction,
  discardAction,
  discountAction,
  finalizeAction,
  noShowAction,
  removeItemAction,
  undoFinalizeAction,
  type ComandaActionResult,
} from "@/app/b/comanda/actions";
import { BigActionButton, pillClass } from "@/components/ui-barber/buttons";
import { MoneyField } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { PaymentBadge } from "@/components/ui-barber/payment";
import { SectionTitle } from "@/components/ui-barber/screen-top";
import { Toast } from "@/components/ui-barber/toast";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { formatBRL, formatCentsForInput, parseBRLToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { CatalogOption, ComandaView } from "@/server/comanda";
import { PaymentPanel, paymentsOf, type PaymentChoice } from "./payment-panel";

/** "R$ 95" quando não tem centavos; senão "R$ 95,50". */
const short = (cents: number) => formatBRL(cents).replace(/,00$/, "");

function finalizeLabel(choice: PaymentChoice, totalCents: number, clubLabel: string | null): string {
  if (choice.kind === "CLUB") return `Finalizar no clube${clubLabel ? ` (${clubLabel})` : ""}`;
  if (totalCents === 0) return "Finalizar comanda, R$ 0";
  if (choice.kind === "SINGLE") {
    const parc = choice.method === "CREDIT" && choice.installments > 1 ? ` em ${choice.installments}x` : "";
    return `Finalizar comanda, ${short(totalCents)} no ${PAYMENT_METHOD_LABELS[choice.method]}${parc}`;
  }
  if (choice.kind === "SPLIT") return `Finalizar comanda, ${short(totalCents)} em ${choice.rows.length} formas`;
  return "Escolha como pagou";
}

export function ComandaBoard({ view, back }: { view: ComandaView; back: { href: string; label: string } }) {
  const agendaHref = back.href;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; undo: boolean } | null>(null);
  const [picker, setPicker] = useState<null | "SERVICE" | "PRODUCT" | "DISCOUNT">(null);
  const [discount, setDiscount] = useState(view.discountCents > 0 ? formatCentsForInput(view.discountCents) : "");
  const [choice, setChoice] = useState<PaymentChoice>({ kind: "NONE" });
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const closeToast = useCallback(() => setToast(null), []);

  const open = view.status === "OPEN";

  function act(fn: () => Promise<ComandaActionResult>, after?: (r: Extract<ComandaActionResult, { ok: true }>) => void) {
    setError(null);
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) {
        setError(r.error);
        return;
      }
      after?.(r);
    });
  }

  const addItem = (option: CatalogOption) => act(() => addItemAction({ id: view.id, kind: option.kind, refId: option.id }), () => setPicker(null));

  const applyDiscount = (cents: number) =>
    act(() => discountAction({ id: view.id, discountCents: cents }), () => {
      setPicker(null);
      setDiscount(cents > 0 ? formatCentsForInput(cents) : "");
    });

  const payments = paymentsOf(choice, view.totalCents);
  const canFinalize = open && view.items.length > 0 && (choice.kind === "CLUB" || view.totalCents === 0 || payments !== null);

  function finalize() {
    if (!canFinalize) return;
    const mode = choice.kind === "CLUB" ? { kind: "CLUB" as const } : { kind: "PAY" as const, payments: view.totalCents === 0 ? [] : payments! };
    act(
      () => finalizeAction({ id: view.id, requestId, mode }),
      (r) => {
        setRequestId(crypto.randomUUID());
        setChoice({ kind: "NONE" });
        setToast({ message: r.message, undo: true });
      },
    );
  }

  const clubLabel = view.clubOffer?.eligible ? view.clubOffer.label : null;
  const options = view.catalog.filter((o) => (picker === "PRODUCT" ? o.kind === "PRODUCT" : o.kind === "SERVICE"));
  const groups = [...new Set(options.map((o) => o.group))];

  return (
    <div className="space-y-6">
      <section aria-labelledby="feito" className="space-y-2">
        <SectionTitle id="feito">O que foi feito</SectionTitle>
        {view.items.length === 0 ? (
          <p className="border-y border-linha py-3 text-tinta-2">Nenhum item ainda. Adicione o serviço ou o produto.</p>
        ) : (
          <ul className="border-t border-linha">
            {view.items.map((item) => (
              <li key={item.id} className="flex min-h-14 items-center gap-3 border-b border-linha py-2">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">
                    {item.quantity > 1 && `${item.quantity}× `}
                    {item.name}
                  </p>
                  <p className="text-sm text-tinta-2">{item.group}</p>
                </div>
                <MoneyValue cents={item.unitPriceCents * item.quantity} className="font-semibold" />
                {open && (
                  <button
                    type="button"
                    aria-label={`Tirar ${item.name}`}
                    disabled={pending}
                    onClick={() => act(() => removeItemAction({ id: view.id, itemId: item.id }))}
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-tinta-2 hover:bg-linha disabled:opacity-50"
                  >
                    <X aria-hidden className="size-5" />
                  </button>
                )}
              </li>
            ))}
            {view.discountCents > 0 && (
              <li className="flex min-h-12 items-center justify-between gap-3 border-b border-linha py-2">
                <span className="text-tinta-2">Desconto (rateado nos itens)</span>
                <span className="font-semibold">
                  − <MoneyValue cents={view.discountCents} />
                </span>
              </li>
            )}
          </ul>
        )}

        {open && (
          <div className="grid grid-cols-3 gap-2 pt-1">
            {(
              [
                ["SERVICE", "+ Serviço"],
                ["PRODUCT", "+ Produto"],
                ["DISCOUNT", "Desconto"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-expanded={picker === key}
                disabled={pending}
                onClick={() => setPicker(picker === key ? null : key)}
                className={cn(pillClass("contorno", "min-h-12 w-full px-2"), picker === key && "border-tinta bg-linha")}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {open && (picker === "SERVICE" || picker === "PRODUCT") && (
          <div className="space-y-3 rounded-md border border-linha bg-cartao p-3">
            {options.length === 0 && <p className="text-tinta-2">Nada ativo no catálogo.</p>}
            {groups.map((group) => (
              <div key={group} className="space-y-1.5">
                <p className="text-sm font-semibold text-tinta-2">{group}</p>
                <ul className="grid grid-cols-2 gap-2">
                  {options
                    .filter((o) => o.group === group)
                    .map((o) => (
                      <li key={o.id}>
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => addItem(o)}
                          className="flex min-h-14 w-full flex-col items-start justify-center rounded-servico border border-campo bg-fundo px-3 py-2 text-left hover:bg-linha disabled:opacity-50"
                        >
                          <span className="leading-tight font-semibold">{o.name}</span>
                          <MoneyValue cents={o.priceCents} className="text-sm text-tinta-2" />
                        </button>
                      </li>
                    ))}
                </ul>
              </div>
            ))}
          </div>
        )}

        {open && picker === "DISCOUNT" && (
          <form
            className="space-y-2 rounded-md border border-linha bg-cartao p-3"
            onSubmit={(e) => {
              e.preventDefault();
              const cents = discount.trim() === "" ? 0 : parseBRLToCents(discount);
              if (cents === null || cents < 0) {
                setError("Digite o desconto em reais, ex.: 10,00.");
                return;
              }
              applyDiscount(cents);
            }}
          >
            <MoneyField label="Desconto em reais" hint={`Até ${formatBRL(view.itemsCents)}. Rateado nos itens.`} value={discount} onChange={(e) => setDiscount(e.target.value)} />
            <div className="grid grid-cols-2 gap-2">
              <button type="submit" disabled={pending} className={pillClass("primaria", "w-full")}>
                Aplicar
              </button>
              {view.discountCents > 0 && (
                <button type="button" disabled={pending} onClick={() => applyDiscount(0)} className={pillClass("contorno", "w-full")}>
                  Tirar desconto
                </button>
              )}
            </div>
          </form>
        )}
      </section>

      <section className="flex items-baseline justify-between gap-3 rounded-md border border-linha bg-cartao px-4 py-4">
        <span className="text-tinta-2">Total</span>
        <MoneyValue cents={view.totalCents} size="xl" className="text-[3rem] leading-none font-bold" />
      </section>

      {error && <Notice tone="erro">{error}</Notice>}

      {open ? (
        <>
          <PaymentPanel
            choice={choice}
            onChange={setChoice}
            totalCents={view.totalCents}
            clubOffer={view.clubOffer}
            installmentOptions={view.acceptsInstallments ? view.creditInstallments : []}
            disabled={pending}
          />
          <div className="space-y-1.5">
            <BigActionButton onClick={finalize} disabled={pending || !canFinalize}>
              {pending ? "Salvando…" : finalizeLabel(view.totalCents === 0 && choice.kind === "NONE" ? { kind: "NONE" } : choice, view.totalCents, clubLabel)}
            </BigActionButton>
            {view.items.length === 0 && <p className="text-center text-sm text-tinta-2">Adicione o que foi feito para finalizar.</p>}
            {view.bookingId && (view.bookingStatus === "SCHEDULED" || view.bookingStatus === "IN_PROGRESS") && (
              <button
                type="button"
                disabled={pending}
                onClick={() => act(() => noShowAction({ bookingId: view.bookingId! }), () => router.push(agendaHref))}
                className="block min-h-11 w-full text-center text-tinta-2 underline underline-offset-4"
              >
                Cliente não veio
              </button>
            )}
            {view.origin !== "CLIENT_APP" && (
              <button
                type="button"
                disabled={pending}
                onClick={() => (confirmDiscard ? act(() => discardAction({ id: view.id }), () => router.push(agendaHref)) : setConfirmDiscard(true))}
                className="block min-h-11 w-full text-center text-tinta-2 underline underline-offset-4"
              >
                {confirmDiscard ? "Toque de novo para descartar o encaixe" : "Descartar encaixe (lançado por engano)"}
              </button>
            )}
          </div>
        </>
      ) : (
        <ClosedSummary view={view} pending={pending} onUndo={() => act(() => undoFinalizeAction({ id: view.id }), (r) => setToast({ message: r.message, undo: false }))} back={back} />
      )}

      <Toast
        message={toast?.message ?? null}
        onClose={closeToast}
        undoing={pending}
        onUndo={
          toast?.undo && view.canUndo
            ? () => act(() => undoFinalizeAction({ id: view.id }), () => setToast({ message: "Finalização desfeita", undo: false }))
            : undefined
        }
      />
    </div>
  );
}

function ClosedSummary({ view, pending, onUndo, back }: { view: ComandaView; pending: boolean; onUndo: () => void; back: { href: string; label: string } }) {
  return (
    <section aria-labelledby="pagamento" className="space-y-3">
      <SectionTitle id="pagamento">Como pagou</SectionTitle>
      {view.club ? (
        <p className="flex items-center gap-2">
          <PaymentBadge method="CLUB" /> Assinante do clube: 1 corte do ciclo, R$ 0,00.
        </p>
      ) : view.payments.length === 0 ? (
        <p className="text-tinta-2">Sem pagamento (comanda de R$ 0,00).</p>
      ) : (
        <ul className="border-t border-linha">
          {view.payments.map((p, i) => (
            <li key={i} className="flex min-h-12 items-center justify-between gap-3 border-b border-linha py-2">
              <span className="flex items-center gap-2">
                <PaymentBadge method={p.method} />
                {p.installments > 1 && <span className="text-sm text-tinta-2">{p.installments}x</span>}
              </span>
              <span className="text-right">
                <MoneyValue cents={p.amountCents} className="font-semibold" />
                {p.feeCents > 0 && (
                  <span className="block text-sm text-tinta-2">
                    taxa <MoneyValue cents={p.feeCents} />
                  </span>
                )}
              </span>
            </li>
          ))}
          <li className="flex min-h-12 items-center justify-between gap-3 border-b border-linha py-2 font-semibold">
            <span>Líquido</span>
            <MoneyValue cents={view.netCents} />
          </li>
        </ul>
      )}
      {view.canUndo ? (
        <BigActionButton tone="contorno" disabled={pending} onClick={onUndo}>
          {pending ? "Desfazendo…" : "Desfazer finalização"}
        </BigActionButton>
      ) : (
        <p className="text-sm text-tinta-2">A finalização só pode ser desfeita no mesmo dia.</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Link href={back.href} className={pillClass("contorno", "w-full")}>
          {back.label === "Agenda" ? "Voltar à agenda" : `Voltar a ${back.label}`}
        </Link>
        <Link href={`/b/caixa?dia=${view.dayKey}`} className={pillClass("contorno", "w-full")}>
          Ver o caixa
        </Link>
      </div>
    </section>
  );
}
