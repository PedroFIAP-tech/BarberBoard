// Botões: ação principal em pílula clara (BigActionButton), pílula pequena de 44 px (pillClass) e
// serviço (ServiceButton). Sem regra de negócio.

import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import { MoneyValue } from "./money-value";

/** primaria = pílula clara; escura = cartão com borda; contorno = só a borda do campo. */
export type BigActionTone = "primaria" | "escura" | "contorno";

const BIG_TONE: Record<BigActionTone, string> = {
  primaria: "bg-acao text-acao-tinta hover:bg-branco",
  escura: "border border-contorno bg-cartao text-tinta hover:bg-linha",
  contorno: "border-2 border-campo bg-transparent text-tinta hover:bg-cartao",
};

export const bigActionClass = (tone: BigActionTone = "primaria", className?: string) =>
  cn(
    "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full px-6 text-lg font-semibold transition-colors active:translate-y-px disabled:opacity-50",
    BIG_TONE[tone],
    className,
  );

export function BigActionButton({ tone = "primaria", className, ...props }: { tone?: BigActionTone } & ComponentProps<"button">) {
  return <button type="button" className={bigActionClass(tone, className)} {...props} />;
}

export function BigActionLink({ tone = "primaria", className, ...props }: { tone?: BigActionTone } & ComponentProps<typeof Link>) {
  return <Link className={bigActionClass(tone, className)} {...props} />;
}

/** Pílula de 44 px (ex.: "Agendar" na lista de serviços). */
export const pillClass = (tone: "primaria" | "contorno" = "primaria", className?: string) =>
  cn(
    "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 font-semibold transition-colors active:translate-y-px disabled:opacity-50",
    tone === "primaria" ? "bg-acao text-acao-tinta hover:bg-branco" : "border border-campo text-tinta hover:bg-cartao",
    className,
  );

export function PillLink({ tone = "primaria", className, ...props }: { tone?: "primaria" | "contorno" } & ComponentProps<typeof Link>) {
  return <Link className={pillClass(tone, className)} {...props} />;
}

const serviceBase =
  "flex min-h-16 w-full flex-col items-start justify-center gap-0.5 rounded-servico px-4 py-2 text-left transition-colors active:translate-y-px disabled:opacity-50";

/** Serviço com nome e preço; selecionado = borda clara de 3 px e fundo linha. */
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
        selected ? "border-[3px] border-tinta bg-linha" : "border border-campo bg-cartao hover:bg-linha",
        className,
      )}
      {...props}
    >
      <span className="text-base leading-tight font-semibold">{name}</span>
      <MoneyValue cents={priceCents} className="text-tinta-2" />
    </button>
  );
}

/** Variante tracejada ("Outro valor ou mais itens"), como link. */
export function ServiceLink({ className, children, ...props }: ComponentProps<typeof Link>) {
  return (
    <Link className={cn(serviceBase, "border-2 border-dashed border-campo bg-transparent font-semibold hover:bg-cartao", className)} {...props}>
      {children}
    </Link>
  );
}
