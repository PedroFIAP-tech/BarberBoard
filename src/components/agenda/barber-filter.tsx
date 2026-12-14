// Filtro de barbeiros da Agenda: fila de avatares no celular ("Todos" primeiro, como no App Barber) e
// lista na lateral do desktop. O avatar já tem o tamanho da futura foto. Server Component.

import Link from "next/link";
import { Avatar } from "@/components/ui-barber/avatar";
import { cn } from "@/lib/utils";

export type BarberOption = { key: string; name: string; href: string; active: boolean; all?: boolean; photoUrl?: string | null };

export function BarberAvatarRow({ options }: { options: BarberOption[] }) {
  return (
    <nav aria-label="Barbeiro">
      <ul className="flex gap-3 overflow-x-auto">
        {options.map((o) => (
          <li key={o.key}>
            <Link href={o.href} aria-current={o.active ? "page" : undefined} className="group flex min-h-11 w-16 flex-col items-center gap-1 rounded-md py-1">
              <Avatar name={o.name} all={o.all} photoUrl={o.photoUrl} className={cn("ring-offset-2 ring-offset-topo", o.active ? "ring-2 ring-tinta" : "opacity-80 group-hover:opacity-100")} />
              <span className={cn("max-w-full truncate text-sm", o.active ? "font-semibold text-tinta" : "text-tinta-topo")}>{o.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function BarberList({ options }: { options: BarberOption[] }) {
  return (
    <nav aria-labelledby="agenda-barbeiros" className="space-y-2">
      <h2 id="agenda-barbeiros" className="text-xl font-bold">
        Barbeiros
      </h2>
      <ul className="space-y-1.5">
        {options.map((o) => (
          <li key={o.key}>
            <Link
              href={o.href}
              aria-current={o.active ? "page" : undefined}
              className={cn(
                "flex min-h-14 items-center gap-3 rounded-md border px-3",
                o.active ? "border-tinta bg-linha font-semibold" : "border-linha hover:bg-cartao",
              )}
            >
              <Avatar name={o.name} all={o.all} photoUrl={o.photoUrl} />
              <span className="min-w-0 truncate">{o.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
