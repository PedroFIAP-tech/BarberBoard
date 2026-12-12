// Lançamento manual de visita (ação secundária: visita que não passou pelo App Barber).
// Total = soma dos itens; taxa da forma de pagamento (catálogo de agora) congelada na visita.
// Só visita MANUAL pode ser editada por inteiro ou excluída: a importada voltaria na próxima importação.

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import type { PaymentMethodValue } from "@/domain/payments";
import { calcAppointmentTotals } from "@/domain/pricing";
import { validateItems } from "@/domain/price-rules";
import { itemsForOption, launchOptions, type LaunchOption, type LaunchPayment } from "@/domain/quick-launch";
import type { ItemInput } from "@/domain/visit-items";
import { buildItemRows, VisitItemsError } from "./appointments";
import { activeRuleInputs } from "./rules";

export type ManualVisitData = {
  performedAt: Date;
  barberId: string;
  paymentMethod: PaymentMethodValue;
  items: ItemInput[];
  notes: string | null;
  /** true = sem hora informada (dia passado): conta nos totais, fica fora do mapa de horários. */
  performedAtApproximate?: boolean;
  /** Visita de assinante do clube (itens a preço 0, total 0). */
  subscriptionVisit?: boolean;
  /** Identificador do toque (lançamento rápido): a restrição única (source, externalId) recusa o repetido. */
  externalId?: string | null;
  /** Regra de valor que gerou os itens (para o ranking). */
  priceRuleId?: string | null;
};

function totalsOf(items: ItemInput[], feeBps: number) {
  const sum = items.reduce((s, i) => s + (Number.isInteger(i.quantity) && Number.isInteger(i.unitPriceCents) ? i.quantity * i.unitPriceCents : 0), 0);
  const errors = validateItems(items, sum, "o total");
  if (errors.length > 0) throw new VisitItemsError(errors[0]);
  return calcAppointmentTotals(items, feeBps);
}

async function feeFor(tx: Pick<PrismaClient, "paymentFee">, method: PaymentMethodValue) {
  return (await tx.paymentFee.findUnique({ where: { method }, select: { feeBps: true } }))?.feeBps ?? 0;
}

export async function createManualVisit(db: PrismaClient, data: ManualVisitData): Promise<string> {
  return db.$transaction(async (tx) => {
    const barber = await tx.barber.findUnique({ where: { id: data.barberId }, select: { id: true } });
    if (!barber) throw new VisitItemsError("Escolha o barbeiro.");
    const feeBps = await feeFor(tx, data.paymentMethod);
    const totals = totalsOf(data.items, feeBps);
    const visit = await tx.appointment.create({
      data: {
        performedAt: data.performedAt,
        barberId: data.barberId,
        paymentMethod: data.paymentMethod,
        feeBps,
        ...totals,
        notes: data.notes,
        source: "MANUAL",
        classification: "CLASSIFIED",
        performedAtApproximate: data.performedAtApproximate ?? false,
        subscriptionVisit: data.subscriptionVisit ?? false,
        externalId: data.externalId ?? null,
        priceRuleId: data.priceRuleId ?? null,
      },
      select: { id: true },
    });
    await tx.appointmentItem.createMany({ data: await buildItemRows(tx, visit.id, data.items) });
    return visit.id;
  });
}

async function lockManual(tx: Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0], id: string) {
  const rows = await tx.$queryRaw<{ source: string }[]>`SELECT source::text AS source FROM appointments WHERE id = ${id} FOR UPDATE`;
  if (rows.length === 0) throw new VisitItemsError("Visita não encontrada.");
  if (rows[0].source !== "MANUAL") {
    throw new VisitItemsError("Visita importada do App Barber não pode ser editada nem excluída aqui; corrija só os itens.");
  }
}

export async function updateManualVisit(db: PrismaClient, id: string, data: ManualVisitData): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockManual(tx, id);
    const barber = await tx.barber.findUnique({ where: { id: data.barberId }, select: { id: true } });
    if (!barber) throw new VisitItemsError("Escolha o barbeiro.");
    const feeBps = await feeFor(tx, data.paymentMethod);
    const totals = totalsOf(data.items, feeBps);
    await tx.appointmentItem.deleteMany({ where: { appointmentId: id } });
    await tx.appointmentItem.createMany({ data: await buildItemRows(tx, id, data.items) });
    await tx.appointment.update({
      where: { id },
      data: {
        performedAt: data.performedAt,
        barberId: data.barberId,
        paymentMethod: data.paymentMethod,
        feeBps,
        ...totals,
        notes: data.notes,
        classification: "CLASSIFIED",
        priceRuleId: null,
      },
    });
  });
}

export async function deleteManualVisit(db: PrismaClient, id: string): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockManual(tx, id);
    await tx.appointment.delete({ where: { id } }); // itens saem junto (onDelete: Cascade)
  });
}

// ─── Lançamento rápido (tela Lançar) ────────────────────────────────────────

export type QuickVisitData = {
  /** UUID gerado no celular a cada toque (gravado em externalId). */
  requestId: string;
  barberId: string;
  /** "rule:<id>" ou "service:<id>". */
  optionKey: string;
  payment: LaunchPayment;
  performedAt: Date;
  performedAtApproximate: boolean;
};

export type QuickVisitResult = { visitId: string; option: LaunchOption; totalCents: number; duplicate: boolean };

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/**
 * Cliente sem agendamento: um toque no serviço + um toque no pagamento. Usa createManualVisit (total =
 * soma dos itens, taxa congelada, MANUAL, sempre CLASSIFIED). Clube = mesmos itens a preço 0.
 * Toque duplo: o segundo envio do mesmo requestId bate na restrição única (MANUAL, externalId) e
 * devolve a visita já criada, como sucesso.
 */
export async function createQuickVisit(db: PrismaClient, data: QuickVisitData): Promise<QuickVisitResult> {
  const [rules, services] = await Promise.all([
    activeRuleInputs(db),
    db.service.findMany({ where: { active: true }, select: { id: true, name: true, defaultPriceCents: true, active: true, sortOrder: true } }),
  ]);
  const option = launchOptions(rules, services).find((o) => `${o.kind === "RULE" ? "rule" : "service"}:${o.id}` === data.optionKey);
  if (!option) throw new VisitItemsError("Esse serviço não está mais disponível. Atualize a tela.");

  const club = data.payment === "CLUB";
  const items = itemsForOption(option, rules, club);
  const totalCents = items.reduce((sum, i) => sum + i.quantity * i.unitPriceCents, 0);

  const existing = async () =>
    db.appointment.findUnique({ where: { source_externalId: { source: "MANUAL", externalId: data.requestId } }, select: { id: true, totalCents: true } });
  const already = await existing();
  if (already) return { visitId: already.id, option, totalCents: already.totalCents, duplicate: true };

  try {
    const visitId = await createManualVisit(db, {
      performedAt: data.performedAt,
      barberId: data.barberId,
      // Visita de clube não tem forma de pagamento real (fica fora das somas por forma); guarda Pix.
      paymentMethod: data.payment === "CLUB" ? "PIX" : data.payment,
      items,
      notes: null,
      performedAtApproximate: data.performedAtApproximate,
      subscriptionVisit: club,
      externalId: data.requestId,
      priceRuleId: option.kind === "RULE" ? option.id : null,
    });
    return { visitId, option, totalCents, duplicate: false };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const row = await existing();
    if (!row) throw error;
    return { visitId: row.id, option, totalCents: row.totalCents, duplicate: true };
  }
}
