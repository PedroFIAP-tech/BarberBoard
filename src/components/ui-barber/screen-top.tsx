// Topo carvão de cada tela. Dentro dele o foco é espuma (data-surface="carvao", ver globals.css).

import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function ScreenTop({
  title,
  eyebrow,
  back,
  compact = false,
  children,
  className,
}: {
  title: ReactNode;
  /** Linha pequena acima do título (ex.: "Barbearia PH"). */
  eyebrow?: ReactNode;
  /** Link de volta (ex.: { href: "/regras", label: "Regras" }). */
  back?: { href: string; label: string };
  compact?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header
      data-surface="carvao"
      className={cn(
        "-mx-4 bg-carvao px-4 pt-[calc(env(safe-area-inset-top)+0.75rem)] text-espuma lg:mx-0 lg:mt-6 lg:rounded-md lg:pt-4",
        compact ? "pb-4" : "pb-5",
        className,
      )}
    >
      {back && (
        <Link href={back.href} className="-ml-1 inline-flex min-h-11 items-center gap-1 px-1 text-sm text-talco hover:text-espuma">
          <span aria-hidden>‹</span> {back.label}
        </Link>
      )}
      {eyebrow && <p className="text-sm font-medium tracking-wide text-talco">{eyebrow}</p>}
      <h1 className={cn("font-condensed leading-tight font-bold", compact ? "text-titulo" : "text-[26px]")}>{title}</h1>
      {children && <div className="mt-3 space-y-3">{children}</div>}
    </header>
  );
}

/** Título de seção (Barlow Condensed, primeira letra maiúscula). */
export function SectionTitle({ children, action, id }: { children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 id={id} className="font-condensed text-[22px] leading-7 font-bold">
        {children}
      </h2>
      {action}
    </div>
  );
}

/** Cartão branco de 6 px, praticamente sem sombra. */
export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-md border border-linha bg-toalha p-4", className)}>{children}</div>;
}
