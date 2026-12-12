// Moldura de cada área: coluna de conteúdo (até 672 px, centralizada) com espaço para a barra de
// baixo, que aparece em todas as telas e em todas as larguras.

import type { ReactNode } from "react";

export function AreaShell({ nav, children }: { nav: ReactNode; children: ReactNode }) {
  return (
    <>
      <main className="mx-auto w-full max-w-2xl px-4 pb-[calc(var(--bottom-nav-h)+1.5rem)] sm:px-6">{children}</main>
      {nav}
    </>
  );
}
