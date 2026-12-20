// Notificações da equipe (servidor): gravar quando o cliente agenda, remarca ou cancela; ler as do
// usuário logado; marcar como lidas. Toda leitura e escrita filtra pelo profile da sessão (o Prisma
// ignora o RLS; a policy own_read é a segunda barreira).

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { agendaHref } from "@/components/agenda/agenda-url";
import { staffPushText, type PushPayload } from "@/domain/push";
import { NOTIFICATION_TITLES, notificationText, receivedLabel, recipientsOf, type NotificationFeed, type NotificationKind, type SlotInfo } from "@/domain/notifications";
import { toDayKeyBR } from "@/lib/dates";
import { sendPush } from "./push/send";

/** Quantas aparecem na lista (o contador conta todas). */
export const FEED_SIZE = 30;

/** Quem mexeu no agendamento. A equipe não recebe aviso do que ela mesma fez. */
export type BookingActor = "CLIENT" | "STAFF";

type ClientAction = {
  kind: NotificationKind;
  bookingId: string;
  /** Só na remarcação: o horário de antes. */
  from?: SlotInfo & { barberId: string };
  actor?: BookingActor;
  now: Date;
};

/** O mesmo aviso, para o celular de quem recebeu no sininho (enviado depois do commit, ver push/send.ts). */
export type StaffPush = { profileIds: string[]; payload: PushPayload };

/**
 * Grava os avisos dentro da transação da ação: se ela falhar, não fica aviso; se valer, ninguém fica sem.
 * Devolve o aviso do celular para os mesmos destinatários (null = ninguém), para enviar depois do commit.
 */
export async function notifyClientAction(tx: Prisma.TransactionClient, { kind, bookingId, from, actor = "CLIENT", now }: ClientAction): Promise<StaffPush | null> {
  if (actor === "STAFF") return null;
  const booking = await tx.booking.findUniqueOrThrow({
    where: { id: bookingId },
    select: { barberId: true, startsAt: true, customer: { select: { name: true } }, service: { select: { name: true } }, barber: { select: { name: true } } },
  });
  const profiles = await tx.profile.findMany({ where: { role: { not: "CLIENT" } }, select: { id: true, role: true, barberId: true } });
  const recipients = recipientsOf(profiles, from ? [booking.barberId, from.barberId] : [booking.barberId]);
  if (recipients.length === 0) return null;
  const text = notificationText({
    kind,
    customerName: booking.customer.name,
    serviceName: booking.service.name,
    slot: { barberName: booking.barber.name, startsAt: booking.startsAt },
    from,
  });
  await tx.notification.createMany({ data: recipients.map((profileId) => ({ profileId, kind, bookingId, text, createdAt: now })) });
  const push = staffPushText({ kind, customerName: booking.customer.name, serviceName: booking.service.name, barberName: booking.barber.name, startsAt: booking.startsAt, from });
  // Tocar no aviso abre o dia na Agenda, na coluna do barbeiro do horário.
  const url = agendaHref({ dia: toDayKeyBR(booking.startsAt), barbeiro: booking.barberId, visao: "dia" });
  return { profileIds: recipients, payload: { ...push, url, tag: `agendamento-${bookingId}` } };
}

/** Envia o aviso do celular de notifyClientAction. Nunca lança (ver sendPush). */
export async function pushStaff(db: PrismaClient, push: StaffPush | null, now: Date = new Date()): Promise<void> {
  if (push) await sendPush(db, { profileIds: push.profileIds }, push.payload, now);
}

export async function getNotificationFeed(db: PrismaClient, profileId: string, now: Date): Promise<NotificationFeed> {
  const [unread, rows] = await Promise.all([
    db.notification.count({ where: { profileId, readAt: null } }),
    db.notification.findMany({
      where: { profileId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: FEED_SIZE,
      select: { id: true, kind: true, text: true, readAt: true, createdAt: true, booking: { select: { startsAt: true, barberId: true } } },
    }),
  ]);
  return {
    unread,
    items: rows.map((r) => ({
      id: r.id,
      title: NOTIFICATION_TITLES[r.kind],
      text: r.text,
      when: receivedLabel(r.createdAt, now),
      createdAt: r.createdAt.toISOString(),
      read: r.readAt !== null,
      dayKey: toDayKeyBR(r.booking.startsAt),
      barberId: r.booking.barberId,
    })),
  };
}

export async function markNotificationRead(db: PrismaClient, profileId: string, id: string, now: Date = new Date()): Promise<void> {
  await db.notification.updateMany({ where: { id, profileId, readAt: null }, data: { readAt: now } });
}

/** Todas até `until` (a mais nova que estava na tela): a que chegar durante o toque continua não lida. */
export async function markAllNotificationsRead(db: PrismaClient, profileId: string, until: Date, now: Date = new Date()): Promise<void> {
  await db.notification.updateMany({ where: { profileId, readAt: null, createdAt: { lte: until } }, data: { readAt: now } });
}
