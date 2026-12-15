// Lista de atalhos (tela Mais): ícone, título, linha de apoio e a seta. Toque de 56 px.

import Link from "next/link";
import { ChevronRight, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export type MenuEntry = { href: string; title: string; hint?: string; icon: LucideIcon; badge?: ReactNode };

export function MenuSection({ title, entries }: { title: string; entries: MenuEntry[] }) {
  if (entries.length === 0) return null;
  return (
    <section aria-labelledby={`menu-${title}`} className="space-y-1.5">
      <h2 id={`menu-${title}`} className="text-[1.375rem] leading-7 font-bold text-tinta-2">
        {title}
      </h2>
      <ul className="border-t border-linha">
        {entries.map(({ href, title: label, hint, icon: Icon, badge }) => (
          <li key={href}>
            <Link href={href} className="flex min-h-14 items-center gap-3.5 border-b border-linha py-2 hover:bg-cartao">
              <Icon aria-hidden strokeWidth={2} className="size-[22px] shrink-0 text-tinta-2" />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{label}</span>
                {hint && <span className="block text-sm text-tinta-2">{hint}</span>}
              </span>
              {badge}
              <ChevronRight aria-hidden className="size-5 shrink-0 text-tinta-2" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
