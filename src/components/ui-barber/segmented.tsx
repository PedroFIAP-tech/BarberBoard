// Controle segmentado por link (ex.: Paulo / Luiz) e abas sublinhadas (ex.: Serviços / Detalhes).
// Funcionam sem JavaScript.

import Link from "next/link";
import { cn } from "@/lib/utils";

export type SegmentOption = { href: string; label: string; active: boolean };

export function Segmented({ label, options, surface = "topo" }: { label: string; options: SegmentOption[]; surface?: "topo" | "fundo" }) {
  return (
    <nav aria-label={label}>
      <ul className={cn("grid auto-cols-fr grid-flow-col gap-1 rounded-full p-1", surface === "topo" ? "bg-tinta/10" : "border border-campo bg-cartao")}>
        {options.map((o) => (
          <li key={o.href}>
            <Link
              href={o.href}
              aria-current={o.active ? "page" : undefined}
              className="flex min-h-11 items-center justify-center rounded-full px-3 text-base font-semibold text-tinta-2 transition-colors hover:text-tinta aria-[current=page]:bg-acao aria-[current=page]:text-acao-tinta"
            >
              {o.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Abas com sublinhado de 3 px (faixa cartão embaixo do topo). */
export function TabsNav({ label, options, className }: { label: string; options: SegmentOption[]; className?: string }) {
  return (
    <nav aria-label={label} className={cn("-mx-[var(--gutter)] border-b border-linha bg-cartao px-3", className)}>
      <ul className="flex overflow-x-auto">
        {options.map((o) => (
          <li key={o.href} className="flex-1">
            <Link
              href={o.href}
              aria-current={o.active ? "page" : undefined}
              className="flex min-h-[52px] items-center justify-center border-b-[3px] border-transparent px-2 whitespace-nowrap text-tinta-2 aria-[current=page]:border-tinta aria-[current=page]:font-semibold aria-[current=page]:text-tinta"
            >
              {o.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
