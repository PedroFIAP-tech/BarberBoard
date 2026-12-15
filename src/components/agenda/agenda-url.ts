// Endereço da Agenda: /b/agenda?dia=aaaa-mm-dd&barbeiro=<id>|todos&visao=dia|semana|mes|lista.
// Sem "use client": usado por Server e Client Components.

export type AgendaVisao = "dia" | "semana" | "mes" | "lista";

export const VISOES: { value: AgendaVisao; label: string }[] = [
  { value: "dia", label: "Dia" },
  { value: "semana", label: "Semana" },
  { value: "mes", label: "Mês" },
  { value: "lista", label: "Lista" },
];

/** ?barbeiro=todos mostra todos os barbeiros. */
export const ALL_BARBERS = "todos";

/** Lotação do calendário (GET /b/calendario) para um barbeiro ou "todos". */
export const calendarLoadUrl = (barbeiro: string) => `/b/calendario?barbeiro=${encodeURIComponent(barbeiro)}`;

export const parseVisao = (value: unknown): AgendaVisao => (VISOES.some((v) => v.value === value) ? (value as AgendaVisao) : "dia");

export function agendaHref(params: { dia: string; barbeiro: string; visao: AgendaVisao }): string {
  const query = new URLSearchParams({ dia: params.dia, barbeiro: params.barbeiro });
  if (params.visao !== "dia") query.set("visao", params.visao);
  return `/b/agenda?${query.toString()}`;
}
