"use client";

// Barra de navegação fixa embaixo, em todas as telas (inclusive nos fluxos de agendar e de comanda).
// Cliente: em todas as larguras. Barbeiro: só abaixo de 1024 px; no desktop vira o menu lateral
// (side-nav.tsx). Item ativo em tinta clara, com filete de 3 px em cima e
// aria-current="page".
//
// Com cacheComponents, usePathname() suspende em rotas com parâmetro dinâmico. Por isso o layout
// envolve <BottomNav> em <Suspense> com <BottomNavView pathname={null}> de fallback: os mesmos
// links, só sem o destaque da tela atual.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { BARBER_NAV, CLIENT_NAV, isActive, visibleNav } from "./nav-items";

export type NavArea = "cliente" | "barbeiro";
/** Contadores por destino (ex.: { "/b/mais": 12 }). */
export type NavBadges = Record<string, number>;

function Counter({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <span className="absolute -top-1.5 left-4 inline-flex min-w-5 items-center justify-center rounded-full bg-acao px-1.5 text-nav leading-5 font-semibold text-acao-tinta tabular-nums">
      <span className="sr-only">, </span>
      {count > 99 ? "99+" : count}
      <span className="sr-only"> pendentes</span>
    </span>
  );
}

export function BottomNav({ area, badges }: { area: NavArea; badges?: NavBadges }) {
  return <BottomNavView area={area} pathname={usePathname()} badges={badges} />;
}

export function BottomNavView({ area, pathname, badges }: { area: NavArea; pathname: string | null; badges?: NavBadges }) {
  const items = visibleNav(area === "cliente" ? CLIENT_NAV : BARBER_NAV);
  return (
    <nav
      aria-label="Principal"
      className={cn("fixed inset-x-0 bottom-0 z-20 border-t border-linha bg-cartao pb-[env(safe-area-inset-bottom)]", area === "barbeiro" && "lg:hidden")}
    >
      {/* Barbeiro (6 itens): cada item com a largura do rótulo mais uma parte igual da sobra, para
          "Comandas" e "Números" caberem em 360 px sem encostar; cliente (4 itens): colunas iguais. */}
      <ul className={cn("mx-auto max-w-2xl px-1", items.length > 4 ? "flex" : "grid auto-cols-fr grid-flow-col")}>
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.href} className={cn(items.length > 4 && "min-w-14 flex-auto")}>
              <Link
                href={item.href}
                aria-current={isActive(pathname, item) ? "page" : undefined}
                className={cn(
                  "relative flex min-h-16 w-full flex-col items-center justify-center gap-0.5 border-t-[3px] border-transparent px-1 text-nav text-tinta-2 transition-colors hover:text-tinta",
                  "aria-[current=page]:border-tinta aria-[current=page]:font-semibold aria-[current=page]:text-tinta",
                )}
              >
                <span className="relative">
                  <Icon aria-hidden strokeWidth={2} className="size-6" />
                  <Counter count={badges?.[item.href]} />
                </span>
                {/* text-nav (12 px) fica aqui, e não no cn() acima: o cn o confunde com uma cor e o descarta.
                    Vale nas duas barras: no cliente, "Meus horários" só cabe em 360 px com ele. */}
                <span className="text-nav whitespace-nowrap">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
