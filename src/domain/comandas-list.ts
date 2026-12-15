// Lista de comandas do dia (/b/comandas): origem, filtros, totais e resumo dos itens. Puro, sem banco.
//
// Linhas: as comandas do app do dia (abertas e finalizadas) e os agendamentos "não veio" (que não têm
// comanda). A origem vem só do campo do agendamento: CLIENT_APP, BARBER ou WALK_IN; comanda sem
// agendamento é encaixe.

import type { PaymentMethodValue } from "./payments";

export type BookingOriginValue = "CLIENT_APP" | "BARBER" | "WALK_IN";
export type ComandaRowStatus = "aberta" | "finalizada" | "nao-veio";

export type ComandaListRow = {
  /** Id da comanda; no "não veio", o id do agendamento. */
  id: string;
  status: ComandaRowStatus;
  startsAt: Date;
  customerName: string | null;
  barberId: string;
  barberName: string;
  /** Nomes dos itens; sem itens, o serviço agendado. */
  items: string[];
  totalCents: number;
  origin: BookingOriginValue;
  club: boolean;
  payments: PaymentMethodValue[];
};

/** Origem pelo campo do agendamento; sem agendamento, encaixe. */
export function comandaOrigin(bookingOrigin: BookingOriginValue | null): BookingOriginValue {
  return bookingOrigin ?? "WALK_IN";
}

export const ORIGIN_LABELS: Record<BookingOriginValue, string> = {
  CLIENT_APP: "Agendada pelo cliente no app",
  BARBER: "Agendada pelo barbeiro",
  WALK_IN: "Encaixe",
};

export const COMANDA_FILTERS = [
  { key: "abertas", label: "Abertas" },
  { key: "finalizadas", label: "Finalizadas" },
  { key: "nao-veio", label: "Não veio" },
  { key: "todas", label: "Todas" },
] as const;
export type ComandaFilter = (typeof COMANDA_FILTERS)[number]["key"];

/** Filtro da URL; o padrão (vazio ou desconhecido) é "abertas". */
export function parseComandaFilter(value: string | undefined | null): ComandaFilter {
  return COMANDA_FILTERS.some((f) => f.key === value) ? (value as ComandaFilter) : "abertas";
}

const STATUS_OF: Record<Exclude<ComandaFilter, "todas">, ComandaRowStatus> = {
  abertas: "aberta",
  finalizadas: "finalizada",
  "nao-veio": "nao-veio",
};

/** Linhas do filtro, pela hora. */
export function filterComandas(rows: ComandaListRow[], filter: ComandaFilter): ComandaListRow[] {
  const kept = filter === "todas" ? rows : rows.filter((r) => r.status === STATUS_OF[filter]);
  return [...kept].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime() || a.id.localeCompare(b.id));
}

export type ComandaTotals = {
  open: { count: number; cents: number };
  closed: { count: number; cents: number };
  noShow: number;
};

/** Totais do dia (independem do filtro): abertas e o que está em aberto, finalizadas e o que entrou. */
export function comandaTotals(rows: ComandaListRow[]): ComandaTotals {
  const t: ComandaTotals = { open: { count: 0, cents: 0 }, closed: { count: 0, cents: 0 }, noShow: 0 };
  for (const r of rows) {
    if (r.status === "aberta") {
      t.open.count++;
      t.open.cents += r.totalCents;
    } else if (r.status === "finalizada") {
      t.closed.count++;
      t.closed.cents += r.club ? 0 : r.totalCents;
    } else {
      t.noShow++;
    }
  }
  return t;
}

/** "Corte + Sobrancelha"; do terceiro item em diante, "Corte + Barba +2". */
export function itemsSummary(names: string[]): string {
  if (names.length === 0) return "Sem itens";
  if (names.length <= 2) return names.join(" + ");
  return `${names.slice(0, 2).join(" + ")} +${names.length - 2}`;
}

export const STATUS_LABELS: Record<ComandaRowStatus, string> = {
  aberta: "Aberta",
  finalizada: "Finalizada",
  "nao-veio": "Não veio",
};
