// Selo e botões das formas de pagamento (Pix, Dinheiro, Débito, Crédito e Clube).

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { PAYMENT_STYLE, type PaymentKey } from "./payment-style";

export function PaymentBadge({ method, className }: { method: PaymentKey; className?: string }) {
  return (
    <span className={cn("inline-flex h-6 items-center rounded-full px-2.5 text-sm font-medium", PAYMENT_STYLE[method].solid, className)}>
      {PAYMENT_STYLE[method].label}
    </span>
  );
}

/**
 * Botão de forma de pagamento. "card" = 48 px (dentro do cartão do agendamento);
 * "pill" = 64 px (lançamento sem agendamento). `suggested` = borda couro de 3 px.
 */
export function PaymentButton({
  method,
  variant = "card",
  suggested = false,
  className,
  children,
  ...props
}: { method: PaymentKey; variant?: "card" | "pill"; suggested?: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center justify-center gap-1 font-semibold transition-[filter,transform] active:translate-y-px disabled:opacity-50",
        "hover:brightness-110",
        PAYMENT_STYLE[method].solid,
        variant === "card" ? "min-h-12 rounded-lg px-2 text-base" : "min-h-16 rounded-full px-4 text-lg",
        suggested && "ring-[3px] ring-couro ring-offset-2 ring-offset-toalha",
        className,
      )}
      {...props}
    >
      {children ?? PAYMENT_STYLE[method].label}
      {suggested && <span className="sr-only"> (sugestão)</span>}
    </button>
  );
}
