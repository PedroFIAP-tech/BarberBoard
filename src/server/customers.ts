// Clientes (/b/clientes): lista com última visita (comanda fechada mais recente), nº de visitas, quanto
// já gastou e o selo de assinante; filtros (assinantes, sumidos 60+ dias, novos no mês); detalhe com
// as comandas e os agendamentos; editar nome e WhatsApp. Staff (barbeiro ou dono).

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { isMissing, isNewInMonth } from "@/domain/customers";
import { normalizeWhatsApp } from "@/domain/phone";
import { monthKeyOf, toDayKeyBR } from "@/lib/dates";

type Db = PrismaClient | Prisma.TransactionClient;

export class CustomerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CustomerError";
  }
}

const isUniqueViolation = (error: unknown) => (error as { code?: unknown } | null)?.code === "P2002";

export type NewCustomer = { name: string; whatsapp: string | null };

/** WhatsApp digitado → E.164; vazio → null; inválido → erro com mensagem. */
export function parseWhatsApp(input: string | null): string | null {
  if (!input || input.trim() === "") return null;
  const e164 = normalizeWhatsApp(input);
  if (!e164) throw new CustomerError("WhatsApp inválido. Use DDD + número, ex.: (11) 98765-4321.");
  return e164;
}

/** Cliente pelo WhatsApp (se já existe, reaproveita sem mudar o nome) ou um novo, criado pelo barbeiro. */
export async function findOrCreateCustomer(db: Db, data: NewCustomer): Promise<string> {
  const name = data.name.trim();
  if (!name) throw new CustomerError("Informe o nome do cliente.");
  const whatsapp = parseWhatsApp(data.whatsapp);
  if (whatsapp) {
    const existing = await db.customer.findUnique({ where: { whatsapp }, select: { id: true } });
    if (existing) return existing.id;
  }
  return (await db.customer.create({ data: { name, whatsapp, origin: "BARBER" }, select: { id: true } })).id;
}

export type CustomerFilter = "todos" | "assinantes" | "sumidos" | "novos";

export type CustomerListRow = {
  id: string;
  name: string;
  whatsapp: string | null;
  subscriber: boolean;
  lastVisitKey: string | null;
  visitCount: number;
  totalCents: number;
  missing: boolean;
};

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/**
 * Lista para a tela. Os números vêm das comandas FECHADAS do cliente (clube conta como visita, com
 * total 0). Ordem: quem veio por último primeiro; quem nunca veio no fim.
 */
export async function listCustomers(db: Db, opts: { query?: string; filter?: CustomerFilter; todayKey: string; limit?: number }) {
  const { todayKey, filter = "todos", limit = 50 } = opts;
  const [customers, stats] = await Promise.all([
    db.customer.findMany({
      select: { id: true, name: true, whatsapp: true, createdAt: true, subscriptions: { where: { status: "ACTIVE" }, select: { id: true } } },
    }),
    db.appointment.groupBy({
      by: ["customerId"],
      where: { status: "CLOSED", customerId: { not: null } },
      _count: { _all: true },
      _max: { performedAt: true },
      _min: { performedAt: true },
      _sum: { totalCents: true },
    }),
  ]);
  const byCustomer = new Map(stats.map((s) => [s.customerId!, s]));
  const month = monthKeyOf(todayKey);

  const all = customers.map((c) => {
    const s = byCustomer.get(c.id);
    const lastVisitKey = s?._max.performedAt ? toDayKeyBR(s._max.performedAt) : null;
    const firstVisitKey = s?._min.performedAt ? toDayKeyBR(s._min.performedAt) : null;
    return {
      row: {
        id: c.id,
        name: c.name,
        whatsapp: c.whatsapp,
        subscriber: c.subscriptions.length > 0,
        lastVisitKey,
        visitCount: s?._count._all ?? 0,
        totalCents: s?._sum.totalCents ?? 0,
        missing: isMissing(lastVisitKey, todayKey),
      } satisfies CustomerListRow,
      isNew: isNewInMonth({ firstVisitKey, createdKey: toDayKeyBR(c.createdAt) }, month),
    };
  });

  const q = fold(opts.query?.trim() ?? "");
  const digits = (opts.query ?? "").replace(/\D/g, "");
  const matches = all.filter(({ row, isNew }) => {
    if (q && !fold(row.name).includes(q) && !(digits.length >= 3 && row.whatsapp?.includes(digits))) return false;
    if (filter === "assinantes") return row.subscriber;
    if (filter === "sumidos") return row.missing;
    if (filter === "novos") return isNew;
    return true;
  });
  matches.sort((a, b) => (b.row.lastVisitKey ?? "").localeCompare(a.row.lastVisitKey ?? "") || a.row.name.localeCompare(b.row.name, "pt-BR"));

  return {
    total: customers.length,
    missingCount: all.filter((c) => c.row.missing).length,
    count: matches.length,
    rows: matches.slice(0, limit).map((m) => m.row),
    hasMore: matches.length > limit,
  };
}

