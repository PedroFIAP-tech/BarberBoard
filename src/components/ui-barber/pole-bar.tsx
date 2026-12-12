// Barra do poste: quanto do dia entrou em cada forma de pagamento, como as listras do poste de
// barbeiro. Os números vêm de domain/pole.ts (poleSegments); aqui é só desenho.

import { PAYMENT_METHODS, type PaymentMethodValue } from "@/domain/payments";
import type { PoleSegment } from "@/domain/pole";
import { cn } from "@/lib/utils";
import { MoneyValue } from "./money-value";
import { PAYMENT_STYLE } from "./payment-style";

function describe(segments: PoleSegment[]): string {
  if (segments.length === 0) return "Nenhum valor recebido no dia";
  return `Formas de pagamento: ${segments.map((s) => `${PAYMENT_STYLE[s.method].label} ${s.percent}%`).join(", ")}`;
}

export function PoleBar({ segments, size = "full", className }: { segments: PoleSegment[]; size?: "full" | "mini"; className?: string }) {
  const mini = size === "mini";
  return (
    <div
      role="img"
      aria-label={describe(segments)}
      className={cn(
        "flex w-full overflow-hidden rounded-full border-espuma bg-linha",
        mini ? "h-3 gap-[2px] border-2" : "h-[30px] gap-[3px] border-[3px]",
        className,
      )}
    >
      {segments.map((s) => (
        <span
          key={s.method}
          className={cn("poste-listras poste-anima h-full first:rounded-l-full last:rounded-r-full", PAYMENT_STYLE[s.method].pole, mini ? "min-w-1.5" : "min-w-3")}
          style={{ flexGrow: s.fraction, flexBasis: 0 }}
        />
      ))}
    </div>
  );
}

/** Legenda em 2 colunas, sempre com as 4 formas (R$ 0,00 quando zerada). */
export function PoleLegend({ byPayment, segments }: { byPayment: { method: PaymentMethodValue; grossCents: number }[]; segments: PoleSegment[] }) {
  const percentOf = new Map(segments.map((s) => [s.method, s.percent]));
  const centsOf = new Map(byPayment.map((p) => [p.method, p.grossCents]));
  return (
    <ul className="grid grid-cols-2 gap-x-4 gap-y-2">
      {PAYMENT_METHODS.map((method) => (
        <li key={method} className="flex items-center gap-2 text-sm">
          <span aria-hidden className={cn("size-3 shrink-0 rounded-sm", PAYMENT_STYLE[method].swatch)} />
          <span className="min-w-0 flex-1">
            <span className="font-medium">{PAYMENT_STYLE[method].label}</span>
            {percentOf.has(method) && <span className="ml-1 text-navalha-texto">{percentOf.get(method)}%</span>}
          </span>
          <MoneyValue cents={centsOf.get(method) ?? 0} className="font-medium" />
        </li>
      ))}
    </ul>
  );
}
