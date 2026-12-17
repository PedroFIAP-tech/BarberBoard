"use client";

// Agenda em grade (visões Dia e Semana). Eixo das horas preso à esquerda, cabeçalho das colunas preso
// em cima; uma coluna por barbeiro (Dia) ou por dia (Semana). "Todos" no Dia: colunas de largura
// mínima com rolagem lateral (nunca espremidas). Indisponível = hachurado com o motivo escrito; linha
// do agora em vermelho. Tocar num horário vazio abre o painel (Novo agendamento · Encaixe agora ·
// Bloquear) com barbeiro e hora preenchidos; o botão + faz o mesmo sem hora. Arrastar remarca
// (grid-drag.tsx): mesmo barbeiro e dia move direto; trocar de barbeiro ou de dia pede confirmação;
// depois, aviso com Desfazer (5 s) e "Avisar no WhatsApp". Atualiza sozinha.

import { DndContext } from "@dnd-kit/core";
import Link from "next/link";
import { Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Avatar } from "@/components/ui-barber/avatar";
import type { DayMoment } from "@/domain/agenda-day";
import { buildGridColumn, emptySlotAt, nowLineMin, type GridColumn, type GridColumnInput } from "@/domain/agenda-grid";
import { needsConfirmation } from "@/domain/agenda-move";
import { fromMinutes, type MinuteRange } from "@/domain/availability";
import { cn } from "@/lib/utils";
import type { AgendaService } from "@/server/agenda";
import { useAgendaPanel } from "./agenda-panel";
import { ANNOUNCEMENTS, blockDrag, DraggableEventBlock, DragGhost, SCREEN_READER_INSTRUCTIONS, useGridDrag } from "./grid-drag";
import { EventBlock } from "./grid-event";
import { bp, PX_PER_MIN, screenPxPerMin } from "./grid-scale";
import { useAutoRefresh } from "./use-auto-refresh";


export type GridColumnProp = {
  key: string;
  dayKey: string;
  /** null = coluna que junta os barbeiros (Semana, Todos). */
  barberId: string | null;
  title: string;
  /** Link do cabeçalho (Semana: abre o Dia). */
  href?: string;
  moment: DayMoment;
  /** O que a coluna desenha. */
  display: GridColumnInput;
  /** Agenda de cada barbeiro da coluna (painel e arrastar). */
  perBarber: Record<string, GridColumnInput>;
  /** Semana: 3 dias no celular, 7 no desktop. */
  show?: "sempre" | "celular" | "desktop";
};

export type GridActor = { role: "BARBER" | "OWNER"; barberId: string | null };

type ColumnView = GridColumnProp & { grid: GridColumn };

const SHOW_CLASS: Record<NonNullable<GridColumnProp["show"]>, string> = { sempre: "", celular: "lg:hidden", desktop: "hidden lg:block" };

