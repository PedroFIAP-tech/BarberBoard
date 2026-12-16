// Topo preto de cada tela (título em Barlow Condensed, caixa alta) e peças comuns de página.

import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function ScreenTop({
  title,
  eyebrow,
  back,
  compact = false,
  stripe = false,
  aside,
  children,
  className,
}: {
  title: ReactNode;
  /** Linha pequena acima do título (ex.: "Barbearia PH"). */
  eyebrow?: ReactNode;
  /** Link de volta (ex.: { href: "/b/mais", label: "Mais" }). */
  back?: { href: string; label: string };
  compact?: boolean;
  /** Listra do poste embaixo do topo. */
  stripe?: boolean;
  /** Algo à direita do título (ex.: seletor de dia). */
  aside?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header
      data-surface="topo"
      className={cn(
        "-mx-[var(--gutter)] bg-topo px-[var(--gutter)] pt-[calc(env(safe-area-inset-top)+0.75rem)] text-tinta",
        compact ? "pb-4" : "pb-5",
        className,
      )}
    >
      {back && (
        <Link href={back.href} className="-ml-1 inline-flex min-h-11 items-center gap-1 px-1 text-sm text-tinta-topo hover:text-tinta">
          <span aria-hidden>‹</span> {back.label}
        </Link>
      )}
      {eyebrow && <p className="text-sm font-medium tracking-wide text-tinta-topo">{eyebrow}</p>}
      {/* Na primeira linha, o lugar do sininho do barbeiro no celular (--bell-w; 0 nas outras telas). */}
      <div className={cn("flex flex-wrap items-center justify-between gap-x-3 gap-y-1", !back && "pr-[var(--bell-w)]")}>
        <h1 className={cn("leading-tight font-bold", compact ? "text-titulo" : "text-[1.875rem]")}>{title}</h1>
        {aside}
      </div>
      {children && <div className="mt-3 space-y-3">{children}</div>}
      {stripe && <PoleStripe className="mt-4" />}
    </header>
  );
}

/** Listra do poste de barbeiro (decorativa). */
export function PoleStripe({ className }: { className?: string }) {
  return <div aria-hidden className={cn("listra-poste h-2.5 rounded-full", className)} />;
}

/** Título de seção (Barlow Condensed, caixa alta pelo globals.css). */
export function SectionTitle({ children, action, id }: { children: ReactNode; action?: ReactNode; id?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <h2 id={id} className="text-[1.625rem] leading-8 font-bold">
        {children}
      </h2>
      {action}
    </div>
  );
}

/** Cartão escuro de 6 px com borda linha. */
export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cn("rounded-md border border-linha bg-cartao p-4", className)}>{children}</div>;
}

/** Número grande com legenda (ex.: "11" / "clientes"). */
export function BigStat({ value, label, className }: { value: ReactNode; label: ReactNode; className?: string }) {
  return (
    <div className={className}>
      <div className="font-condensed text-[1.75rem] leading-none font-bold">{value}</div>
      <div className="text-sm text-tinta-2">{label}</div>
    </div>
  );
}

/** Linha "rótulo ... valor" com divisória (listas de totais). */
export function TotalRow({ label, value, strong = false, className }: { label: ReactNode; value: ReactNode; strong?: boolean; className?: string }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 border-b border-linha py-3", strong && "font-semibold", className)}>
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 font-semibold">{value}</span>
    </div>
  );
}
