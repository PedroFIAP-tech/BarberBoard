"use client";

// Navegação do app: barra fixa embaixo abaixo de 1024 px e barra lateral branca de 240 px a partir
// de 1024 px. Item ativo em couro (filete em cima na barra inferior) com aria-current="page".
//
// Com cacheComponents, usePathname() suspende em rotas com parâmetro dinâmico (ex.: /importar/[id]).
// Por isso o layout envolve BottomNav/SideNav em <Suspense> usando BottomNavView/SideNavView com
// pathname={null} como fallback: os mesmos links, só sem o destaque da tela atual.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Ellipsis } from "lucide-react";
import { cn } from "@/lib/utils";
import { isActive, visibleNav, type NavItem } from "./nav-items";

/** Contadores por destino (ex.: { "/classificar": 12 }). */
export type NavBadges = Record<string, number>;

export function BottomNav({ badges }: { badges?: NavBadges }) {
  return <BottomNavView pathname={usePathname()} badges={badges} />;
}

export function SideNav({ badges }: { badges?: NavBadges }) {
  return <SideNavView pathname={usePathname()} badges={badges} />;
}

function Counter({ count, className }: { count?: number; className?: string }) {
  if (!count) return null;
  return (
    <span
      className={cn(
        "inline-flex min-w-5 items-center justify-center rounded-full bg-couro px-1.5 text-nav leading-5 font-semibold text-toalha tabular-nums",
        className,
      )}
    >
      <span className="sr-only">, </span>
      {count > 99 ? "99+" : count}
      <span className="sr-only"> pendentes</span>
    </span>
  );
}

const tabClass =
  "relative flex min-h-16 w-full flex-col items-center justify-center gap-1 px-1 text-nav font-medium text-navalha-texto transition-colors " +
  "before:absolute before:inset-x-3 before:top-0 before:h-[3px] before:rounded-b-full before:bg-transparent " +
  "aria-[current=page]:text-couro aria-[current=page]:before:bg-couro";

function Tab({ item, pathname, badge, onNavigate }: { item: NavItem; pathname: string | null; badge?: number; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <Link href={item.href} onClick={onNavigate} aria-current={isActive(pathname, item.href) ? "page" : undefined} className={tabClass}>
      <span className="relative">
        <Icon aria-hidden strokeWidth={1.75} className="size-6" />
        <Counter count={badge} className="absolute -top-1.5 left-4" />
      </span>
      {item.label}
    </Link>
  );
}

export function BottomNavView({ pathname, badges }: { pathname: string | null; badges?: NavBadges }) {
  const { primary, more, showMore } = visibleNav();
  const [moreOpen, setMoreOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const moreActive = more.some((item) => isActive(pathname, item.href));

  // "Mais": Esc ou toque fora fecha.
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMoreOpen(false);
    const onPointer = (e: PointerEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) setMoreOpen(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [moreOpen]);

  return (
    <nav aria-label="Navegação principal" className="fixed inset-x-0 bottom-0 z-20 border-t border-linha bg-toalha pb-[env(safe-area-inset-bottom)] lg:hidden">
      <div ref={panelRef}>
        {showMore && moreOpen && (
          <ul id="nav-mais" className="absolute inset-x-0 bottom-full border-t border-linha bg-toalha py-1">
            {more.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setMoreOpen(false)}
                    aria-current={isActive(pathname, item.href) ? "page" : undefined}
                    className="flex min-h-12 items-center gap-3 px-5 text-base text-carvao aria-[current=page]:font-semibold aria-[current=page]:text-couro"
                  >
                    <Icon aria-hidden strokeWidth={1.75} className="size-5" />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
        <ul className="mx-auto grid max-w-2xl auto-cols-fr grid-flow-col">
          {primary.map((item) => (
            <li key={item.href}>
              <Tab item={item} pathname={pathname} badge={badges?.[item.href]} onNavigate={() => setMoreOpen(false)} />
            </li>
          ))}
          {showMore && (
            <li>
              <button
                type="button"
                onClick={() => setMoreOpen((open) => !open)}
                aria-expanded={moreOpen}
                aria-controls="nav-mais"
                aria-current={moreActive ? "page" : undefined}
                className={tabClass}
              >
                <Ellipsis aria-hidden strokeWidth={1.75} className="size-6" />
                Mais
              </button>
            </li>
          )}
        </ul>
      </div>
    </nav>
  );
}

export function SideNavView({ pathname, badges }: { pathname: string | null; badges?: NavBadges }) {
  const { primary, more } = visibleNav();
  return (
    <nav aria-label="Navegação" className="fixed inset-y-0 left-0 z-20 hidden w-60 flex-col border-r border-linha bg-toalha lg:flex">
      <Link href="/fechamento" className="flex min-h-16 items-center px-5 font-condensed text-titulo font-bold text-carvao">
        Barbearia PH
      </Link>
      <ul className="space-y-0.5 px-2">
        {[...primary, ...more].map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isActive(pathname, item.href) ? "page" : undefined}
                className={cn(
                  "flex min-h-11 items-center gap-3 rounded-md border-l-[3px] border-transparent px-3 text-base text-carvao transition-colors hover:bg-espuma",
                  "aria-[current=page]:border-couro aria-[current=page]:bg-couro-claro aria-[current=page]:font-semibold aria-[current=page]:text-couro",
                )}
              >
                <Icon aria-hidden strokeWidth={1.75} className="size-5" />
                <span className="flex-1">{item.label}</span>
                <Counter count={badges?.[item.href]} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
