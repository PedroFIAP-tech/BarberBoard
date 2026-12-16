// Notificações da equipe (puro): quem recebe, o título e o texto de cada aviso, e o que muda na tela
// quando a lista chega de novo (contador e aviso no canto). Só ações do CLIENTE pelo app geram aviso.

import { formatTimeBR, shiftDayKey, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";
import { hasOwnerAccess, type UserRoleValue } from "./roles";

export type NotificationKind = "BOOKED" | "RESCHEDULED" | "CANCELLED";

export const NOTIFICATION_TITLES: Record<NotificationKind, string> = {
  BOOKED: "Novo agendamento pelo cliente",
  RESCHEDULED: "Horário remarcado pelo cliente",
  CANCELLED: "Horário cancelado pelo cliente",
};

export type RecipientProfile = { id: string; role: UserRoleValue; barberId: string | null };

/** Quem recebe: o barbeiro do horário (na remarcação, o de antes e o de agora) e OWNER/ADMIN, uma vez cada. */
export function recipientsOf(profiles: RecipientProfile[], barberIds: string[]): string[] {
  return profiles
    .filter((p) => hasOwnerAccess(p.role) || (p.role === "BARBER" && p.barberId !== null && barberIds.includes(p.barberId)))
    .map((p) => p.id);
}

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "qui 18/12, 15:00" (o texto fica gravado, então nunca "hoje" nem "amanhã"). */
export function slotLabel(startsAt: Date): string {
  const key = toDayKeyBR(startsAt);
  const [, m, d] = key.split("-");
  return `${WEEKDAYS[weekdayOfDayKey(key)]} ${d}/${m}, ${formatTimeBR(startsAt)}`;
}

export type SlotInfo = { barberName: string; startsAt: Date };

export function notificationText(input: { kind: NotificationKind; customerName: string; serviceName: string; slot: SlotInfo; from?: SlotInfo }): string {
  const { kind, customerName: who, serviceName: service, slot, from } = input;
  if (kind === "RESCHEDULED" && from) {
    const sameBarber = from.barberName === slot.barberName;
    return sameBarber
      ? `${who} remarcou ${service} com ${slot.barberName} de ${slotLabel(from.startsAt)} para ${slotLabel(slot.startsAt)}`
      : `${who} remarcou ${service} de ${slotLabel(from.startsAt)} com ${from.barberName} para ${slotLabel(slot.startsAt)} com ${slot.barberName}`;
  }
  if (kind === "CANCELLED") return `${who} cancelou ${service} com ${slot.barberName} de ${slotLabel(slot.startsAt)}`;
  return `${who} reservou ${service} com ${slot.barberName} para ${slotLabel(slot.startsAt)}`;
}

/** Quando o aviso chegou: "hoje 14:32", "ontem 18:05" ou "12/12 09:10". */
export function receivedLabel(createdAt: Date, now: Date): string {
  const key = toDayKeyBR(createdAt);
  const today = toDayKeyBR(now);
  const [, m, d] = key.split("-");
  const day = key === today ? "hoje" : key === shiftDayKey(today, -1) ? "ontem" : `${d}/${m}`;
  return `${day} ${formatTimeBR(createdAt)}`;
}

// ─── Tela ─────────────────────────────────────────────────────────────────────

export type NotificationItem = {
  id: string;
  title: string;
  text: string;
  /** "hoje 14:32". */
  when: string;
  createdAt: string;
  read: boolean;
  /** Dia e barbeiro do agendamento agora (para abrir a Agenda). */
  dayKey: string;
  barberId: string;
};

/** `unread` conta todas as não lidas, inclusive as que não cabem em `items`. */
export type NotificationFeed = { unread: number; items: NotificationItem[] };

export type NotificationState = {
  feed: NotificationFeed;
  /** Aviso no canto: o mais novo e quantos chegaram juntos. */
  alert: { item: NotificationItem; count: number } | null;
};

/** Ao abrir o app as não lidas ficam só no contador: o aviso do canto é para o que chega depois. */
export const initialNotifications = (feed: NotificationFeed): NotificationState => ({ feed, alert: null });

/** Lista nova do servidor: avisa do que chegou e ainda não foi lido. */
export function receiveFeed(state: NotificationState, feed: NotificationFeed): NotificationState {
  const known = new Set(state.feed.items.map((i) => i.id));
  const fresh = feed.items.filter((i) => !i.read && !known.has(i.id));
  if (fresh.length > 0) return { feed, alert: { item: fresh[0], count: fresh.length } };
  const current = state.alert && feed.items.find((i) => i.id === state.alert!.item.id);
  return { feed, alert: current && !current.read ? state.alert : null };
}

/** Marca na tela antes da resposta do servidor: uma (id) ou todas (null). */
export function markReadLocally(state: NotificationState, id: string | null): NotificationState {
  const { items, unread } = state.feed;
  if (id === null) return { feed: { unread: 0, items: items.map((i) => ({ ...i, read: true })) }, alert: null };
  const target = items.find((i) => i.id === id);
  if (!target || target.read) return { ...state, alert: state.alert?.item.id === id ? null : state.alert };
  return {
    feed: { unread: Math.max(0, unread - 1), items: items.map((i) => (i.id === id ? { ...i, read: true } : i)) },
    alert: state.alert?.item.id === id ? null : state.alert,
  };
}
