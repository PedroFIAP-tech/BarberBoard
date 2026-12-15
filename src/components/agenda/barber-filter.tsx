// Filtro de barbeiros da Agenda: fila de avatares no celular ("Todos" primeiro, como no App Barber) e
// lista na lateral do desktop. Todo avatar é um círculo do tamanho da futura foto; no celular o escolhido
// ganha contorno e o nome em pílula, como no App Barber. Server Component.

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
            <Link href={o.href} aria-current={o.active ? "page" : undefined} className="group flex min-h-11 w-20 flex-col items-center gap-1.5 rounded-md py-1">
              <Avatar raised name={o.name} all={o.all} photoUrl={o.photoUrl} className={cn("ring-offset-2 ring-offset-topo", o.active ? "ring-2 ring-tinta" : "group-hover:ring-1 group-hover:ring-campo")} />
              <span className={cn("max-w-full truncate rounded-full px-2.5 py-0.5 text-sm", o.active ? "bg-acao font-semibold text-acao-tinta" : "text-tinta-topo")}>{o.name}</span>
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
              <Avatar raised name={o.name} all={o.all} photoUrl={o.photoUrl} />
              <span className="min-w-0 truncate">{o.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Barra do Mês (desktop): pílulas com avatar, à direita. */
export function BarberPills({ options }: { options: BarberOption[] }) {
  return (
    <nav aria-label="Barbeiro">
      <ul className="flex justify-end gap-1">
        {options.map((o) => (
          <li key={o.key}>
            <Link
              href={o.href}
              aria-current={o.active ? "page" : undefined}
              className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border pr-3 pl-1.5", o.active ? "border-tinta bg-linha font-semibold" : "border-linha text-tinta-2 hover:bg-cartao")}
            >
              <Avatar raised size="sm" name={o.name} all={o.all} photoUrl={o.photoUrl} />
              {o.name}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
