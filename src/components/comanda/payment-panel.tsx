"use client";

// "Como pagou": as 4 formas (cores fixas, nome escrito), Clube quando o cliente é assinante, crédito
// parcelado quando a barbearia aceita e "Dividir" em 2 a 4 pagamentos com o que falta ao vivo.
// Só monta a escolha; quem confere de verdade é o servidor (domain settlePayments/clubCheckout).

import { X } from "lucide-react";
import { MAX_PAYMENTS, type PaymentInput } from "@/domain/comanda";
import { remainingCents, type ClubOffer } from "@/domain/comanda-flow";
import { PAYMENT_METHODS, type PaymentMethodValue } from "@/domain/payments";
import { MoneyField, fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PaymentButton } from "@/components/ui-barber/payment";
import { PAYMENT_STYLE } from "@/components/ui-barber/payment-style";
import { SectionTitle } from "@/components/ui-barber/screen-top";
import { formatCentsForInput, parseBRLToCents } from "@/lib/money";
import { cn } from "@/lib/utils";

export type SplitRow = { method: PaymentMethodValue; amount: string; installments: number };

export type PaymentChoice =
  | { kind: "NONE" }
  | { kind: "SINGLE"; method: PaymentMethodValue; installments: number }
  | { kind: "SPLIT"; rows: SplitRow[]; /** A última linha acompanha o que falta até ser editada. */ lastTouched: boolean }
  | { kind: "CLUB" };

const amountOf = (text: string) => {
  if (text.trim() === "") return null;
  const cents = parseBRLToCents(text);
  return cents !== null && cents >= 0 ? cents : null;
};

/** Pagamentos que a escolha representa (null = ainda incompleta). */
export function paymentsOf(choice: PaymentChoice, totalCents: number): PaymentInput[] | null {
  if (choice.kind === "SINGLE") return [{ method: choice.method, installments: choice.method === "CREDIT" ? choice.installments : 1, amountCents: totalCents }];
  if (choice.kind !== "SPLIT") return null;
  const rows = choice.rows.map((r) => ({ method: r.method, installments: r.method === "CREDIT" ? r.installments : 1, amountCents: amountOf(r.amount) }));
  if (rows.some((r) => r.amountCents === null || r.amountCents === 0)) return null;
  return rows as PaymentInput[];
}

/** Dividir: começa com a forma escolhida (ou Pix) e Dinheiro; a última linha completa o total. */
export function startSplit(choice: PaymentChoice, totalCents: number): PaymentChoice {
  const first: PaymentMethodValue = choice.kind === "SINGLE" ? choice.method : "PIX";
  const second: PaymentMethodValue = first === "CASH" ? "PIX" : "CASH";
  return {
    kind: "SPLIT",
    rows: [
      { method: first, amount: "", installments: 1 },
      { method: second, amount: formatCentsForInput(totalCents), installments: 1 },
    ],
    lastTouched: false,
  };
}

function withAutoLast(rows: SplitRow[], totalCents: number, lastTouched: boolean): SplitRow[] {
  if (lastTouched || rows.length < 2) return rows;
  const others = rows.slice(0, -1).map((r) => amountOf(r.amount));
  const rest = remainingCents(totalCents, others);
  const last = rows[rows.length - 1];
  return [...rows.slice(0, -1), { ...last, amount: rest > 0 ? formatCentsForInput(rest) : "" }];
}

function InstallmentsSelect({ value, options, onChange, id }: { value: number; options: number[]; onChange: (n: number) => void; id: string }) {
  return (
    <label htmlFor={id} className="block space-y-1">
      <span className="block text-sm text-tinta-2">Parcelas no crédito</span>
      <select id={id} value={value} onChange={(e) => onChange(Number(e.target.value))} className={fieldClass}>
        <option value={1}>À vista</option>
        {options.map((n) => (
          <option key={n} value={n}>
            {n}x
          </option>
        ))}
      </select>
    </label>
  );
}

