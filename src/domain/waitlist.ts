// Lista de espera (puro): ordem da fila, quem recebe a vez quando um horário vaga, prazo da vez, regra
// dos 60 minutos e os textos que o cliente e a equipe veem. Sem banco: o servidor (server/waitlist.ts)
// lê as entradas, chama estas funções e grava.
//
// Regras:
// - Fila = entradas ATIVAS do dia (aguardando ou com a vez), na ordem em que entraram (empate: id).
// - Horário vagou (cancelou, remarcou, barbeiro cancelou; "não veio" não conta): quem espera e cabe no
//   horário (mesmo barbeiro, ou "qualquer um", e o serviço cabe ali) recebe o aviso.
// - Faltando 60 min ou mais para o horário: o PRIMEIRO que cabe fica "com a vez" por 30 min (fila).
//   Recusou ou passou o prazo: a vez vai para o próximo que cabe, com novo prazo de 30 min.
// - Faltando menos de 60 min [a confirmar]: sem fila, todos que cabem podem aceitar; o primeiro leva.

export const WAITLIST_STATUSES = ["WAITING", "OFFERED", "ACCEPTED", "DECLINED", "EXPIRED", "LEFT"] as const;
export type WaitlistStatus = (typeof WAITLIST_STATUSES)[number];
export type OfferMode = "QUEUE" | "FIRST";

/** Prazo de quem está com a vez. */
export const OFFER_MINUTES = 30;
/** Abaixo disso, sem fila: o primeiro que aceitar leva [a confirmar]. */
export const QUICK_OPENING_MINUTES = 60;

export const ACTIVE_STATUSES: readonly WaitlistStatus[] = ["WAITING", "OFFERED"];
export const isActive = (status: WaitlistStatus) => ACTIVE_STATUSES.includes(status);

export type QueueEntry = { id: string; joinedAt: Date; status: WaitlistStatus };

/** Entradas ativas na ordem da fila. */
export function queueOrder<T extends QueueEntry>(entries: T[]): T[] {
  return entries
    .filter((e) => isActive(e.status))
    .sort((a, b) => a.joinedAt.getTime() - b.joinedAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Posição (1, 2, 3...) de cada entrada ativa. */
export function queuePositions(entries: QueueEntry[]): Map<string, number> {
  return new Map(queueOrder(entries).map((e, i) => [e.id, i + 1]));
}

/** Modo da oferta de um horário que começa em `startsAt`. */
export function offerModeFor(startsAt: Date, now: Date): OfferMode {
  return startsAt.getTime() - now.getTime() < QUICK_OPENING_MINUTES * 60_000 ? "FIRST" : "QUEUE";
}

/** Até quando vale a vez: 30 min na fila; sem fila, até o horário começar. */
export function offerDeadline(mode: OfferMode, startsAt: Date, now: Date): Date {
  return mode === "FIRST" ? startsAt : new Date(Math.min(now.getTime() + OFFER_MINUTES * 60_000, startsAt.getTime()));
}

export type Opening = { barberId: string; startsAt: Date };
export type FitEntry = QueueEntry & { barberId: string | null; durationMin: number };

/**
 * Quem pode pegar o horário que vagou, na ordem da fila: só quem está aguardando, com o mesmo barbeiro
 * (ou "qualquer um") e cujo serviço cabe ali (`fitsAt(duração)` = o início está entre os livres).
 */
export function candidatesFor<T extends FitEntry>(entries: T[], opening: Opening, fitsAt: (durationMin: number) => boolean): T[] {
  return queueOrder(entries).filter((e) => e.status === "WAITING" && (e.barberId === null || e.barberId === opening.barberId) && fitsAt(e.durationMin));
}

export type OfferPlan<T> = { mode: OfferMode; offered: T[]; deadline: Date };

/** Quem fica com a vez: na fila, só o primeiro; sem fila, todos que cabem. */
export function planOffer<T extends FitEntry>(candidates: T[], opening: Opening, now: Date): OfferPlan<T> | null {
  if (candidates.length === 0 || opening.startsAt.getTime() <= now.getTime()) return null;
  const mode = offerModeFor(opening.startsAt, now);
  return { mode, offered: mode === "FIRST" ? candidates : [candidates[0]], deadline: offerDeadline(mode, opening.startsAt, now) };
}

export const isExpired = (deadline: Date | null, now: Date) => !!deadline && deadline.getTime() <= now.getTime();

// ─── Textos ───────────────────────────────────────────────────────────────────

const ordinal = (n: number) => `${n}º`;

/** "Você tem 30 min para aceitar" (o que falta, arredondado para cima). */
export function minutesLeftLabel(deadline: Date, now: Date): string {
  const min = Math.max(0, Math.ceil((deadline.getTime() - now.getTime()) / 60_000));
  return min >= 60 ? `${Math.floor(min / 60)} h ${min % 60 ? `${min % 60} min` : ""}`.trim() : `${min} min`;
}

export type ClientEntryView = { position: number; status: WaitlistStatus; mode: OfferMode | null; deadline: Date | null; offeredPosition: number | null };

/** O que o cliente lê em "Meus horários" sobre a sua entrada. */
export function clientStatusText(e: ClientEntryView, now: Date): string {
  if (e.status === "OFFERED" && e.deadline) {
    return e.mode === "FIRST"
      ? "Liberou um horário: o primeiro que aceitar leva."
      : `Sua vez! Você tem ${minutesLeftLabel(e.deadline, now)} para aceitar.`;
  }
  if (e.offeredPosition !== null && e.offeredPosition < e.position) {
    return `Você é o ${ordinal(e.position)} da fila — aguardando o ${ordinal(e.offeredPosition)} responder.`;
  }
  return e.position === 1 ? "Você é o 1º da fila. Avisamos no celular se liberar um horário." : `Você é o ${ordinal(e.position)} da fila. Avisamos no celular se liberar um horário.`;
}

/** Aviso no celular de um horário que vagou: o "com a vez", os outros da fila e o "sem fila". */
export function openingPushText(input: { slot: string; mode: OfferMode; role: "offered" | "waiting"; position?: number; offeredPosition?: number }): { title: string; body: string } {
  if (input.mode === "FIRST") return { title: "Liberou horário", body: `Liberou horário ${input.slot}. O primeiro que aceitar leva: abra o app.` };
  if (input.role === "offered") return { title: "Sua vez na lista de espera", body: `Liberou horário ${input.slot}. Você tem ${OFFER_MINUTES} min para aceitar.` };
  const pos = input.position ? `Você é o ${ordinal(input.position)} da fila` : "Você está na fila";
  return { title: "Liberou horário", body: `Liberou horário ${input.slot}. ${pos}: aguardando o ${ordinal(input.offeredPosition ?? 1)} responder.` };
}

export const WAITLIST_STATUS_LABELS: Record<WaitlistStatus, string> = {
  WAITING: "aguardando",
  OFFERED: "com a vez",
  ACCEPTED: "aceitou",
  DECLINED: "recusou",
  EXPIRED: "expirou",
  LEFT: "saiu",
};
