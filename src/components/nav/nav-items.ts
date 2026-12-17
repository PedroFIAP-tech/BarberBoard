// Destinos das barras de baixo: a do cliente e a do barbeiro. Ao entregar uma tela, mude `ready`
// para true. Telas ainda não feitas ficam ocultas. `also` = outras rotas em que o item fica ativo
// (ex.: Despesas e Catálogo acendem o "Mais").

import { CalendarDays, ChartColumn, CirclePlus, ClipboardList, Ellipsis, House, ReceiptText, UserRound, UsersRound, type LucideIcon } from "lucide-react";

export type NavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  ready: boolean;
  also?: string[];
};

/** Visão do cliente: Barbearia · Agendar · Meus horários · Conta. */
export const CLIENT_NAV: NavItem[] = [
  { href: "/", label: "Barbearia", icon: House, ready: true, also: ["/clube"] },
  { href: "/agendar", label: "Agendar", icon: CirclePlus, ready: true },
  { href: "/meus-horarios", label: "Meus horários", icon: CalendarDays, ready: true },
  { href: "/conta", label: "Conta", icon: UserRound, ready: true, also: ["/entrar"] },
];

/** Visão do barbeiro: Agenda · Comandas · Caixa · Números · Clientes · Mais. */
export const BARBER_NAV: NavItem[] = [
  { href: "/b/agenda", label: "Agenda", icon: CalendarDays, ready: true },
  { href: "/b/comandas", label: "Comandas", icon: ClipboardList, ready: true, also: ["/b/comanda"] },
  { href: "/b/caixa", label: "Caixa", icon: ReceiptText, ready: true, also: ["/b/lancar", "/b/visitas"] },
  { href: "/b/numeros", label: "Números", icon: ChartColumn, ready: true, also: ["/b/metas", "/b/mes-a-mes"] },
  { href: "/b/clientes", label: "Clientes", icon: UsersRound, ready: true },
  {
    href: "/b/mais",
    label: "Mais",
    icon: Ellipsis,
    ready: true,
    also: ["/b/despesas", "/b/comissoes", "/b/catalogo", "/b/horarios", "/b/taxas", "/b/clube", "/b/importar", "/b/classificar", "/b/regras"],
  },
];

/** Só as telas prontas. */
export function visibleNav(items: NavItem[]): NavItem[] {
  return items.filter((i) => i.ready);
}

/** A rota está em `href` ou numa sub-rota dele? "/" só casa com "/" exato. */
export function matchesPath(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** O item está ativo na rota atual (pelo href ou por uma das rotas em `also`)? */
export function isActive(pathname: string | null, item: Pick<NavItem, "href" | "also">): boolean {
  return [item.href, ...(item.also ?? [])].some((href) => matchesPath(pathname, href));
}
