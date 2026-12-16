"use server";

// Marcar notificações como lidas: uma ou todas, sempre só as de quem está logado.

import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { isId } from "@/server/action-helpers";
import { requireStaff } from "@/server/auth/session";
import { markAllNotificationsRead, markNotificationRead } from "@/server/notifications";

export async function markReadAction(id: string): Promise<void> {
  const session = await requireStaff();
  if (!isId(id)) return;
  try {
    await markNotificationRead(getDb(), session.userId, id);
  } catch (error) {
    logActionError("notificacoes", "marcar como lida", error);
  }
}

/** `until` = createdAt da mais nova que estava na tela. Devolve false se não gravou. */
export async function markAllReadAction(until: string): Promise<boolean> {
  const session = await requireStaff();
  const date = new Date(typeof until === "string" ? until : NaN);
  if (Number.isNaN(date.getTime())) return false;
  try {
    await markAllNotificationsRead(getDb(), session.userId, date);
    return true;
  } catch (error) {
    logActionError("notificacoes", "marcar todas como lidas", error);
    return false;
  }
}
