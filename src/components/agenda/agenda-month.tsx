"use client";

// Agenda → Mês no desktop (>= 1024 px): calendário de 7 colunas com até 3 atendimentos por dia. Tocar no
// atendimento abre o mesmo painel da visão Dia; tocar no vazio do dia (ou no +) abre Novo agendamento ·
// Encaixe agora · Bloquear naquele dia; arrastar para outro dia remarca na mesma hora, com as mesmas
// regras, confirmação e Desfazer da grade. No celular o Mês continua o calendário com a lotação.

import { DndContext, useDraggable, type DragEndEvent, type DragMoveEvent } from "@dnd-kit/core";
import { Check, Plus } from "lucide-react";
import Link from "next/link";
import { useCallback, useMemo } from "react";
import { Avatar } from "@/components/ui-barber/avatar";
import { PAYMENT_STYLE } from "@/components/ui-barber/payment-style";
import { dayChips, closedReason } from "@/domain/agenda-month";
import type { GridEvent, GridEventRow } from "@/domain/agenda-grid";
import { needsConfirmation } from "@/domain/agenda-move";
import { fromMinutes } from "@/domain/availability";
import { WEEKDAY_LONG, WEEKDAY_SHORT } from "@/domain/booking-rules";
import { formatDayShortBR } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { AgendaService } from "@/server/agenda";
import type { GridActor } from "./agenda-grid";
import { useAgendaPanel, type AgendaDayData } from "./agenda-panel";
import { agendaHref } from "./agenda-url";
import { ANNOUNCEMENTS, arrowSteps, blockDrag, checkDrop, useDrag, type DragData, type DragState } from "./grid-drag";
import { eventName, eventService, eventStatus } from "./grid-event";
import { useAutoRefresh } from "./use-auto-refresh";

export type MonthDayProp = AgendaDayData & { inMonth: boolean };

const cells = () => document.querySelectorAll<HTMLElement>("[data-dia-mes]");
const keyboardSteps = arrowSteps(() => {
  const rect = cells()[0]?.getBoundingClientRect();
  return { x: rect?.width ?? 150, y: rect?.height ?? 200 };
});

const INSTRUCTIONS = "Para remarcar: espaço pega o agendamento, setas para os lados mudam o dia, para cima e para baixo mudam a semana, espaço solta e Esc cancela.";

