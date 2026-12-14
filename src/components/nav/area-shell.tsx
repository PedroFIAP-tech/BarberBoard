// Moldura de cada área: coluna de conteúdo (até 672 px, centralizada; a Agenda, com data-largura="ampla",
// usa até 1152 px no desktop para a grade e a lateral) com espaço para a barra de
// baixo, que aparece em todas as telas e em todas as larguras.

import type { ReactNode } from "react";

export function AreaShell({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  return (
    <>
      <main className="mx-auto w-full max-w-2xl px-4 pb-[calc(var(--bottom-nav-h)+1.5rem)] sm:px-6 lg:has-[[data-largura=ampla]]:max-w-6xl">{children}</main>
      {nav}
    </>
  );
}