export function PaymentPanel({
  choice,
  onChange,
  totalCents,
  clubOffer,
  installmentOptions,
  disabled,
}: {
  choice: PaymentChoice;
  onChange: (choice: PaymentChoice) => void;
  totalCents: number;
  clubOffer: ClubOffer | null;
  /** Parcelas do crédito aceitas (vazio = só à vista). */
  installmentOptions: number[];
  disabled: boolean;
}) {
  const free = totalCents === 0;
  const setRows = (rows: SplitRow[], lastTouched: boolean) => onChange({ kind: "SPLIT", rows: withAutoLast(rows, totalCents, lastTouched), lastTouched });

  return (
    <section aria-labelledby="como-pagou" className="space-y-3">
      <SectionTitle id="como-pagou">Como pagou</SectionTitle>

      {free && clubOffer?.eligible !== true && <p className="text-tinta-2">Comanda de R$ 0,00 (cortesia): finalize sem pagamento.</p>}

      {choice.kind !== "SPLIT" && !free && (
        <div className="grid grid-cols-2 gap-2">
          {PAYMENT_METHODS.map((method) => {
            const selected = choice.kind === "SINGLE" && choice.method === method;
            return (
              <PaymentButton
                key={method}
                method={method}
                variant="pill"
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => onChange({ kind: "SINGLE", method, installments: 1 })}
                className={cn("font-condensed text-[1.375rem] font-bold", selected && "ring-[3px] ring-tinta ring-offset-2 ring-offset-fundo")}
              />
            );
          })}
        </div>
      )}

      {clubOffer && choice.kind !== "SPLIT" && (
        <div className="space-y-1">
          <PaymentButton
            method="CLUB"
            variant="pill"
            aria-pressed={choice.kind === "CLUB"}
            disabled={disabled || !clubOffer.eligible}
            onClick={() => onChange({ kind: "CLUB" })}
            className={cn("w-full font-condensed text-[1.375rem] font-bold", choice.kind === "CLUB" && "ring-[3px] ring-tinta ring-offset-2 ring-offset-fundo")}
          >
            Clube (assinante){clubOffer.eligible && <span className="ml-2 font-sans text-base font-semibold">{clubOffer.label}</span>}
          </PaymentButton>
          {!clubOffer.eligible && <p className="text-sm text-tinta-2">Clube indisponível: {clubOffer.reason}.</p>}
        </div>
      )}

      {choice.kind === "SINGLE" && choice.method === "CREDIT" && installmentOptions.length > 0 && (
        <InstallmentsSelect id="parcelas" value={choice.installments} options={installmentOptions} onChange={(n) => onChange({ ...choice, installments: n })} />
      )}

      {choice.kind === "SPLIT" && (
        <SplitEditor
          rows={choice.rows}
          totalCents={totalCents}
          installmentOptions={installmentOptions}
          disabled={disabled}
          onRows={(rows, touchedLast) => setRows(rows, choice.lastTouched || touchedLast)}
        />
      )}

      {!free &&
        (choice.kind === "SPLIT" ? (
          <button type="button" disabled={disabled} onClick={() => onChange({ kind: "NONE" })} className="min-h-11 text-tinta underline underline-offset-4">
            Pagar numa forma só
          </button>
        ) : (
          <button type="button" disabled={disabled} onClick={() => onChange(startSplit(choice, totalCents))} className="min-h-11 text-tinta underline underline-offset-4">
            Dividir em duas formas ou mais
          </button>
        ))}
    </section>
  );
}

function SplitEditor({
  rows,
  totalCents,
  installmentOptions,
  disabled,
  onRows,
}: {
  rows: SplitRow[];
  totalCents: number;
  installmentOptions: number[];
  disabled: boolean;
  onRows: (rows: SplitRow[], touchedLast: boolean) => void;
}) {
  const rest = remainingCents(totalCents, rows.map((r) => amountOf(r.amount)));
  const update = (i: number, patch: Partial<SplitRow>) => onRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)), i === rows.length - 1 && patch.amount !== undefined);

  return (
    <div className="space-y-3">
      <ol className="space-y-3">
        {rows.map((row, i) => (
          <li key={i} className="space-y-2 rounded-md border border-linha bg-cartao p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Pagamento {i + 1}</span>
              {rows.length > 2 && (
                <button
                  type="button"
                  aria-label={`Tirar o pagamento ${i + 1}`}
                  disabled={disabled}
                  onClick={() => onRows(rows.filter((_, j) => j !== i), false)}
                  className="inline-flex size-11 items-center justify-center rounded-full text-tinta-2 hover:bg-linha"
                >
                  <X aria-hidden className="size-5" />
                </button>
              )}
            </div>
            <div role="group" aria-label={`Forma do pagamento ${i + 1}`} className="grid grid-cols-2 gap-1.5 min-[400px]:grid-cols-4">
              {PAYMENT_METHODS.map((method) => (
                <button
                  key={method}
                  type="button"
                  aria-pressed={row.method === method}
                  disabled={disabled}
                  onClick={() => update(i, { method, installments: 1 })}
                  className={cn(
                    "min-h-11 rounded-full px-2 text-base font-semibold",
                    row.method === method ? cn(PAYMENT_STYLE[method].solid, "ring-2 ring-tinta") : "border border-campo text-tinta-2 hover:bg-linha",
                  )}
                >
                  {PAYMENT_STYLE[method].label}
                </button>
              ))}
            </div>
            <MoneyField label={`Valor em ${PAYMENT_STYLE[row.method].label}`} value={row.amount} disabled={disabled} onChange={(e) => update(i, { amount: e.target.value })} />
            {row.method === "CREDIT" && installmentOptions.length > 0 && (
              <InstallmentsSelect id={`parcelas-${i}`} value={row.installments} options={installmentOptions} onChange={(n) => update(i, { installments: n })} />
            )}
          </li>
        ))}
      </ol>
      {rows.length < MAX_PAYMENTS && (
        <button
          type="button"
          disabled={disabled}
          onClick={() => onRows([...rows, { method: "DEBIT", amount: "", installments: 1 }], false)}
          className="min-h-11 font-semibold text-tinta underline underline-offset-4"
        >
          + Outra forma
        </button>
      )}
      <p aria-live="polite" className={cn("rounded-md px-3 py-2 font-semibold", rest === 0 ? "bg-cartao text-tinta" : "bg-linha text-tinta")}>
        {rest === 0 ? (
          "Os pagamentos fecham o total"
        ) : (
          <>
            {rest > 0 ? "Falta " : "Sobra "}
            <MoneyValue cents={Math.abs(rest)} size="md" />
          </>
        )}
      </p>
    </div>
  );
}
