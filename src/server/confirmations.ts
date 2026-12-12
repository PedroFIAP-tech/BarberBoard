// Comandas a confirmar (barbeiro que não fecha comanda no App Barber): confirmar com pagamento,
// clube, "não veio", em lote, e desfazer. Toda escrita trava a pendência (FOR UPDATE) numa transação:
// dois toques ao mesmo tempo nunca criam duas visitas.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import type { PaymentMethodValue } from "@/domain/payments";
import { calcFee } from "@/domain/pricing";
import { planConfirmation, type LaunchPayment } from "@/domain/quick-launch";
import { buildItemRows } from "./appointments";
import { feeFor, syncSinglePayment } from "./payments";
import { activeRuleInputs } from "./rules";

type Tx = Prisma.TransactionClient;

/** Erro de regra de negócio, com mensagem pronta para a tela. */
export class ConfirmationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfirmationError";
  }
}

type LockedPending = {
  id: string;
  external_id: string;
  barber_id: string;
  scheduled_at: Date;
  value_cents: number;
  notes: string | null;
  payment_method_hint: PaymentMethodValue | null;
  status: "PENDING" | "CONFIRMED" | "CLUB" | "NO_SHOW" | "CANCELLED";
  appointment_id: string | null;
};

async function lockPending(tx: Tx, id: string): Promise<LockedPending> {
  const rows = await tx.$queryRaw<LockedPending[]>`
    SELECT id, external_id, barber_id, scheduled_at, value_cents, notes,
           payment_method_hint::text AS payment_method_hint, status::text AS status, appointment_id
    FROM pending_confirmations WHERE id = ${id} FOR UPDATE`;
  if (rows.length === 0) throw new ConfirmationError("Comanda não encontrada.");
  return { ...rows[0], value_cents: Number(rows[0].value_cents) };
}

const RESOLVED_MESSAGE: Record<LockedPending["status"], string> = {
  PENDING: "",
  CONFIRMED: "Esta comanda já foi confirmada.",
  CLUB: "Esta comanda já foi confirmada como clube.",
  NO_SHOW: 'Esta comanda já foi marcada como "não veio".',
  CANCELLED: "Esta comanda foi cancelada no App Barber.",
};

export type ConfirmResult = { appointmentId: string; totalCents: number; ruleLabel: string | null; payment: LaunchPayment };

async function confirmLocked(tx: Tx, pc: LockedPending, payment: LaunchPayment, now: Date, rules: Awaited<ReturnType<typeof activeRuleInputs>>): Promise<ConfirmResult> {
  const plan = planConfirmation(pc.value_cents, payment, rules);
  const club = payment === "CLUB";
  // Visita de clube não tem forma de pagamento real (fica fora das somas por forma): guarda a sugestão
  // da comanda, ou Pix. Total 0 = taxa 0.
  const method: PaymentMethodValue = club ? (pc.payment_method_hint ?? "PIX") : payment;
  const feeBps = club ? 0 : await feeFor(tx, method);
  const { feeCents, netCents } = calcFee(plan.totalCents, feeBps);

  const clash = await tx.appointment.findUnique({
    where: { source_externalId: { source: "APP_BARBER", externalId: pc.external_id } },
    select: { id: true },
  });
  if (clash) throw new ConfirmationError("Já existe uma visita com esta comanda (importada do App Barber).");

  const visit = await tx.appointment.create({
    data: {
      performedAt: pc.scheduled_at,
      barberId: pc.barber_id,
      paymentMethod: method,
      feeBps,
      totalCents: plan.totalCents,
      feeCents,
      netCents,
      notes: pc.notes,
      source: "APP_BARBER",
      externalId: pc.external_id,
      classification: plan.classification,
      priceRuleId: plan.priceRuleId,
      subscriptionVisit: plan.subscriptionVisit,
    },
    select: { id: true },
  });
  if (plan.items.length > 0) await tx.appointmentItem.createMany({ data: await buildItemRows(tx, visit.id, plan.items) });
  await syncSinglePayment(tx, [visit.id]);

  await tx.pendingConfirmation.update({
    where: { id: pc.id },
    data: { status: club ? "CLUB" : "CONFIRMED", appointmentId: visit.id, resolvedAt: now },
  });
  return { appointmentId: visit.id, totalCents: plan.totalCents, ruleLabel: plan.ruleLabel, payment };
}

