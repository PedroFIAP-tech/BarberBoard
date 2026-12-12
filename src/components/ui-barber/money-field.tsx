// Campo de valor em reais: sempre branco com borda navalha, teclado numérico no celular.

import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const fieldClass =
  "h-12 w-full rounded-md border border-navalha bg-toalha px-3 text-base text-carvao tabular-nums placeholder:text-navalha-texto aria-invalid:border-couro";

export function MoneyField({
  label,
  hint,
  size = "md",
  className,
  ...props
}: { label: string; hint?: string; size?: "md" | "lg" } & Omit<ComponentProps<"input">, "size">) {
  return (
    <label className={cn("block space-y-1", className)}>
      <span className={cn("block font-medium", size === "lg" ? "text-lg" : "text-sm text-navalha-texto")}>{label}</span>
      <span className="relative block">
        <span aria-hidden className={cn("pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-navalha-texto", size === "lg" && "text-lg")}>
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
      {hint && <span className="block text-sm text-navalha-texto">{hint}</span>}
    </label>
  );
}