export function AgendaMonth({
  days,
  todayKey,
  actor,
  barbers,
  services,
  defaultBarberId,
  barbeiro,
}: {
  days: MonthDayProp[];
  todayKey: string;
  actor: GridActor;
  barbers: { id: string; name: string }[];
  services: AgendaService[];
  defaultBarberId: string;
  /** Filtro da tela (id ou "todos"), para os links do dia. */
  barbeiro: string;
}) {
  const agenda = useAgendaPanel({ columns: days, todayKey, barbers, services, defaultBarberId });
  const { setPanel, setToast, saving, commit, names } = agenda;
  const views = useMemo(
    () => days.map((d) => ({ ...d, ...dayChips(Object.values(d.perBarber)), closed: closedReason(Object.values(d.perBarber)) })),
    [days],
  );

  const locate = useCallback(
    (e: DragMoveEvent | DragEndEvent): Omit<DragState, "data"> => {
      const data = e.active.data.current as DragData;
      const initial = e.active.rect.current.initial;
      if (!initial) return { target: null, check: null };
      const x = initial.left + e.delta.x + initial.width / 2;
      const y = initial.top + e.delta.y + initial.height / 2;
      // O dia que está debaixo do centro do atendimento; a hora e o barbeiro continuam os mesmos.
      for (const el of cells()) {
        const r = el.getBoundingClientRect();
        if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) continue;
        const day = days.find((d) => d.dayKey === el.dataset.diaMes);
        if (!day) break;
        const target = { columnKey: day.dayKey, dayKey: day.dayKey, barberId: data.row.barberId, startMin: data.startMin };
        return { target, check: checkDrop(data, target, day.perBarber[data.row.barberId], day.moment, actor) };
      }
      return { target: null, check: null };
    },
    [days, actor],
  );

  const { drag, sensors, handlers, guardClick } = useDrag({
    locate,
    coordinateGetter: keyboardSteps,
    onDrop: (move) => {
      if (needsConfirmation({ barberId: move.data.row.barberId, dayKey: move.data.dayKey }, move.to)) setPanel({ kind: "confirmar", move });
      else void commit(move);
    },
    onInvalid: (reason) => setToast({ message: `Não dá para soltar aí: ${reason}` }),
  });
  useAutoRefresh(agenda.busy || drag !== null);

  /** A prévia só aparece quando sai do dia de origem. */
  const over = drag?.target && drag.target.dayKey !== drag.data.dayKey ? drag.target.dayKey : null;
  const openDay = (dayKey: string) => setPanel({ kind: "vazio", dayKey, barberId: barbers.some((b) => b.id === barbeiro) ? barbeiro : null, startMin: null, fromDay: true });

  return (
    <>
      <DndContext sensors={sensors} {...handlers} accessibility={{ announcements: ANNOUNCEMENTS, screenReaderInstructions: { draggable: INSTRUCTIONS } }}>
        <div className="overflow-hidden rounded-md border border-linha">
          <div aria-hidden className="grid grid-cols-7 border-b border-linha bg-cartao">
            {WEEKDAY_SHORT.map((w, i) => (
              <span key={w} className="py-2 text-center text-sm font-semibold text-tinta-2">
                <span className="xl:hidden">{w}</span>
                <span className="hidden xl:inline">{WEEKDAY_LONG[i]}</span>
              </span>
            ))}
          </div>
          <ul aria-label="Dias do mês" className="grid auto-rows-fr grid-cols-7 gap-px bg-linha">
            {views.map((d) => {
              const past = d.moment.kind === "past";
              const label = formatDayShortBR(d.dayKey);
              const dayLink = agendaHref({ dia: d.dayKey, barbeiro, visao: "dia" });
              const isToday = d.dayKey === todayKey;
              return (
                <li
                  key={d.dayKey}
                  data-dia-mes={d.dayKey}
                  onClick={past ? undefined : (e) => {
                    if (!(e.target as HTMLElement).closest("a, button")) guardClick(() => openDay(d.dayKey))();
                  }}
                  className={cn("group relative flex min-h-40 min-w-0 flex-col p-1", d.closed ? "hachurado" : "bg-fundo", !past && "cursor-pointer")}
                >
                  <div className="flex h-9 items-center gap-1">
                    <Link
                      href={dayLink}
                      aria-label={`${isToday ? "Hoje, " : ""}${label}${d.closed ? `: ${d.closed}` : ""}. Abrir o dia`}
                      aria-current={isToday ? "date" : undefined}
                      className={cn(
                        "relative inline-flex size-8 shrink-0 items-center justify-center rounded-full font-semibold tabular-nums after:absolute after:-inset-1.5 after:content-['']",
                        isToday ? "bg-acao text-acao-tinta" : "hover:bg-tinta/10",
                        !d.inMonth && !isToday && "text-tinta-2 opacity-55",
                      )}
                    >
                      {Number(d.dayKey.slice(8))}
                    </Link>
                    {!past && (
                      <button
                        type="button"
                        onClick={guardClick(() => openDay(d.dayKey))}
                        aria-label={`Novo em ${label}`}
                        className="relative ml-auto inline-flex size-8 shrink-0 items-center justify-center rounded-full opacity-0 group-hover:opacity-100 after:absolute after:-inset-1.5 after:content-[''] hover:bg-tinta/10 focus-visible:opacity-100"
                      >
                        <Plus aria-hidden className="size-4" />
                      </button>
                    )}
                  </div>
                  {d.closed && <p className={cn("mb-1 self-start rounded bg-fundo/90 px-1.5 text-xs text-tinta-2", !d.inMonth && "opacity-55")}>{d.closed}</p>}
                  <ul aria-label={`Atendimentos de ${label}`} className={cn("space-y-1", !d.inMonth && "opacity-45")}>
                    {d.chips.map((event) => {
                      const { row } = event;
                      const draggable = row.type === "booking" && !!row.startsAtIso && blockDrag(row, actor).ok;
                      const open = guardClick(() => setPanel({ kind: "evento", event, column: d, draggable }));
                      const barberName = names[row.barberId] ?? "";
                      return (
                        <li key={row.type === "booking" ? row.id : row.comanda.id}>
                          {draggable && row.type === "booking" ? (
                            <DraggableChip
                              event={event}
                              barberName={barberName}
                              onOpen={open}
                              moving={saving?.data.row.id === row.id}
                              data={{ row, dayKey: d.dayKey, startMin: event.startMin, durationMin: row.durationMin }}
                            />
                          ) : (
                            <Chip event={event} barberName={barberName} onOpen={open} />
                          )}
                        </li>
                      );
                    })}
                  </ul>
                  {d.more > 0 && (
                    <Link href={dayLink} aria-label={`Ver mais ${d.more} em ${label}`} className={cn("mt-1 flex min-h-10 items-center justify-center rounded-md text-sm font-semibold underline underline-offset-4 hover:bg-tinta/10", !d.inMonth && "opacity-55")}>
                      Ver mais (+{d.more})
                    </Link>
                  )}
                  {drag && over === d.dayKey && <Preview data={drag.data} reason={drag.check?.ok === false ? drag.check.reason : null} />}
                  {saving?.to.dayKey === d.dayKey && <Preview data={saving.data} reason={null} saving />}
                </li>
              );
            })}
          </ul>
        </div>
      </DndContext>

      <p aria-live="assertive" className="sr-only">
        {over && drag ? (drag.check?.ok === false ? `Não dá: ${drag.check.reason}` : `${formatDayShortBR(over)}, ${fromMinutes(drag.data.startMin)}`) : ""}
      </p>
      {agenda.element}
    </>
  );
}

