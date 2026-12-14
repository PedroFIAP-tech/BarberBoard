// Agenda do dia (puro): junta agendamentos, encaixes (comandas sem agendamento), bloqueios e os
// trechos livres numa lista por horário, separada em Manhã e Tarde, e calcula o topo
// ("2 de 8 atendidos", "já entrou", "previsto") e o cartão "Agora". Tudo em minutos do dia
// (Brasília), como em availability.ts.

import { freeGaps, type MinuteRange } from "./availability";
import type { PaymentMethodValue } from "./payments";

export type BookingStatusValue = "SCHEDULED" | "IN_PROGRESS" | "DONE" | "NO_SHOW" | "CANCELLED";

/** Categoria do serviço (catálogo): na grade, principal e combo têm faixa branca; extra, cinza. */
export type ServiceCategoryValue = "MAIN" | "EXTRA" | "COMBO";

/** Comanda ligada a uma linha da agenda. */
export type AgendaComanda = {
  id: string;
  status: "OPEN" | "CLOSED";
  totalCents: number;
  /** Soma dos pagamentos (0 enquanto aberta e no clube). */
  paidCents: number;
  club: boolean;
  /** Forma do maior pagamento (null sem pagamento). */
  mainMethod: PaymentMethodValue | null;
};

export type AgendaBookingInput = {
  id: string;
  barberId: string;
  startMin: number;
  endMin: number;
  status: BookingStatusValue;
  customerName: string;
  serviceName: string;
  durationMin: number;
  priceCents: number;
  comanda: AgendaComanda | null;
  /** Categoria do serviço agendado (grade). */
  serviceCategory?: ServiceCategoryValue;
  /** WhatsApp do cliente em E.164 (atalho no bloco e "Avisar no WhatsApp"). */
  customerWhatsapp?: string | null;
  /** Início em ISO: o remarcar só grava se ainda for este (tela desatualizada não move). */
  startsAtIso?: string;
};

/** Encaixe sem agendamento: só a comanda. */
export type AgendaWalkInInput = {
  barberId: string;
  startMin: number;
  customerName: string | null;
  serviceName: string | null;
  comanda: AgendaComanda;
  /** Fim estimado (início + duração do serviço), para a altura do bloco na grade. */
  endMin?: number;
  serviceCategory?: ServiceCategoryValue;
};

export type AgendaBlockInput = {
  id: string;
  /** null = barbearia toda. */
  barberId: string | null;
  kind: "BLOCK" | "TIME_OFF";
  startMin: number;
  endMin: number;
  reason: string | null;
};

export type AgendaRow =
  | ({ type: "booking" } & AgendaBookingInput)
  | ({ type: "walkin" } & AgendaWalkInInput)
  | ({ type: "block" } & AgendaBlockInput)
  | { type: "free"; barberId: string; startMin: number; endMin: number };

export type AgendaStats = {
  /** Atendidos: comandas fechadas (de agendamento ou encaixe). */
  attended: number;
  /** Agendamentos que contam (sem cancelados e "não veio") + encaixes. */
  expected: number;
  entrouCents: number;
  /** Já entrou + comandas abertas + agendamentos ainda por atender. */
  previstoCents: number;
};

export type AgendaCurrent = { row: Extract<AgendaRow, { type: "booking" | "walkin" }>; label: "Em atendimento" | "Agora" | "Próximo" };

export type AgendaDay = {
  sections: { title: "Manhã" | "Tarde"; rows: AgendaRow[] }[];
  stats: AgendaStats;
  current: AgendaCurrent | null;
};

export const NOON_MIN = 12 * 60;

/** Momento do dia em relação a hoje: "past" (dia já passou), "future" ou o minuto de agora (hoje). */
export type DayMoment = { kind: "past" } | { kind: "future" } | { kind: "today"; nowMin: number };

const ORDER: Record<AgendaRow["type"], number> = { block: 0, booking: 1, walkin: 2, free: 3 };

const counts = (status: BookingStatusValue) => status !== "CANCELLED" && status !== "NO_SHOW";

/** Ocupa a agenda (mesmos status da EXCLUDE do banco). */
const occupies = (status: BookingStatusValue) => status === "SCHEDULED" || status === "IN_PROGRESS" || status === "DONE";

