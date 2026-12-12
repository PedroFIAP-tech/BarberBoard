// Seed extra da visão do cliente (fase 3): o cliente fictício do DevAuth ganha 2 agendamentos
// anteriores (atendidos) e 1 próximo, para /meus-horarios ter o que mostrar. Só dados fictícios.
// Os horários ficam fora dos dias 0 a 3 (onde o seed principal monta a agenda), sem sobreposição.

import type { Prisma } from "../../src/generated/prisma/client";
import { instantFromDayAndTime, shiftDayKey, weekdayOfDayKey } from "../../src/lib/dates";

const WORK_WEEKDAYS = [2, 3, 4, 5, 6];

/** Primeiro dia de atendimento a partir de `from`, andando `step` dias (1 ou -1). */
function workDayFrom(from: string, step: 1 | -1): string {
  let key = from;
  while (!WORK_WEEKDAYS.includes(weekdayOfDayKey(key))) key = shiftDayKey(key, step);
  return key;
}

export async function seedClienteExtra(
  tx: Prisma.TransactionClient,
  { customerId, barberIds, todayKey }: { customerId: string; barberIds: [string, string]; todayKey: string },
) {
  const services = await tx.service.findMany({ where: { name: { in: ["Corte", "Corte e barba"] } } });
  const corte = services.find((s) => s.name === "Corte")!;
  const combo = services.find((s) => s.name === "Corte e barba") ?? corte;
  const rows: Prisma.BookingCreateManyInput[] = [
    { day: workDayFrom(shiftDayKey(todayKey, -10), -1), time: "10:00", service: corte, barberId: barberIds[0], status: "DONE" as const },
    { day: workDayFrom(shiftDayKey(todayKey, -24), -1), time: "15:00", service: combo, barberId: barberIds[1], status: "DONE" as const },
    { day: workDayFrom(shiftDayKey(todayKey, 5), 1), time: "15:00", service: corte, barberId: barberIds[0], status: "SCHEDULED" as const },
  ].map(({ day, time, service, barberId, status }) => {
    const startsAt = instantFromDayAndTime(day, time)!;
    const durationMin = service.durationMin ?? 45;
    return {
      customerId,
      barberId,
      serviceId: service.id,
      startsAt,
      endsAt: new Date(startsAt.getTime() + durationMin * 60_000),
      priceCents: service.defaultPriceCents,
      durationMin,
      status,
      origin: "CLIENT_APP" as const,
    };
  });
  await tx.booking.createMany({ data: rows });
}
