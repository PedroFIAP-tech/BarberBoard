// Controle segmentado por link (ex.: Paulo / Luiz no topo do Lançar). Funciona sem JavaScript.

import Link from "next/link";
import { cn } from "@/lib/utils";

export function Segmented({
  label,
  options,
  surface = "carvao",
}: {
  label: string;
  options: { href: string; label: string; active: boolean }[];
  surface?: "carvao" | "clara";
}) {
  return (
    <nav aria-label={label}>
      <ul className={cn("grid auto-cols-fr grid-flow-col gap-1 rounded-full p-1", surface === "carvao" ? "bg-espuma/10" : "border border-navalha bg-toalha")}>
        {options.map((o) => (
          <li key={o.href}>
            <Link
              href={o.href}
              aria-current={o.active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center justify-center rounded-full px-3 text-base font-semibold transition-colors",
                surface === "carvao"
                  ? "text-talco hover:text-espuma aria-[current=page]:bg-espuma aria-[current=page]:text-carvao"
                  : "text-navalha-texto aria-[current=page]:bg-couro aria-[current=page]:text-toalha",
              )}
            >
              {o.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
