// Clube (servidor): assinatura ativa de um cliente e cortes usados no ciclo. Os cortes usados são
// CONTADOS (comandas de clube fechadas da assinatura dentro do ciclo), nunca guardados.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { dayBoundsBR, dayKeyFromDbDate } from "@/lib/dates";

type Db = PrismaClient | Prisma.TransactionClient;

export type ActiveSubscription = {
  id: string;
  customerId: string;
  planName: string;
  priceCents: number;
  cutsIncluded: number;
  cycleStartKey: string;
  dueKey: string;
  cutsUsed: number;
};

/** Cortes usados no ciclo [cycleStart, dueDate] (dias de Brasília, inclusive). */
export async function cutsUsedInCycle(db: Db, subscriptionId: string, cycleStartKey: string, dueKey: string, excludeAppointmentId?: string): Promise<number> {
  return db.appointment.count({
    where: {
      subscriptionId,
      subscriptionVisit: true,
      status: "CLOSED",
      performedAt: { gte: dayBoundsBR(cycleStartKey).start, lt: dayBoundsBR(dueKey).end },
      ...(excludeAppointmentId ? { id: { not: excludeAppointmentId } } : {}),
    },
  });
}

/** Assinatura ACTIVE do cliente (uma no máximo, garantido no banco), com os cortes do ciclo. */
export async function activeSubscriptionOf(db: Db, customerId: string): Promise<ActiveSubscription | null> {
  const sub = await db.subscription.findFirst({
    where: { customerId, status: "ACTIVE" },
    select: { id: true, customerId: true, cycleStart: true, dueDate: true, plan: { select: { name: true, priceCents: true, cutsPerCycle: true } } },
  });
  if (!sub) return null;
  const cycleStartKey = dayKeyFromDbDate(sub.cycleStart);
  const dueKey = dayKeyFromDbDate(sub.dueDate);
  return {
    id: sub.id,
    customerId: sub.customerId,
    planName: sub.plan.name,
    priceCents: sub.plan.priceCents,
    cutsIncluded: sub.plan.cutsPerCycle,
    cycleStartKey,
    dueKey,
    cutsUsed: await cutsUsedInCycle(db, sub.id, cycleStartKey, dueKey),
  };
}
