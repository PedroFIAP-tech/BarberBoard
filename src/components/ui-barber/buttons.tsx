// Botões grandes: ação principal (BigActionButton) e serviço (ServiceButton). Sem regra de negócio.

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MoneyValue } from "./money-value";

export type BigActionTone = "couro" | "carvao" | "contorno";

const BIG_TONE: Record<BigActionTone, string> = {
  couro: "bg-couro text-toalha hover:bg-couro/90",
  carvao: "bg-carvao text-espuma hover:bg-carvao/90",
  contorno: "border-2 border-navalha bg-toalha text-carvao hover:bg-espuma",
};

export const bigActionClass = (tone: BigActionTone = "couro", className?: string) =>
  cn(
    "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full px-6 text-lg font-semibold transition-colors active:translate-y-px disabled:opacity-50",
    BIG_TONE[tone],
    className,
  );

export function BigActionButton({ tone = "couro", className, ...props }: { tone?: BigActionTone } & ComponentProps<"button">) {
  return <button type="button" className={bigActionClass(tone, className)} {...props} />;
}

export function BigActionLink({ tone = "couro", className, ...props }: { tone?: BigActionTone } & ComponentProps<typeof Link>) {
  return <Link className={bigActionClass(tone, className)} {...props} />;
}

const serviceBase =
  "flex min-h-16 w-full flex-col items-start justify-center gap-0.5 rounded-servico px-4 py-2 text-left transition-colors active:translate-y-px disabled:opacity-50";

/** Serviço com nome e preço; selecionado = borda couro de 3 px e fundo couro-claro. */
export function ServiceButton({
  name,
  priceCents,
  selected = false,
  className,
  ...props
}: { name: ReactNode; priceCents: number; selected?: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={cn(
        serviceBase,
        selected ? "border-[3px] border-couro bg-couro-claro" : "border border-navalha bg-toalha hover:bg-espuma",
        className,
      )}
      {...props}
    >
      <span className="text-base leading-tight font-semibold">{name}</span>
      <MoneyValue cents={priceCents} className="text-navalha-texto" />
    </button>
  );
}

/** Variante tracejada ("Outro valor ou mais itens"), como link. */
export function ServiceLink({ className, children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link className={cn(serviceBase, "border-2 border-dashed border-navalha bg-transparent font-semibold hover:bg-toalha", className)} {...props}>
      {children}
    </Link>
  );
}
