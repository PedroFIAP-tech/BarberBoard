// Marca da barbearia: o monograma "PH" num círculo (até o arquivo do logo chegar em
// public/logo-ph.png) e o nome em Barlow Condensed.

import { cn } from "@/lib/utils";

export function BrandMark({ size = 76, className }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full border border-contorno bg-cartao font-condensed font-bold tracking-wide", className)}
    >
      PH
    </span>
  );
}