export function AgendaGrid({
  columns,
  window: win,
  todayKey,
  actor,
  barbers,
  services,
  defaultBarberId,
  view,
}: {
  columns: GridColumnProp[];
  window: MinuteRange;
  todayKey: string;
  actor: GridActor;
  barbers: { id: string; name: string }[];
  services: AgendaService[];
  defaultBarberId: string;
  view: "dia" | "semana";
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const agenda = useAgendaPanel({ columns, todayKey, barbers, services, defaultBarberId });
  const { setPanel, setToast, saving, commit, firstDay } = agenda;
  const [fabHidden, setFabHidden] = useState(false);
  const views: ColumnView[] = useMemo(() => columns.map((c) => ({ ...c, grid: buildGridColumn(c.display, win) })), [columns, win]);
  const { names } = agenda;
  const height = (win.end - win.start) * PX_PER_MIN;
  // Etiqueta da hora atual no eixo, presa à linha vermelha do agora (só quando o dia de hoje está na grade;
  // na Semana, some junto com a coluna de hoje quando ela some no celular).
  const nowColumn = views.find((c) => nowLineMin(c.moment, win) !== null) ?? null;
  const axisNow = nowColumn ? nowLineMin(nowColumn.moment, win) : null;
  const hours = useMemo(() => {
    const list: number[] = [];
    for (let m = Math.ceil(win.start / 60) * 60; m <= win.end; m += 60) list.push(m);
    return list;
  }, [win]);

  // Abre já no agora (hoje) ou no primeiro atendimento.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const today = columns.find((c) => c.moment.kind === "today" && c.show !== "desktop");
    const first = Math.min(...columns.flatMap((c) => c.display.bookings.map((b) => b.startMin)), win.end);
    const target = today?.moment.kind === "today" ? today.moment.nowMin - 60 : first === win.end ? win.start : first - 30;
    el.scrollTop = Math.max(0, (target - win.start) * screenPxPerMin());
    // Só ao abrir a tela (não a cada atualização automática).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Botão + some ao rolar para baixo e volta ao rolar para cima.
  useEffect(() => {
    const el = scroller.current;
    let lastY = (el?.scrollTop ?? 0) + window.scrollY;
    const onScroll = () => {
      const y = (el?.scrollTop ?? 0) + window.scrollY;
      if (Math.abs(y - lastY) < 6) return;
      setFabHidden(y > lastY);
      lastY = y;
    };
    el?.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el?.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  function onColumnClick(e: React.MouseEvent<HTMLDivElement>, col: ColumnView) {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const minute = win.start + (e.clientY - rect.top) / screenPxPerMin();
    const startMin = emptySlotAt(col.grid, minute, col.moment);
    if (startMin === null) return;
    setPanel({ kind: "vazio", dayKey: col.dayKey, barberId: col.barberId, startMin });
  }

  const { drag, sensors, handlers, guardClick } = useGridDrag({
    columns,
    windowStart: win.start,
    actor,
    onDrop: (move) => {
      const from = { barberId: move.data.row.barberId, dayKey: move.data.dayKey };
      if (needsConfirmation(from, move.to)) setPanel({ kind: "confirmar", move });
      else void commit(move);
    },
    onInvalid: (reason) => setToast({ message: `Não dá para soltar aí: ${reason}` }),
  });
  useAutoRefresh(agenda.busy || drag !== null);

  return (
    <>
      <DndContext sensors={sensors} {...handlers} accessibility={{ announcements: ANNOUNCEMENTS, screenReaderInstructions: { draggable: SCREEN_READER_INSTRUCTIONS } }}>
        <div
          ref={scroller}
          data-agenda-grade
          data-inicio={win.start}
          className="relative isolate h-[calc(100dvh-var(--bottom-nav-h)-1rem)] min-h-96 overflow-auto overscroll-x-contain rounded-md border border-linha bg-fundo"
        >
          <div className="flex min-w-full">
            {/* Eixo das horas: preso à esquerda. O botão + fica sobre ele (nunca cobre um bloco). */}
            <div className="sticky left-0 z-30 w-14 shrink-0 border-r border-linha bg-fundo">
              <div className="sticky top-0 z-10 h-14 border-b border-linha bg-fundo" />
              <div className="relative" style={{ height: bp(height) }}>
                {hours.map((m) => (
                  <span key={m} className={cn("absolute right-2 text-xs text-tinta-2 tabular-nums", m === win.start ? "translate-y-0.5" : "-translate-y-1/2")} style={{ top: bp((m - win.start) * PX_PER_MIN) }}>
                    {m < win.end ? fromMinutes(m) : ""}
                  </span>
                ))}
                {axisNow !== null && nowColumn && (
                  <span
                    data-agora
                    aria-label={`Agora, ${fromMinutes(Math.floor(axisNow))}`}
                    className={cn(
                      "absolute right-1 z-10 -translate-y-1/2 rounded bg-alerta px-1 py-px text-xs leading-4 font-semibold text-branco tabular-nums",
                      SHOW_CLASS[nowColumn.show ?? "sempre"],
                    )}
                    style={{ top: bp((axisNow - win.start) * PX_PER_MIN) }}
                  >
                    {fromMinutes(Math.floor(axisNow))}
                  </span>
                )}
              </div>
            </div>

            {views.map((col) => {
              const now = nowLineMin(col.moment, win);
              return (
                <section
                  key={col.key}
                  aria-label={col.title}
                  className={cn("min-w-0 flex-1 basis-0 border-r border-linha last:border-r-0", view === "dia" ? (columns.length > 1 ? "min-w-36" : "") : col.barberId === null ? "min-w-44" : "min-w-26", SHOW_CLASS[col.show ?? "sempre"])}
                >
                  <header className="sticky top-0 z-20 flex h-14 items-center justify-center gap-2 border-b border-linha bg-fundo px-2">
                    {view === "dia" && col.barberId ? <Avatar name={names[col.barberId]} size="sm" /> : null}
                    {col.href ? (
                      <Link href={col.href} className={cn("flex min-h-11 items-center truncate rounded-md px-1 font-semibold first-letter:uppercase", col.moment.kind === "today" && "underline underline-offset-4")}>
                        {col.title}
                      </Link>
                    ) : (
                      <span className="truncate font-semibold">{col.title}</span>
                    )}
                  </header>

                  <div className="relative cursor-pointer" style={{ height: bp(height) }} onClick={(e) => onColumnClick(e, col)} data-coluna={col.key}>
                    {hours.map((m) => (
                      <span key={m} aria-hidden className="pointer-events-none absolute inset-x-0 h-px bg-linha" style={{ top: bp((m - win.start) * PX_PER_MIN) }} />
                    ))}

                    {col.grid.unavailable.map((band) => {
                      const top = (band.startMin - win.start) * PX_PER_MIN;
                      const h = (band.endMin - band.startMin) * PX_PER_MIN;
                      const label = (
                        <span className="sticky top-16 m-1 inline-block max-w-[calc(100%-0.5rem)] truncate rounded bg-fundo/90 px-1.5 py-0.5 text-xs text-tinta-2">{band.label}</span>
                      );
                      return band.blockId && col.moment.kind !== "past" ? (
                        <button
                          key={`${band.kind}-${band.startMin}`}
                          type="button"
                          onClick={() => setPanel({ kind: "faixa", band, column: col })}
                          aria-label={`${band.label}, ${fromMinutes(band.startMin)} às ${fromMinutes(band.endMin)}`}
                          className="hachurado absolute inset-x-0 block overflow-hidden text-left"
                          style={{ top: bp(top), height: bp(h) }}
                        >
                          {h >= 24 && label}
                        </button>
                      ) : (
                        <div
                          key={`${band.kind}-${band.startMin}`}
                          role="note"
                          aria-label={`${band.label}, ${fromMinutes(band.startMin)} às ${fromMinutes(band.endMin)}`}
                          className="hachurado pointer-events-none absolute inset-x-0 overflow-hidden"
                          style={{ top: bp(top), height: bp(h) }}
                        >
                          {h >= 24 && label}
                        </div>
                      );
                    })}

                    {col.grid.events.map((event) => {
                      const { row } = event;
                      const common = {
                        event,
                        windowStart: win.start,
                        pxPerMin: PX_PER_MIN,
                        moment: col.moment,
                        barberName: col.barberId === null ? (names[row.barberId] ?? null) : null,
                      };
                      if (row.type === "booking" && row.startsAtIso && blockDrag(row, actor).ok) {
                        return (
                          <DraggableEventBlock
                            key={`booking-${row.id}`}
                            {...common}
                            className={saving?.data.row.id === row.id ? "opacity-40" : undefined}
                            onOpen={guardClick(() => setPanel({ kind: "evento", event, column: col, draggable: true }))}
                            data={{ row, dayKey: col.dayKey, startMin: event.startMin, durationMin: row.durationMin }}
                          />
                        );
                      }
                      return (
                        <EventBlock
                          key={`${row.type}-${row.type === "booking" ? row.id : row.comanda.id}`}
                          {...common}
                          onOpen={() => setPanel({ kind: "evento", event, column: col, draggable: false })}
                        />
                      );
                    })}

                    {drag?.target?.columnKey === col.key && (
                      <DragGhost
                        target={drag.target}
                        durationMin={drag.data.durationMin}
                        check={drag.check}
                        windowStart={win.start}
                        pxPerMin={PX_PER_MIN}
                        name={drag.data.row.customerName}
                      />
                    )}
                    {saving?.to.columnKey === col.key && (
                      <DragGhost target={saving.to} durationMin={saving.data.durationMin} check={{ ok: true }} windowStart={win.start} pxPerMin={PX_PER_MIN} name={saving.data.row.customerName} saving />
                    )}

                    {now !== null && (
                      <div aria-hidden className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-alerta" style={{ top: bp((now - win.start) * PX_PER_MIN) }}>
                        <span className="absolute -top-1 -left-1 size-2.5 rounded-full bg-alerta" />
                      </div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      </DndContext>

      <p aria-live="assertive" className="sr-only">
        {drag?.target ? (drag.check?.ok === false ? `Não dá: ${drag.check.reason}` : `${fromMinutes(drag.target.startMin)}${drag.target.barberId !== drag.data.row.barberId ? `, ${names[drag.target.barberId]}` : ""}`) : ""}
      </p>

      <button
        type="button"
        onClick={() => setPanel({ kind: "vazio", dayKey: firstDay, barberId: null, startMin: null })}
        aria-label="Novo: agendamento, encaixe ou bloqueio"
        className={cn(
          "fixed bottom-[calc(var(--bottom-nav-h)+0.75rem)] left-[1.0625rem] z-40 inline-flex size-12 items-center justify-center rounded-full bg-acao text-acao-tinta shadow-lg transition-transform lg:hidden",
          fabHidden && "pointer-events-none translate-y-24",
        )}
      >
        <Plus aria-hidden className="size-6" strokeWidth={2.4} />
      </button>

      {agenda.element}
    </>
  );
}
