// Seções de uma tela em colunas no desktop do barbeiro (>= 1024 px): 2 colunas, 3 nas telas largas
// (>= 1280 px), em mosaico (cada seção inteira numa coluna, na ordem de leitura). No celular continua
// uma coluna só, com o mesmo espaço entre as seções. Sem regra de negócio.

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function SectionColumns({ children, max = 3, className }: { children: ReactNode; max?: 2 | 3; className?: string }) {
  return (
    <div className={cn("space-y-7 lg:columns-2 lg:gap-8 lg:space-y-0 lg:*:mb-8 *:break-inside-avoid", max === 3 && "xl:columns-3", className)}>
      {children}
    </div>
  );
}

// Formulário e detalhe nunca esticam no desktop: no contêiner da tela, cada filho (menos o topo preto,
// que ocupa a largura toda) fica até 48rem. No celular não muda nada.
export const FORM_COLUMN = "lg:*:not-data-[surface=topo]:max-w-3xl";
