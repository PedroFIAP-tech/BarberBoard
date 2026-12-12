// Peças visuais compartilhadas pelas telas (sem lógica de negócio), no visual "Balcão".

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Seção recolhível. Usa <details> nativo: funciona sem JavaScript e é leve no celular. */
export function Section({
  title,
  count,
  defaultOpen = false,
  tone = "default",
  action,
  children,
}: {
  title: string;
  count?: number;
  defaultOpen?: boolean;
  tone?: "default" | "warning" | "danger" | "muted";
  /** Link ou botão à direita do título, fora do <summary> (ex.: "Lançar visita neste dia"). */
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <details
      open={defaultOpen}
      className={cn(
        "group rounded-md border bg-toalha",
        tone === "warning" ? "border-latao" : tone === "danger" ? "border-couro" : "border-linha",
      )}
    >
      <summary
        className={cn(
          "flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-2 text-base font-semibold",
          "[&::-webkit-details-marker]:hidden",
          tone === "warning" && "bg-latao-claro text-latao-texto",
          tone === "danger" && "bg-couro-claro text-couro",
          tone === "muted" && "text-navalha-texto",
        )}
      >
        <span>
          {title}
          {count !== undefined && <span className="ml-1.5 font-normal">({count})</span>}
        </span>
        <span aria-hidden className="text-xl leading-none transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="border-t border-linha px-4 py-3">
        {action && <div className="mb-2">{action}</div>}
        {children}
      </div>
    </details>
  );
}

/** Número grande com legenda, para os totais da prévia. */
export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-md border border-linha bg-toalha p-3">
      <div className="text-sm text-navalha-texto">{label}</div>
      <div className="mt-0.5 font-condensed text-[28px] leading-8 font-semibold tabular-nums">{value}</div>
      {hint && <div className="mt-0.5 text-sm text-navalha-texto">{hint}</div>}
    </div>
  );
}

/** Linha de lista: título à esquerda, valor à direita, detalhe embaixo. */
export function Row({ title, value, detail }: { title: ReactNode; value?: ReactNode; detail?: ReactNode }) {
  return (
    <li className="py-2.5">
      <div className="flex items-baseline justify-between gap-3 text-base">
        <span className="min-w-0 truncate">{title}</span>
        {value !== undefined && <span className="shrink-0 font-semibold tabular-nums">{value}</span>}
      </div>
      {detail && <div className="mt-0.5 text-sm text-navalha-texto">{detail}</div>}
    </li>
  );
}

export function RowList({ children }: { children: ReactNode }) {
  return <ul className="divide-y divide-linha">{children}</ul>;
}