export type CustomerComanda = {
  id: string;
  performedAt: Date;
  barberName: string;
  totalCents: number;
  club: boolean;
  open: boolean;
  items: string[];
};

export type CustomerBooking = { id: string; startsAt: Date; serviceName: string; barberName: string; status: string };

export async function getCustomerDetail(db: Db, id: string) {
  const customer = await db.customer.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      whatsapp: true,
      createdAt: true,
      subscriptions: { where: { status: "ACTIVE" }, select: { id: true, dueDate: true, plan: { select: { name: true } } } },
    },
  });
  if (!customer) return null;
  const [appointments, bookings, stats] = await Promise.all([
    db.appointment.findMany({
      where: { customerId: id },
      orderBy: { performedAt: "desc" },
      take: 20,
      select: {
        id: true,
        performedAt: true,
        totalCents: true,
        subscriptionVisit: true,
        status: true,
        barber: { select: { name: true } },
        menuService: { select: { name: true } },
        items: { select: { quantity: true, service: { select: { name: true } }, product: { select: { name: true } } } },
      },
    }),
    db.booking.findMany({
      where: { customerId: id },
      orderBy: { startsAt: "desc" },
      take: 10,
      select: { id: true, startsAt: true, status: true, service: { select: { name: true } }, barber: { select: { name: true } } },
    }),
    db.appointment.aggregate({ where: { customerId: id, status: "CLOSED" }, _count: { _all: true }, _sum: { totalCents: true }, _max: { performedAt: true } }),
  ]);
  return {
    ...customer,
    subscription: customer.subscriptions[0] ?? null,
    visitCount: stats._count._all,
    totalCents: stats._sum.totalCents ?? 0,
    lastVisitAt: stats._max.performedAt,
    comandas: appointments.map(
      (a): CustomerComanda => ({
        id: a.id,
        performedAt: a.performedAt,
        barberName: a.barber.name,
        totalCents: a.totalCents,
        club: a.subscriptionVisit,
        open: a.status === "OPEN",
        // O que foi agendado (combo) quando houver; senão os itens.
        items: a.menuService
          ? [a.menuService.name]
          : a.items.map((i) => `${i.quantity > 1 ? `${i.quantity}x ` : ""}${i.service?.name ?? i.product?.name ?? "?"}`),
      }),
    ),
    bookings: bookings.map((b): CustomerBooking => ({ id: b.id, startsAt: b.startsAt, serviceName: b.service.name, barberName: b.barber.name, status: b.status })),
  };
}

export async function updateCustomer(db: Db, id: string, data: NewCustomer): Promise<void> {
  const name = data.name.trim();
  if (!name) throw new CustomerError("Informe o nome do cliente.");
  const whatsapp = parseWhatsApp(data.whatsapp);
  try {
    const { count } = await db.customer.updateMany({ where: { id }, data: { name, whatsapp } });
    if (count === 0) throw new CustomerError("Cliente não encontrado.");
  } catch (error) {
    if (isUniqueViolation(error)) throw new CustomerError("Esse WhatsApp já é de outro cliente.");
    throw error;
  }
}
