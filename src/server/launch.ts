// Leitura da tela Lançar (/lancar): comandas a confirmar do barbeiro no dia, opções de serviço,
// resumo do barbeiro no dia e o que já foi lançado (visitas e "não veio").

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { summarizeDay, type DaySummary } from "@/domain/closing";
import type { PaymentMethodValue } from "@/domain/payments";
import { launchOptions, planConfirmation, suggestedPayment, type LaunchOption, type LaunchPayment } from "@/domain/quick-launch";
import { itemServiceCategory, type ReportItem } from "@/domain/reports";
import { dayBoundsBR } from "@/lib/dates";
import { itemsLabel, PAYMENTS_SELECT } from "./closing";
import { activeRuleInputs } from "./rules";

type Db = PrismaClient | Prisma.TransactionClient;

export type LaunchBarber = { id: string; name: string; importsFromAppBarber: boolean };

export type PendingCard = {
  id: string;
  scheduledAt: Date;
  valueCents: number;
  /** Serviço sugerido pela regra de valor (null = ficará a classificar). */
  ruleLabel: string | null;
  /** Botão com borda couro: Clube ("club" na Obs) ou a forma com que a comanda veio Fechada. */
  suggested: LaunchPayment | null;
};

export type LaunchedRow =
  | {
      kind: "visit";
      id: string;
      performedAt: Date;
      approximate: boolean;
      label: string | null;
      payment: LaunchPayment;
      totalCents: number;
      source: "MANUAL" | "APP_BARBER";
      /** Comanda confirmada: desfazer volta para "a confirmar". */
      confirmationId: string | null;
    }
  | { kind: "noShow"; id: string; scheduledAt: Date; valueCents: number };

export type LaunchView = {
  barbers: LaunchBarber[];
  barber: LaunchBarber;
  summary: DaySummary;
  pending: PendingCard[];
  options: LaunchOption[];
  launched: LaunchedRow[];
};

/** Barbeiros ativos, os que não fecham comanda (Paulo) primeiro: o padrão do Lançar é o primeiro. */
export async function launchBarbers(db: Db): Promise<LaunchBarber[]> {
  const barbers = await db.barber.findMany({
    where: { active: true },
    orderBy: [{ importsFromAppBarber: "asc" }, { name: "asc" }],
    select: { id: true, name: true, importsFromAppBarber: true },
  });
  return barbers;
}

export async function getLaunchView(db: Db, input: { dayKey: string; barberId?: string }): Promise<LaunchView | null> {
  const barbers = await launchBarbers(db);
  const barber = barbers.find((b) => b.id === input.barberId) ?? barbers[0];
  if (!barber) return null;
  const { start, end } = dayBoundsBR(input.dayKey);
  const inDay = { gte: start, lte: end };

  const [rules, services, pendings, noShows, visits] = await Promise.all([
    activeRuleInputs(db),
    db.service.findMany({ where: { active: true, category: { not: "COMBO" } }, select: { id: true, name: true, defaultPriceCents: true, active: true, sortOrder: true } }),
    db.pendingConfirmation.findMany({
      where: { barberId: barber.id, status: "PENDING", scheduledAt: inDay },
      orderBy: { scheduledAt: "asc" },
      select: { id: true, scheduledAt: true, valueCents: true, notes: true, paymentMethodHint: true },
    }),
    db.pendingConfirmation.findMany({
      where: { barberId: barber.id, status: "NO_SHOW", scheduledAt: inDay },
      orderBy: { scheduledAt: "asc" },
      select: { id: true, scheduledAt: true, valueCents: true },
    }),
    db.appointment.findMany({
      where: { barberId: barber.id, performedAt: inDay, status: "CLOSED" },
      orderBy: { performedAt: "asc" },
      select: {
        id: true,
        performedAt: true,
        performedAtApproximate: true,
        paymentMethod: true,
        payments: PAYMENTS_SELECT,
        totalCents: true,
        feeCents: true,
        netCents: true,
        classification: true,
        subscriptionVisit: true,
        source: true,
        confirmation: { select: { id: true } },
        items: {
          orderBy: { totalCents: "desc" },
          select: {
            serviceId: true,
            productId: true,
            quantity: true,
            totalCents: true,
            unitCostCents: true,
            service: { select: { name: true, category: true } },
            product: { select: { name: true } },
          },
        },
      },
    }),
  ]);

  const summary = summarizeDay(
    visits.map((v) => ({
      barberId: barber.id,
      payments: v.payments,
      totalCents: v.totalCents,
      feeCents: v.feeCents,
      netCents: v.netCents,
      classification: v.classification,
      subscriptionVisit: v.subscriptionVisit,
      items: v.items.map(
        (i): ReportItem => ({
          serviceId: i.serviceId,
          productId: i.productId,
          serviceCategory: i.service ? itemServiceCategory(i.service.category) : null,
          quantity: i.quantity,
          totalCents: i.totalCents,
          unitCostCents: i.unitCostCents,
        }),
      ),
    })),
  );

  const launched: LaunchedRow[] = [
    ...visits.map(
      (v): LaunchedRow => ({
        kind: "visit",
        id: v.id,
        performedAt: v.performedAt,
        approximate: v.performedAtApproximate,
        label: itemsLabel(v.items.map((i) => ({ quantity: i.quantity, name: i.service?.name ?? i.product?.name ?? "?" }))),
        payment: v.subscriptionVisit ? "CLUB" : (v.paymentMethod as PaymentMethodValue),
        totalCents: v.totalCents,
        source: v.source,
        confirmationId: v.confirmation?.id ?? null,
      }),
    ),
    ...noShows.map((n): LaunchedRow => ({ kind: "noShow", id: n.id, scheduledAt: n.scheduledAt, valueCents: n.valueCents })),
  ].sort((a, b) => +(a.kind === "visit" ? a.performedAt : a.scheduledAt) - +(b.kind === "visit" ? b.performedAt : b.scheduledAt));

  return {
    barbers,
    barber,
    summary,
    pending: pendings.map((p) => ({
      id: p.id,
      scheduledAt: p.scheduledAt,
      valueCents: p.valueCents,
      ruleLabel: planConfirmation(p.valueCents, "PIX", rules).ruleLabel,
      suggested: suggestedPayment({ notes: p.notes, paymentMethodHint: p.paymentMethodHint }),
    })),
    options: launchOptions(rules, services),
    launched,
  };
}