/**
 * Confirma uma comanda: com pagamento vira visita paga (comanda como identificação, horário da
 * comanda, itens pela regra ou "a classificar", taxa do catálogo congelada); Clube vira visita de
 * assinante (total 0, itens da regra a preço 0).
 */
export async function confirmPending(db: PrismaClient, input: { id: string; payment: LaunchPayment; now: Date }): Promise<ConfirmResult> {
  const rules = await activeRuleInputs(db);
  return db.$transaction(async (tx) => {
    const pc = await lockPending(tx, input.id);
    if (pc.status !== "PENDING") throw new ConfirmationError(RESOLVED_MESSAGE[pc.status]);
    return confirmLocked(tx, pc, input.payment, input.now, rules);
  });
}

/** Cliente não veio: a comanda sai da lista, sem visita. Pode ser desfeito. */
export async function markNoShow(db: PrismaClient, input: { id: string; now: Date }): Promise<void> {
  await db.$transaction(async (tx) => {
    const pc = await lockPending(tx, input.id);
    if (pc.status !== "PENDING") throw new ConfirmationError(RESOLVED_MESSAGE[pc.status]);
    await tx.pendingConfirmation.update({ where: { id: pc.id }, data: { status: "NO_SHOW", resolvedAt: input.now } });
  });
}

export type BatchResult = { done: number; skipped: number };

/**
 * Lote (dias passados): a mesma forma, Clube ou "não veio" para várias comandas, numa transação só.
 * Comandas que já não estão "a confirmar" (resolvidas em outro celular) são puladas e contadas.
 */
export async function resolveMany(
  db: PrismaClient,
  input: { ids: string[]; choice: LaunchPayment | "NO_SHOW"; now: Date },
): Promise<BatchResult> {
  const rules = await activeRuleInputs(db);
  return db.$transaction(
    async (tx) => {
      let done = 0;
      let skipped = 0;
      // Ordem fixa das travas: dois lotes simultâneos não se bloqueiam em ordem cruzada.
      for (const id of [...new Set(input.ids)].sort()) {
        const pc = await lockPending(tx, id).catch((e) => {
          if (e instanceof ConfirmationError) return null;
          throw e;
        });
        if (!pc || pc.status !== "PENDING") {
          skipped += 1;
          continue;
        }
        if (input.choice === "NO_SHOW") {
          await tx.pendingConfirmation.update({ where: { id: pc.id }, data: { status: "NO_SHOW", resolvedAt: input.now } });
        } else {
          await confirmLocked(tx, pc, input.choice, input.now, rules);
        }
        done += 1;
      }
      return { done, skipped };
    },
    { timeout: 60_000 },
  );
}

/**
 * Desfaz uma confirmação, um clube ou um "não veio": apaga a visita criada (se houver) e a comanda
 * volta para "a confirmar". Já a confirmar: nada muda. Cancelada no App Barber: recusado.
 */
export async function undoConfirmation(db: PrismaClient, input: { id: string }): Promise<void> {
  await db.$transaction(async (tx) => {
    const pc = await lockPending(tx, input.id);
    if (pc.status === "PENDING") return;
    if (pc.status === "CANCELLED") throw new ConfirmationError(RESOLVED_MESSAGE.CANCELLED);
    await tx.pendingConfirmation.update({ where: { id: pc.id }, data: { status: "PENDING", appointmentId: null, resolvedAt: null } });
    if (pc.appointment_id) await tx.appointment.delete({ where: { id: pc.appointment_id } }); // itens saem junto
  });
}
