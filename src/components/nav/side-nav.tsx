"use client";

// Menu lateral do barbeiro no desktop (>= 1024 px): fixo à esquerda, com a logo PH em cima, o sininho, os mesmos
// destinos da barra de baixo (ícone + nome, contador, item ativo com fundo e filete claro à esquerda) e,
// embaixo, quem está logado e o Sair. No celular quem aparece é a barra de baixo (bottom-nav.tsx).
//
// Como a barra de baixo, usePathname() suspende em rota com parâmetro dinâmico: o layout usa
// <SideNavView pathname={null}> de fallback.

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { SideBell } from "@/components/notifications/notification-center";
import { Avatar } from "@/components/ui-barber/avatar";
import { BrandMark } from "@/components/ui-barber/brand";
import { cn } from "@/lib/utils";
import type { NavBadges } from "./bottom-nav";
import { BARBER_NAV, isActive, visibleNav } from "./nav-items";

export type NavUser = { name: string; role: string };

/** Contador à direita do nome (no menu lateral há espaço; na barra de baixo ele fica sobre o ícone). */
function SideCounter({ count }: { count?: number }) {
  if (!count) return null;
  return (
    <span className="inline-flex min-w-6 items-center justify-center rounded-full bg-acao px-2 text-sm leading-6 font-semibold text-acao-tinta tabular-nums">
      <span className="sr-only">, </span>
      {count > 99 ? "99+" : count}
      <span className="sr-only"> pendentes</span>
    </span>
  );
}

export function SideNav({ badges, user }: { badges?: NavBadges; user?: NavUser | null }) {
  return <SideNavView pathname={usePathname()} badges={badges} user={user} />;
}

export function SideNavView({ pathname, badges, user }: { pathname: string | null; badges?: NavBadges; user?: NavUser | null }) {
  return (
    <nav aria-label="Principal" className="fixed inset-y-0 left-0 z-20 hidden w-[var(--side-nav-w)] flex-col border-r border-linha bg-cartao lg:flex">
      <Link href="/b/agenda" className="flex min-h-20 items-center gap-3 px-5 pt-[env(safe-area-inset-top)] hover:bg-linha/50">
        <BrandMark size={44} />
        <span className="font-condensed text-xl leading-tight font-bold">Barbearia PH</span>
      </Link>

      <div className="px-3 pt-3">
        <SideBell />
      </div>
      <ul className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
        {visibleNav(BARBER_NAV).map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={isActive(pathname, item) ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center gap-3 rounded-md border-l-[3px] border-transparent px-3 text-tinta-2 transition-colors hover:bg-linha/60 hover:text-tinta",
                  "aria-[current=page]:border-tinta aria-[current=page]:bg-linha aria-[current=page]:font-semibold aria-[current=page]:text-tinta",
                )}
              >
                <Icon aria-hidden strokeWidth={2} className="size-6 shrink-0" />
                <span className="flex-1">{item.label}</span>
                <SideCounter count={badges?.[item.href]} />
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="space-y-1 border-t border-linha px-3 py-3">
        {user && (
          <div className="flex items-center gap-3 px-3 py-2">
            <Avatar raised size="sm" name={user.name} />
            <div className="min-w-0">
              <p className="truncate font-semibold">{user.name}</p>
              <p className="text-sm text-tinta-2 first-letter:uppercase">{user.role}</p>
            </div>
          </div>
        )}
        <form action="/sair" method="post">
          <button type="submit" className="flex min-h-12 w-full items-center gap-3 rounded-md px-3 text-left text-tinta-2 hover:bg-linha/60 hover:text-tinta">
            <LogOut aria-hidden strokeWidth={2} className="size-6" />
            Sair
          </button>
        </form>
      </div>
    </nav>
  );
}
