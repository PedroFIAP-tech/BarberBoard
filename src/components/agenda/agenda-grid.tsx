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
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { moveBookingAction } from "@/app/b/agenda/actions";
import { BigActionButton, BigActionLink, pillClass } from "@/components/ui-barber/buttons";
import { Avatar } from "@/components/ui-barber/avatar";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Sheet } from "@/components/ui-barber/sheet";
import { Toast } from "@/components/ui-barber/toast";
import type { DayMoment } from "@/domain/agenda-day";
import { buildGridColumn, emptySlotAt, nowLineMin, type GridColumn, type GridColumnInput, type GridEvent, type UnavailableBand } from "@/domain/agenda-grid";
import { firstName, needsConfirmation, rescheduleMessage, whenLabel } from "@/domain/agenda-move";
import { fromMinutes, type MinuteRange } from "@/domain/availability";
import { waMeLink } from "@/domain/phone";
import { formatDayShortBR } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { AgendaService } from "@/server/agenda";
import { ANNOUNCEMENTS, blockDrag, DraggableEventBlock, DragGhost, SCREEN_READER_INSTRUCTIONS, useGridDrag, type PendingMove } from "./grid-drag";
import { EventBlock, eventName, eventService, eventStatus, eventWhatsapp } from "./grid-event";
import { bp, PX_PER_MIN, screenPxPerMin } from "./grid-scale";
import { BlockForm, NewBookingForm, WalkInNowForm, type QuickFormProps } from "./quick-forms";
import { BookingActions, RemoveBlock, UndoNoShow } from "./row-actions";
import { useAutoRefresh } from "./use-auto-refresh";

/** Evento do desktop (botões da lateral) para abrir o painel sem hora. */
export const AGENDA_ACTION_EVENT = "agenda:acao";
export type AgendaActionKind = "novo" | "encaixe" | "bloquear";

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

type SlotPanel = { kind: "vazio" | AgendaActionKind; dayKey: string; barberId: string | null; startMin: number | null };
type Panel =
  | SlotPanel
  | { kind: "evento"; event: GridEvent; column: ColumnView; draggable: boolean }
  | { kind: "faixa"; band: UnavailableBand; column: ColumnView }
  | { kind: "confirmar"; move: PendingMove };

type ToastState = { message: string; whatsappHref?: string | null; undo?: () => Promise<void> } | null;

