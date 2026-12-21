// Enviar avisos no celular para profiles (equipe, cliente com conta) ou aparelhos (cliente sem conta).
//
// Regras:
// - Sempre DEPOIS do commit da ação (agendamento, cancelamento...): o aviso nunca desfaz nem trava a ação.
// - Nunca lança: qualquer falha (rede, chave, banco) vira log com o nome do erro e segue.
// - 404/410 do serviço de push = inscrição morta: a linha é apagada. Outros erros ficam em last_error.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { isGoneStatus, type PushPayload } from "@/domain/push";
import { logActionError } from "@/lib/log";
import { getPushSender } from "./sender";

export type PushAudience = {
  profileIds?: string[];
  /** Cliente sem conta: sha256 da chave do aparelho. */
  deviceKeyHashes?: string[];
  /** Cliente: as inscrições da conta ligada a estes cadastros. */
  customerIds?: string[];
};

export type PushReport = { sent: number; removed: number; failed: number };

const EMPTY: PushReport = { sent: 0, removed: 0, failed: 0 };

function audienceWhere(a: PushAudience): Prisma.PushSubscriptionWhereInput | null {
  const or: Prisma.PushSubscriptionWhereInput[] = [];
  if (a.profileIds?.length) or.push({ profileId: { in: a.profileIds } });
  if (a.deviceKeyHashes?.length) or.push({ deviceKeyHash: { in: a.deviceKeyHashes } });
  if (a.customerIds?.length) or.push({ profile: { customerId: { in: a.customerIds } } });
  return or.length > 0 ? { OR: or } : null;
}

/** Envia o mesmo aviso para todos os aparelhos do público. Nunca lança. */
export async function sendPush(db: PrismaClient, audience: PushAudience, payload: PushPayload, now: Date = new Date()): Promise<PushReport> {
  try {
    const sender = getPushSender();
    const where = audienceWhere(audience);
    if (!sender || !where) return EMPTY;
    const subs = await db.pushSubscription.findMany({ where, select: { id: true, endpoint: true, p256dh: true, auth: true } });
    const report = { ...EMPTY };
    await Promise.all(
      subs.map(async (sub) => {
        const result = await sender.send(sub, payload).catch((error: unknown) => ({ ok: false as const, status: undefined, error: error instanceof Error ? error.name : "erro" }));
        if (result.ok) {
          report.sent++;
          return;
        }
        if (isGoneStatus(result.status)) {
          report.removed++;
          await db.pushSubscription.deleteMany({ where: { id: sub.id } });
        } else {
          report.failed++;
          await db.pushSubscription.updateMany({ where: { id: sub.id }, data: { lastError: result.error.slice(0, 200), lastErrorAt: now } });
        }
      }),
    );
    return report;
  } catch (error) {
    logActionError("push", "enviar", error);
    return EMPTY;
  }
}