export function buildAgendaDay(input: {
  bookings: AgendaBookingInput[];
  walkIns: AgendaWalkInInput[];
  blocks: AgendaBlockInput[];
  /** Faixas de trabalho de cada barbeiro mostrado (vazio = não atende neste dia). */
  workRanges: { barberId: string; ranges: MinuteRange[] }[];
  moment: DayMoment;
  /** Passo da agenda (min): trecho livre menor que isso não aparece. */
  stepMin?: number;
}): AgendaDay {
  const { bookings, walkIns, blocks, workRanges, moment, stepMin = 15 } = input;
  const rows: AgendaRow[] = [
    ...bookings.filter((b) => b.status !== "CANCELLED").map((b) => ({ type: "booking" as const, ...b })),
    ...walkIns.map((w) => ({ type: "walkin" as const, ...w })),
    ...blocks.map((b) => ({ type: "block" as const, ...b })),
  ];

  // Trechos livres: só em hoje (a partir de agora) e nos dias futuros.
  if (moment.kind !== "past") {
    for (const { barberId, ranges } of workRanges) {
      const busy: MinuteRange[] = [
        ...bookings.filter((b) => b.barberId === barberId && occupies(b.status)).map((b) => ({ start: b.startMin, end: b.endMin })),
        ...blocks.filter((b) => b.barberId === null || b.barberId === barberId).map((b) => ({ start: b.startMin, end: b.endMin })),
      ];
      // Hoje: o que já passou não está livre (arredondado para o próximo passo, ex.: 13:07 → 13:15).
      if (moment.kind === "today") busy.push({ start: 0, end: Math.min(1440, Math.max(0, Math.ceil(moment.nowMin / stepMin) * stepMin)) });
      for (const gap of freeGaps(ranges, busy)) {
        if (gap.end - gap.start >= stepMin) rows.push({ type: "free", barberId, startMin: gap.start, endMin: gap.end });
      }
    }
  }

  rows.sort((a, b) => a.startMin - b.startMin || ORDER[a.type] - ORDER[b.type]);

  const sections = [
    { title: "Manhã" as const, rows: rows.filter((r) => r.startMin < NOON_MIN) },
    { title: "Tarde" as const, rows: rows.filter((r) => r.startMin >= NOON_MIN) },
  ].filter((s) => s.rows.length > 0);

  return { sections, stats: agendaStats(bookings, walkIns), current: currentRow(rows, moment) };
}

export function agendaStats(bookings: AgendaBookingInput[], walkIns: AgendaWalkInInput[]): AgendaStats {
  let attended = 0;
  let expected = 0;
  let entrouCents = 0;
  let previstoCents = 0;
  const comandaPart = (c: AgendaComanda) => {
    if (c.status === "CLOSED") {
      attended += 1;
      entrouCents += c.paidCents;
      previstoCents += c.paidCents;
    } else previstoCents += c.totalCents;
  };
  for (const b of bookings) {
    if (!counts(b.status)) continue;
    expected += 1;
    if (b.comanda) comandaPart(b.comanda);
    else previstoCents += b.priceCents;
  }
  for (const w of walkIns) {
    expected += 1;
    comandaPart(w.comanda);
  }
  return { attended, expected, entrouCents, previstoCents };
}

/**
 * Cartão "Agora" (só hoje): a comanda aberta mais cedo ("Em atendimento"); senão o agendamento
 * ainda por atender que não terminou ("Agora" se já começou, "Próximo" se ainda vai começar).
 */
function currentRow(rows: AgendaRow[], moment: DayMoment): AgendaCurrent | null {
  if (moment.kind !== "today") return null;
  for (const row of rows) {
    if ((row.type === "booking" || row.type === "walkin") && row.comanda?.status === "OPEN") return { row, label: "Em atendimento" };
  }
  for (const row of rows) {
    if (row.type === "booking" && row.status === "SCHEDULED" && !row.comanda && row.endMin > moment.nowMin) {
      return { row, label: row.startMin <= moment.nowMin ? "Agora" : "Próximo" };
    }
  }
  return null;
}