const SHOW_CLASS: Record<NonNullable<GridColumnProp["show"]>, string> = { sempre: "", celular: "lg:hidden", desktop: "hidden lg:block" };

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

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
  const [panel, setPanel] = useState<Panel | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [undoing, setUndoing] = useState(false);
  const [fabHidden, setFabHidden] = useState(false);
  /**
   * Remarcação sendo gravada: a prévia fica no destino (e o bloco antigo apagado) até a agenda voltar
   * com os dados novos; a resposta da action chega um pouco antes deles. Vale enquanto `columns` for o
   * mesmo de quando soltou.
   */
  const [savingState, setSaving] = useState<{ move: PendingMove; columns: GridColumnProp[] } | null>(null);
  const saving = savingState && savingState.columns === columns ? savingState.move : null;

  const views: ColumnView[] = useMemo(() => columns.map((c) => ({ ...c, grid: buildGridColumn(c.display, win) })), [columns, win]);
  const names = useMemo(() => Object.fromEntries(barbers.map((b) => [b.id, b.name])), [barbers]);
  const height = (win.end - win.start) * PX_PER_MIN;
  const hours = useMemo(() => {
    const list: number[] = [];
    for (let m = Math.ceil(win.start / 60) * 60; m <= win.end; m += 60) list.push(m);
    return list;
  }, [win]);

  // Agenda de cada barbeiro em cada dia mostrado (painel do horário vazio).
  const inputs = useMemo(() => {
    const map = new Map<string, GridColumnInput>();
    for (const c of columns) for (const [barberId, input] of Object.entries(c.perBarber)) if (!map.has(`${c.dayKey}|${barberId}`)) map.set(`${c.dayKey}|${barberId}`, input);
    return map;
  }, [columns]);
  const momentOf = useCallback((dayKey: string): DayMoment => columns.find((c) => c.dayKey === dayKey)?.moment ?? { kind: "future" }, [columns]);
  const barbersOn = useCallback((dayKey: string) => barbers.filter((b) => inputs.has(`${dayKey}|${b.id}`)), [barbers, inputs]);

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

  // Botões da lateral do desktop.
  const firstDay = (columns.find((c) => c.moment.kind === "today") ?? columns.find((c) => c.moment.kind !== "past") ?? columns[0])?.dayKey ?? todayKey;
  useEffect(() => {
    const onAction = (e: Event) => {
      const kind = (e as CustomEvent<AgendaActionKind>).detail;
      setPanel({ kind, dayKey: firstDay, barberId: null, startMin: null });
    };
    window.addEventListener(AGENDA_ACTION_EVENT, onAction);
    return () => window.removeEventListener(AGENDA_ACTION_EVENT, onAction);
  }, [firstDay]);

  function onColumnClick(e: React.MouseEvent<HTMLDivElement>, col: ColumnView) {
    if (e.target !== e.currentTarget) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const minute = win.start + (e.clientY - rect.top) / screenPxPerMin();
    const startMin = emptySlotAt(col.grid, minute, col.moment);
    if (startMin === null) return;
    setPanel({ kind: "vazio", dayKey: col.dayKey, barberId: col.barberId, startMin });
  }

  const commit = useCallback(
    async (move: PendingMove) => {
      setPanel(null);
      setSaving({ move, columns });
      const { data, to } = move;
      const r = await moveBookingAction({
        bookingId: data.row.id,
        barberId: to.barberId,
        dayKey: to.dayKey,
        startMin: to.startMin,
        expectedStartsAt: data.row.startsAtIso ?? "",
        undo: false,
      });
      if (!r.ok) {
        setSaving(null);
        setToast({ message: r.error });
        return;
      }
      const m = r.moved;
      const otherBarber = m.from.barberId !== m.to.barberId;
      const text = rescheduleMessage({ customerName: m.customerName, shopName: m.shopName, barberName: m.barberName, dayKey: m.to.dayKey, startMin: m.to.startMin, todayKey });
      setToast({
        message: `Remarcado: ${firstName(m.customerName)}, ${whenLabel(m.to.dayKey, m.to.startMin, todayKey)}${otherBarber ? ` com ${m.barberName}` : ""}`,
        whatsappHref: m.customerWhatsapp ? waMeLink(m.customerWhatsapp, text) : null,
        undo: async () => {
          const back = await moveBookingAction({
            bookingId: m.bookingId,
            barberId: m.from.barberId,
            dayKey: m.from.dayKey,
            startMin: m.from.startMin,
            expectedStartsAt: m.to.startsAt,
            undo: true,
          });
          setToast({ message: back.ok ? `Voltou para ${whenLabel(m.from.dayKey, m.from.startMin, todayKey)}` : back.error });
        },
      });
    },
    [todayKey, columns],
  );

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
  useAutoRefresh(panel !== null || undoing || drag !== null || saving !== null);

  const close = useCallback(() => setPanel(null), []);
  const done = useCallback((message: string) => {
    setPanel(null);
    setToast({ message });
  }, []);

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

      <PanelSheet
        panel={panel}
        setPanel={setPanel}
        close={close}
        done={done}
        names={names}
        todayKey={todayKey}
        defaultBarberId={defaultBarberId}
        services={services}
        momentOf={momentOf}
        barbersOn={barbersOn}
        inputs={inputs}
        allBarbers={barbers}
        commit={commit}
      />

      <Toast
        message={toast?.message ?? null}
        onClose={() => setToast(null)}
        durationMs={toast?.undo ? 5000 : undefined}
        undoing={undoing}
        onUndo={
          toast?.undo
            ? async () => {
                setUndoing(true);
                await toast.undo?.();
                setUndoing(false);
              }
            : undefined
        }
      >
        {toast?.whatsappHref && (
          <a href={toast.whatsappHref} target="_blank" rel="noopener noreferrer" className={pillClass("contorno", "px-3 text-sm")}>
            Avisar no WhatsApp
          </a>
        )}
      </Toast>
    </>
  );
}

