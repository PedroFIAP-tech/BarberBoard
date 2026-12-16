// Moldura de cada área.
// - Cliente (e o barbeiro no celular): coluna de até 672 px, centralizada, com espaço para a barra de
//   baixo, que aparece em todas as telas.
// - Barbeiro no desktop (>= 1024 px): menu lateral fixo à esquerda e o conteúdo ocupando a tela (até
//   1440 px, margens proporcionais). As medidas vêm das variáveis do globals.css (--side-nav-w,
//   --gutter, --bottom-nav-h), ligadas por data-area="barbeiro".

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function AreaShell({ nav, children, area = "cliente" }: { nav: ReactNode; children: ReactNode; area?: "cliente" | "barbeiro" }) {
  return (
    <div data-area={area} className={cn("relative", area === "barbeiro" && "lg:pl-[var(--side-nav-w)]")}>
      <main className={cn("mx-auto w-full max-w-2xl px-[var(--gutter)] pb-[calc(var(--bottom-nav-h)+1.5rem)]", area === "barbeiro" && "lg:max-w-[1440px]")}>{children}</main>
      {nav}
    </div>
  );
}
