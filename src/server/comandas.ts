// Lista de comandas do dia (/b/comandas) e o selo de abertas da navegação. Só lê o banco; filtros,
// origem e totais ficam em domain/comandas-list.ts.

import type { PrismaClient } from "@/generated/prisma/client";
import { comandaOrigin, type ComandaListRow } from "@/domain/comandas-list";
import { dayBoundsBR } from "@/lib/dates";

/** Comanda do app = nasceu de um agendamento ou de um serviço do cardápio (o histórico importado fica no Caixa). */
const APP_COMANDA = { OR: [{ bookingId: { not: null } }, { menuServiceId: { not: null } }] };

export type ComandasDay = {
  rows: ComandaListRow[];
  /** Comandas ainda abertas de dias anteriores (dos mesmos barbeiros). */
  openBefore: number;
};

export async function listComandas(db: PrismaClient, input: { dayKey: string; barberIds: string[] }): Promise<ComandasDay> {
  const { start, end } = dayBoundsBR(input.dayKey);
  const barber = { barberId: { in: input.barberIds } };
  const [comandas, noShows, openBefore] = await Promise.all([
    db.appointment.findMany({
      where: { ...APP_COMANDA, ...barber, performedAt: { gte: start, lte: end } },
      select: {
        id: true,
        status: true,
        performedAt: true,
        totalCents: true,
        subscriptionVisit: true,
        barberId: true,
        barber: { select: { name: true } },
        customer: { select: { name: true } },
        menuService: { select: { name: true } },
        booking: { select: { origin: true, startsAt: true } },
        items: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { product: { select: { name: true } }, service: { select: { name: true } } } },
        payments: { orderBy: { amountCents: "desc" }, select: { method: true } },
      },
    }),
    db.booking.findMany({
      where: { ...barber, status: "NO_SHOW", startsAt: { gte: start, lte: end } },
      select: {
        id: true,
        startsAt: true,
        priceCents: true,
        origin: true,
        barberId: true,
        barber: { select: { name: true } },
        customer: { select: { name: true } },
        service: { select: { name: true } },
      },
    }),
    db.appointment.count({ where: { ...APP_COMANDA, ...barber, status: "OPEN", performedAt: { lt: start } } }),
  ]);

  const rows: ComandaListRow[] = [
    ...comandas.map((c): ComandaListRow => {
      const items = c.items.map((i) => i.product?.name ?? i.service?.name ?? "?");
      return {
        id: c.id,
        status: c.status === "OPEN" ? "aberta" : "finalizada",
        startsAt: c.booking?.startsAt ?? c.performedAt,
        customerName: c.customer?.name ?? null,
        barberId: c.barberId,
        barberName: c.barber.name,
        items: items.length > 0 ? items : c.menuService ? [c.menuService.name] : [],
        totalCents: c.totalCents,
        origin: comandaOrigin(c.booking?.origin ?? null),
        club: c.subscriptionVisit,
        payments: [...new Set(c.payments.map((p) => p.method))],
      };
    }),
    ...noShows.map(
      (b): ComandaListRow => ({
        id: b.id,
        status: "nao-veio",
        startsAt: b.startsAt,
        customerName: b.customer.name,
        barberId: b.barberId,
        barberName: b.barber.name,
        items: [b.service.name],
        totalCents: b.priceCents,
        origin: comandaOrigin(b.origin),
        club: false,
        payments: [],
      }),
    ),
  ];
  return { rows, openBefore };
}

/** Selo da aba Comandas: comandas do app abertas (de qualquer dia) dos barbeiros dados. */
export async function openComandasCount(db: PrismaClient, input: { barberIds: string[] | null }): Promise<number> {
  return db.appointment.count({
    where: { ...APP_COMANDA, status: "OPEN", ...(input.barberIds ? { barberId: { in: input.barberIds } } : {}) },
  });
}
