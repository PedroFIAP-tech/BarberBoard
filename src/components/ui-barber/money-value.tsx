// Valor em reais com "R$" e centavos menores. O leitor de tela lê o valor inteiro ("R$ 1.234,50").

import { formatBRL } from "@/lib/money";
import { cn } from "@/lib/utils";

export type MoneySize = "sm" | "md" | "lg" | "xl" | "total";

const SIZE: Record<Exclude<MoneySize, "total">, string> = {
  sm: "text-base",
  md: "text-[1.375rem] leading-7",
  lg: "text-[1.75rem] leading-8",
  xl: "text-[2.125rem] leading-9",
};

/** O total de 104 px encolhe a partir de R$ 1.000 para caber em 360 px. */
function totalSize(cents: number): string {
  const reais = Math.abs(cents) / 100;
  if (reais < 1000) return "text-total";
  if (reais < 10_000) return "text-[5.25rem] leading-none";
  return "text-[4rem] leading-none";
}

export function MoneyValue({
  cents,
  size = "sm",
  condensed = size !== "sm",
  className,
}: {
  cents: number;
  size?: MoneySize;
  condensed?: boolean;
  className?: string;
}) {
  const text = formatBRL(cents); // "R$ 1.234,50" (com espaço não separável)
  const m = /^(-?)R\$\s?(.*),(\d{2})$/.exec(text);
  const sizeClass = size === "total" ? totalSize(cents) : SIZE[size];
  if (!m) return <span className={cn("tabular-nums", sizeClass, className)}>{text}</span>;
  const [, sign, whole, decimals] = m;
  // Proporção do "R$" e dos centavos: no corpo (16 px) só um pouco menores, para continuarem legíveis.
  const small = size === "sm" ? { cur: "text-[0.75em]", dec: "text-[0.8em]" } : size === "total" ? { cur: "text-[0.32em]", dec: "text-[0.5em]" } : { cur: "text-[0.5em]", dec: "text-[0.62em]" };
  return (
    <span className={cn("whitespace-nowrap tabular-nums", condensed && "font-condensed font-semibold", sizeClass, className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden>
        <span className={cn("mr-[0.15em]", small.cur)}>{sign}R$</span>
        {whole}
        <span className={small.dec}>,{decimals}</span>
      </span>
    </span>
  );
}