function PanelSheet({
  panel,
  setPanel,
  close,
  done,
  names,
  todayKey,
  defaultBarberId,
  services,
  momentOf,
  barbersOn,
  inputs,
  allBarbers,
  commit,
}: {
  panel: Panel | null;
  setPanel: (p: Panel | null) => void;
  close: () => void;
  done: (message: string) => void;
  names: Record<string, string>;
  todayKey: string;
  defaultBarberId: string;
  services: AgendaService[];
  momentOf: (dayKey: string) => DayMoment;
  barbersOn: (dayKey: string) => { id: string; name: string }[];
  inputs: Map<string, GridColumnInput>;
  allBarbers: { id: string; name: string }[];
  commit: (move: PendingMove) => void;
}) {
  if (!panel) return null;

  if (panel.kind === "confirmar") {
    const { data, to } = panel.move;
    const fromText = `${capitalize(formatDayShortBR(data.dayKey))}, ${fromMinutes(data.startMin)} com ${names[data.row.barberId]}`;
    const toText = `${capitalize(formatDayShortBR(to.dayKey))}, ${fromMinutes(to.startMin)} com ${names[to.barberId]}`;
    return (
      <Sheet open onClose={close} title="Remarcar?">
        <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
          <dt className="text-tinta-2">Cliente</dt>
          <dd>{data.row.customerName}</dd>
          <dt className="text-tinta-2">De</dt>
          <dd>{fromText}</dd>
          <dt className="text-tinta-2">Para</dt>
          <dd className="font-semibold">{toText}</dd>
        </dl>
        <div className="space-y-2">
          <BigActionButton onClick={() => commit(panel.move)}>Remarcar</BigActionButton>
          <BigActionButton tone="contorno" onClick={close}>
            Cancelar
          </BigActionButton>
        </div>
      </Sheet>
    );
  }

  if (panel.kind === "evento") return <EventSheet panel={panel} close={close} names={names} />;
  if (panel.kind === "faixa") {
    const { band, column } = panel;
    return (
      <Sheet open onClose={close} title={band.label}>
        <p className="mb-4 text-tinta-2">
          {capitalize(formatDayShortBR(column.dayKey))}, {fromMinutes(band.startMin)} às {fromMinutes(band.endMin)}
        </p>
        {band.blockId ? <RemoveBlock id={band.blockId} /> : <p className="text-tinta-2">Folgas e férias ficam em Mais → Horários.</p>}
      </Sheet>
    );
  }

  const { dayKey, startMin } = panel;
  const moment = momentOf(dayKey);
  // Encaixe agora a partir de outro dia (botão +): hoje pode não estar na tela; vale qualquer barbeiro.
  const shown = barbersOn(dayKey);
  const choices = shown.length > 0 ? shown : allBarbers;
  const barberId = panel.barberId ?? (choices.some((b) => b.id === defaultBarberId) ? defaultBarberId : (choices[0]?.id ?? defaultBarberId));
  const where = `${capitalize(formatDayShortBR(dayKey))}${startMin !== null ? `, ${fromMinutes(startMin)}` : ""}${panel.barberId ? ` · ${names[panel.barberId]}` : ""}`;
  const isToday = dayKey === todayKey;
  const formProps: QuickFormProps = {
    dayKey,
    todayKey,
    moment,
    barbers: panel.barberId ? choices.filter((b) => b.id === panel.barberId) : choices,
    barberId,
    startMin,
    inputsFor: (id) => inputs.get(`${dayKey}|${id}`) ?? null,
    services,
    onDone: done,
    onCancel: () => setPanel({ ...panel, kind: "vazio" }),
  };

  if (panel.kind === "novo") {
    return (
      <Sheet open onClose={close} title="Novo agendamento">
        <p className="mb-4 text-tinta-2">{where}</p>
        <NewBookingForm {...formProps} />
      </Sheet>
    );
  }
  if (panel.kind === "encaixe") {
    return (
      <Sheet open onClose={close} title="Encaixe agora">
        <WalkInNowForm {...formProps} dayKey={todayKey} />
      </Sheet>
    );
  }
  if (panel.kind === "bloquear") {
    return (
      <Sheet open onClose={close} title="Bloquear horário">
        {panel.barberId && <p className="mb-4 text-tinta-2">{names[panel.barberId]}</p>}
        <BlockForm {...formProps} />
      </Sheet>
    );
  }

  const canFuture = moment.kind !== "past";
  return (
    <Sheet open onClose={close} title={startMin !== null ? where : "Novo"}>
      <div className="space-y-2">
        {canFuture && services.length > 0 && <BigActionButton onClick={() => setPanel({ ...panel, kind: "novo" })}>Novo agendamento</BigActionButton>}
        {services.length > 0 && (isToday || startMin === null) && (
          <BigActionButton tone="escura" onClick={() => setPanel({ ...panel, kind: "encaixe", dayKey: todayKey })}>
            Encaixe agora
          </BigActionButton>
        )}
        {canFuture && (
          <BigActionButton tone="contorno" onClick={() => setPanel({ ...panel, kind: "bloquear" })}>
            Bloquear
          </BigActionButton>
        )}
        {!canFuture && <p className="text-tinta-2">Esse dia já passou.</p>}
      </div>
    </Sheet>
  );
}

