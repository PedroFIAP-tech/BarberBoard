/**
 * Seed extra da fase 6 (área "entrada": tela Clientes). Dados fictícios.
 *
 * O seed base cria as comandas sem cliente. Aqui parte delas ganha um cliente, para a tela Clientes
 * ter última visita, nº de visitas e total:
 * - os 3 últimos clientes só têm comandas de mais de 65 dias atrás ("sumidos há 60+ dias");
 * - 1 cliente fica sem comanda nenhuma ("Ainda não veio");
 * - os outros recebem, em rodízio, 2 de cada 3 comandas dos últimos 60 dias (o resto segue sem
 *   cliente, como quem veio sem cadastro).
 */
import type { Prisma } from "../../src/generated/prisma/client";

const DAY_MS = 86_400_000;

export async function seedEntrada(tx: Prisma.TransactionClient, customers: { id: string }[], today: Date): Promise<void> {
  if (customers.length < 6) return;
  const appointments = await tx.appointment.findMany({
    where: { status: "CLOSED", customerId: null },
    orderBy: [{ performedAt: "asc" }, { externalId: "asc" }],
    select: { id: true, performedAt: true },
  });
  const ageDays = (d: Date) => (today.getTime() - d.getTime()) / DAY_MS;
  const old = appointments.filter((a) => ageDays(a.performedAt) > 65);
  const recent = appointments.filter((a) => ageDays(a.performedAt) <= 60);

  const missing = customers.slice(-3);
  const regular = customers.slice(0, -4); // customers.at(-4) fica sem visita
  const byCustomer = new Map<string, string[]>();
  const give = (customerId: string, appointmentId: string) => byCustomer.set(customerId, [...(byCustomer.get(customerId) ?? []), appointmentId]);

  // Sumidos: 2 a 4 comandas antigas cada.
  missing.forEach((c, i) => old.slice(i * 4, i * 4 + 2 + i).forEach((a) => give(c.id, a.id)));
  // Frequentes: 2 de cada 3 comandas recentes, em rodízio.
  let next = 0;
  recent.forEach((a, i) => {
    if (i % 3 === 2) return;
    give(regular[next++ % regular.length].id, a.id);
  });

  for (const [customerId, ids] of byCustomer) {
    await tx.appointment.updateMany({ where: { id: { in: ids } }, data: { customerId } });
  }
}
