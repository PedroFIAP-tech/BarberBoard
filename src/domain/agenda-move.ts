// Arrastar para remarcar (puro): diz se um agendamento pode ir para outro horário/barbeiro/dia e,
// se não pode, o motivo em pt-BR (aparece no bloco vermelho durante o arrasto e no erro do servidor).
// O servidor chama a mesma função antes de gravar; a EXCLUDE do banco é a garantia final.

import type { AgendaBlockInput, BookingStatusValue, DayMoment } from "./agenda-day";
import { blockLabel } from "./agenda-grid";
import { fromMinutes, type MinuteRange } from "./availability";
import { shiftDayKey, weekdayOfDayKey } from "@/lib/dates";

export type MoveActor = { role: "BARBER" | "OWNER"; barberId: string | null };

export type MovableBooking = {
  id: string;
  barberId: string;
  dayKey: string;
  startMin: number;
  durationMin: number;
  status: BookingStatusValue;
  /** Situação da comanda ligada (null sem comanda). */
  comandaStatus: "OPEN" | "CLOSED" | null;
};

export type MoveTarget = { barberId: string; dayKey: string; startMin: number };

/** Agenda do barbeiro de destino no dia de destino. */
export type MoveDayContext = {
  workRanges: MinuteRange[];
  closedLabel: string;
  blocks: Pick<AgendaBlockInput, "kind" | "reason" | "barberId" | "startMin" | "endMin">[];
  /** Agendamentos do barbeiro no dia (o próprio agendamento é ignorado pelo id). */
  bookings: { id: string; startMin: number; endMin: number; status: BookingStatusValue; customerName: string }[];
  moment: DayMoment;
};

export type MoveCheck = { ok: true } | { ok: false; reason: string };

const OCCUPIES: BookingStatusValue[] = ["SCHEDULED", "IN_PROGRESS", "DONE"];

/** Pode pegar o bloco para arrastar? (sem olhar o destino). */
export function canDrag(booking: Pick<MovableBooking, "barberId" | "status" | "comandaStatus">, actor: MoveActor): MoveCheck {
  if (booking.comandaStatus === "CLOSED") return { ok: false, reason: "Comanda finalizada: não dá para remarcar." };
  if (booking.comandaStatus === "OPEN" || booking.status === "IN_PROGRESS") return { ok: false, reason: "Atendimento em andamento: não dá para remarcar." };
  if (booking.status === "NO_SHOW") return { ok: false, reason: "Marcado como não veio: desfaça antes de remarcar." };
  if (booking.status !== "SCHEDULED") return { ok: false, reason: "Só agendamento marcado pode ser remarcado." };
  if (actor.role !== "OWNER" && booking.barberId !== actor.barberId) return { ok: false, reason: "Só o dono move agendamento de outro barbeiro." };
  return { ok: true };
}

export function canMove(input: { booking: MovableBooking; target: MoveTarget; actor: MoveActor; day: MoveDayContext; stepMin?: number }): MoveCheck {
  const { booking, target, actor, day } = input;
  const stepMin = input.stepMin ?? 15;
  const drag = canDrag(booking, actor);
  if (!drag.ok) return drag;

  const start = target.startMin;
  const end = start + booking.durationMin;
  if (!Number.isInteger(start) || start % stepMin !== 0) return { ok: false, reason: `Use horários de ${stepMin} em ${stepMin} min.` };
  if (start < 0 || end > 1440) return { ok: false, reason: "Fora do expediente." };
  if (day.moment.kind === "past" || (day.moment.kind === "today" && start < day.moment.nowMin)) return { ok: false, reason: "Esse horário já passou." };

  if (day.workRanges.length === 0) return { ok: false, reason: `${day.closedLabel}.` };
  if (!day.workRanges.some((r) => r.start <= start && end <= r.end)) return { ok: false, reason: "Fora do expediente." };

  const hits = (s: number, e: number) => s < end && e > start;
  const block = day.blocks.find((b) => hits(b.startMin, b.endMin));
  if (block) return { ok: false, reason: `${blockLabel(block)}.` };

  const clash = day.bookings.find((b) => b.id !== booking.id && OCCUPIES.includes(b.status) && hits(b.startMin, b.endMin));
  if (clash) return { ok: false, reason: `Choca com ${firstName(clash.customerName)} (${fromMinutes(clash.startMin)}–${fromMinutes(clash.endMin)}).` };

  return { ok: true };
}

/** Soltou no mesmo lugar: nada a fazer. */
export const isSameSlot = (booking: Pick<MovableBooking, "barberId" | "dayKey" | "startMin">, target: MoveTarget) =>
  booking.barberId === target.barberId && booking.dayKey === target.dayKey && booking.startMin === target.startMin;

/** Confirmação só quando troca de barbeiro ou de dia; no mesmo dia e barbeiro move direto (com Desfazer). */
export const needsConfirmation = (booking: Pick<MovableBooking, "barberId" | "dayKey">, target: MoveTarget) =>
  booking.barberId !== target.barberId || booking.dayKey !== target.dayKey;

/** Ponto do arrasto (minuto do dia, já com o deslocamento) → início no passo, dentro do dia. */
export function snapMinute(minute: number, durationMin: number, stepMin = 15): number {
  const snapped = Math.round(minute / stepMin) * stepMin;
  return Math.min(Math.max(0, snapped), Math.floor((1440 - durationMin) / stepMin) * stepMin);
}

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name.trim();

const WEEKDAY_SHORT = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "hoje 14:30", "amanhã 14:30", "qui 14:30" (até 6 dias) ou "qui 24/12 14:30". */
export function whenLabel(dayKey: string, startMin: number, todayKey: string): string {
  const time = fromMinutes(startMin);
  if (dayKey === todayKey) return `hoje ${time}`;
  if (dayKey === shiftDayKey(todayKey, 1)) return `amanhã ${time}`;
  const weekday = WEEKDAY_SHORT[weekdayOfDayKey(dayKey)];
  const soon = dayKey > todayKey && dayKey <= shiftDayKey(todayKey, 6);
  if (soon) return `${weekday} ${time}`;
  const [, m, d] = dayKey.split("-");
  return `${weekday} ${d}/${m} ${time}`;
}

/** Mensagem pronta do "Avisar no WhatsApp" depois de remarcar (o barbeiro é quem envia). */
export function rescheduleMessage(input: { customerName: string; shopName: string; barberName: string; dayKey: string; startMin: number; todayKey: string }): string {
  return `Oi ${firstName(input.customerName)}, seu horário na ${input.shopName} mudou para ${whenLabel(input.dayKey, input.startMin, input.todayKey)} com o ${input.barberName}. Qualquer coisa me chama!`;
}
