// Campo de valor em reais: fundo cartão com borda campo, teclado numérico no celular.

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const fieldClass =
  "h-12 w-full rounded-md border border-campo bg-cartao px-3 text-base text-tinta tabular-nums placeholder:text-tinta-2 aria-invalid:border-alerta";

export function MoneyField({
  label,
  hint,
  size = "md",
  className,
  ...props
}: { label: string; hint?: string; size?: "md" | "lg" } & Omit<ComponentProps<"input">, "size">) {
  return (
    <label className={cn("block space-y-1", className)}>
      <span className={cn("block font-medium", size === "lg" ? "text-lg" : "text-sm text-tinta-2")}>{label}</span>
      <span className="relative block">
        <span aria-hidden className={cn("pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-tinta-2", size === "lg" && "text-lg")}>
          R$
        </span>
        <input
          inputMode="decimal"
          autoComplete="off"
          placeholder="0,00"
          className={cn(fieldClass, "pl-10", size === "lg" && "h-16 pl-12 font-condensed text-destaque font-semibold")}
          {...props}
        />
      </span>
      {hint && <span className="block text-sm text-tinta-2">{hint}</span>}
    </label>
  );
}