/**
 * Cor pelo estado: marcado = cartão com filete claro; em atendimento = branco cheio; finalizado = cartão
 * neutro com a faixa lateral na cor da forma de pagamento e o visto ao lado da hora (a forma está escrita
 * no rótulo e no painel); não veio = riscado e apagado.
 */
function chipStyle(row: GridEventRow): string {
  if (row.type === "booking" && row.status === "NO_SHOW") return "border-linha bg-cartao text-tinta-2";
  if (row.comanda?.status === "CLOSED") {
    const key = row.comanda.club ? "CLUB" : row.comanda.mainMethod;
    return cn("border-linha bg-cartao text-tinta border-l-4", key ? PAYMENT_STYLE[key].edge : "border-l-contorno");
  }
  if (row.comanda?.status === "OPEN") return "border-transparent bg-branco text-acao-tinta";
  return cn("border-linha bg-cartao-alto text-tinta border-l-4", row.serviceCategory === "EXTRA" ? "border-l-tinta-2" : "border-l-branco");
}

function Chip({ event, barberName, onOpen, dragHandle, className }: { event: GridEvent; barberName: string; onOpen: () => void; dragHandle?: Record<string, unknown>; className?: string }) {
  const { row } = event;
  const name = eventName(row);
  const status = eventStatus(row);
  const time = fromMinutes(event.startMin);
  const noShow = row.type === "booking" && row.status === "NO_SHOW";
  const working = row.comanda?.status === "OPEN";
  const text = `${time}, ${name}, ${eventService(row)}, ${barberName}${status ? `, ${status}` : ""}`;
  return (
    <button
      type="button"
      {...dragHandle}
      onClick={onOpen}
      data-evento={row.type === "booking" ? row.id : row.comanda.id}
      aria-label={text}
      title={text}
      className={cn("block min-h-10 w-full touch-manipulation rounded-md border px-1.5 py-1 text-left text-[0.8125rem] leading-tight hover:brightness-110", chipStyle(row), className)}
    >
      <span className="flex items-center gap-1">
        <Avatar raised size="xs" name={barberName} />
        <span className={cn("min-w-0 flex-1 truncate font-semibold", noShow && "line-through")}>{name}</span>
      </span>
      <span className={cn("mt-0.5 flex items-baseline gap-1", noShow && "line-through")}>
        <span className="min-w-0 flex-1 truncate text-xs">{working ? "Em atendimento" : eventService(row)}</span>
        {row.comanda?.status === "CLOSED" && <Check aria-hidden strokeWidth={2.6} className="size-3.5 shrink-0 self-center" />}
        <span className="shrink-0 font-semibold tabular-nums">{time}</span>
      </span>
    </button>
  );
}

function DraggableChip({ data, moving, ...props }: { event: GridEvent; barberName: string; onOpen: () => void; data: DragData; moving: boolean }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: data.row.id, data, attributes: { roleDescription: "agendamento arrastável" } });
  return <Chip {...props} dragHandle={{ ref: setNodeRef, ...listeners, ...attributes }} className={cn("cursor-grab", (isDragging || moving) && "opacity-40")} />;
}

/** No dia de destino enquanto arrasta (ou salvando): a hora mantida, ou vermelho com o motivo. */
function Preview({ data, reason, saving = false }: { data: DragData; reason: string | null; saving?: boolean }) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-1 z-10 flex flex-col justify-center rounded-md border-2 border-dashed p-2 text-sm leading-tight shadow-lg", reason ? "border-alerta bg-alerta-fundo" : "border-tinta bg-cartao-alto")}
    >
      <p className="font-semibold tabular-nums">{fromMinutes(data.startMin)}</p>
      <p className="truncate">{data.row.customerName}</p>
      {(reason || saving) && <p className="mt-1">{reason ?? "Salvando…"}</p>}
    </div>
  );
}