function EventSheet({ panel, close, names }: { panel: { event: GridEvent; column: ColumnView; draggable: boolean }; close: () => void; names: Record<string, string> }) {
  const { event, column, draggable } = panel;
  const { row } = event;
  const name = eventName(row);
  const phone = eventWhatsapp(row);
  const status = eventStatus(row);
  const value = row.comanda ? (row.comanda.status === "CLOSED" ? row.comanda.paidCents : row.comanda.totalCents) : row.type === "booking" ? row.priceCents : 0;
  const scheduled = row.type === "booking" && row.status === "SCHEDULED" && !row.comanda;
  return (
    <Sheet open onClose={close} title={name}>
      <dl className="mb-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
        <dt className="text-tinta-2">Horário</dt>
        <dd>
          {capitalize(formatDayShortBR(column.dayKey))}, {fromMinutes(event.startMin)}–{fromMinutes(event.endMin)}
        </dd>
        <dt className="text-tinta-2">Serviço</dt>
        <dd>{eventService(row)}</dd>
        <dt className="text-tinta-2">Barbeiro</dt>
        <dd>{names[row.barberId]}</dd>
        <dt className="text-tinta-2">Valor</dt>
        <dd>{row.comanda?.club ? "Clube" : <MoneyValue cents={value} />}</dd>
        {status && (
          <>
            <dt className="text-tinta-2">Situação</dt>
            <dd>{status}</dd>
          </>
        )}
      </dl>
      <div className="space-y-3">
        {phone && (
          <a href={waMeLink(phone)} target="_blank" rel="noopener noreferrer" className={pillClass("contorno", "w-full")}>
            Chamar no WhatsApp
          </a>
        )}
        {row.comanda && <BigActionLink href={`/b/comanda/${row.comanda.id}`}>Ver comanda</BigActionLink>}
        {scheduled && column.moment.kind !== "future" && row.type === "booking" && <BookingActions bookingId={row.id} primary canNoShow />}
        {row.type === "booking" && row.status === "NO_SHOW" && column.moment.kind !== "future" && <UndoNoShow bookingId={row.id} />}
        {draggable && <p className="text-sm text-tinta-2">Para remarcar, segure o bloco e arraste para outro horário (no computador, arraste com o mouse).</p>}
      </div>
    </Sheet>
  );
}
