"use client";

// Arrastar para remarcar na grade (@dnd-kit/core). Celular: toque longo (~300 ms) e arrastar; mexer o
// dedo antes disso rola a tela normalmente. Desktop: arrastar com o mouse. Teclado: espaço pega, setas
// mudam 15 min (cima/baixo) ou a coluna (lados), espaço solta, Esc cancela.
// A coluna e o minuto de destino saem da posição real na tela (início do bloco + deslocamento), então
// funcionam igual com rolagem automática, toque e teclado. Quem decide se pode é o domain (canMove);
// o servidor confere de novo ao gravar.

import { KeyboardSensor, MouseSensor, TouchSensor, useDraggable, useSensor, useSensors, type Announcements, type DragEndEvent, type DragMoveEvent, type DragStartEvent, type KeyboardCoordinateGetter } from "@dnd-kit/core";
import { useCallback, useRef, useState, type ComponentProps } from "react";
import type { AgendaBookingInput, DayMoment } from "@/domain/agenda-day";
import type { GridColumnInput } from "@/domain/agenda-grid";
import { canDrag, canMove, isSameSlot, snapMinute, type MoveActor, type MoveCheck, type MoveTarget } from "@/domain/agenda-move";
import { fromMinutes } from "@/domain/availability";
import { cn } from "@/lib/utils";
import { EventBlock } from "./grid-event";
import { bp, screenPxPerMin } from "./grid-scale";

export const STEP_MIN = 15;

/** O que cada bloco arrastável leva consigo. */
export type DragData = { row: { type: "booking" } & AgendaBookingInput; dayKey: string; startMin: number; durationMin: number };

export type DropColumn = { key: string; dayKey: string; barberId: string | null; moment: DayMoment; perBarber: Record<string, GridColumnInput> };

export type DragTarget = MoveTarget & { columnKey: string };

export type DragState = { data: DragData; target: DragTarget | null; check: MoveCheck | null };

/** Remarcação pronta para gravar (soltou num lugar válido). */
export type PendingMove = { data: DragData; to: DragTarget };

export const blockDrag = (row: AgendaBookingInput, actor: MoveActor) => canDrag({ barberId: row.barberId, status: row.status, comandaStatus: row.comanda?.status ?? null }, actor);

const columnWidth = () => document.querySelector<HTMLElement>("[data-coluna]")?.getBoundingClientRect().width ?? 150;

/** Setas do teclado andam `x` para os lados e `y` para cima/baixo (px, medidos na hora). */
export function arrowSteps(step: () => { x: number; y: number }): KeyboardCoordinateGetter {
  return (event, { currentCoordinates: c }) => {
    const { x, y } = step();
    if (event.code === "ArrowDown") return { ...c, y: c.y + y };
    if (event.code === "ArrowUp") return { ...c, y: c.y - y };
    if (event.code === "ArrowRight") return { ...c, x: c.x + x };
    if (event.code === "ArrowLeft") return { ...c, x: c.x - x };
    return undefined;
  };
}

/** Grade: 15 min para cima/baixo; uma coluna para os lados. */
const coordinateGetter = arrowSteps(() => ({ x: columnWidth(), y: STEP_MIN * screenPxPerMin() }));

export const SCREEN_READER_INSTRUCTIONS =
  "Para remarcar: espaço pega o agendamento, setas para cima e para baixo mudam 15 minutos, setas para os lados mudam o barbeiro ou o dia, espaço solta e Esc cancela.";

export const ANNOUNCEMENTS: Announcements = {
  onDragStart: () => "Agendamento pego para remarcar.",
  onDragOver: () => undefined,
  onDragEnd: () => "Agendamento solto.",
  onDragCancel: () => "Remarcação cancelada.",
};

/** O domain diz se o agendamento cabe na agenda do barbeiro no dia de destino. */
export function checkDrop(data: DragData, target: MoveTarget, input: GridColumnInput | undefined, moment: DayMoment, actor: MoveActor): MoveCheck {
  if (!input) return { ok: false, reason: "Esse barbeiro não aparece aqui." };
  return canMove({
    booking: { id: data.row.id, barberId: data.row.barberId, dayKey: data.dayKey, startMin: data.startMin, durationMin: data.durationMin, status: data.row.status, comandaStatus: data.row.comanda?.status ?? null },
    target,
    actor,
    day: {
      workRanges: input.workRanges,
      closedLabel: input.closedLabel,
      blocks: input.blocks,
      bookings: input.bookings.map((b) => ({ id: b.id, startMin: b.startMin, endMin: b.endMin, status: b.status, customerName: b.customerName })),
      moment,
    },
  });
}

export function useGridDrag({
  columns,
  windowStart,
  actor,
  onDrop,
  onInvalid,
}: {
  columns: DropColumn[];
  windowStart: number;
  actor: MoveActor;
  onDrop: (move: PendingMove) => void;
  onInvalid: (reason: string) => void;
}) {
  const locate = useCallback(
    (e: DragMoveEvent | DragEndEvent): Omit<DragState, "data"> => {
      const data = e.active.data.current as DragData;
      const initial = e.active.rect.current.initial;
      if (!initial) return { target: null, check: null };
      const top = initial.top + e.delta.y;
      const centerX = initial.left + e.delta.x + initial.width / 2;
      // Coluna visível (a Semana esconde dias por CSS) que está debaixo do centro do bloco.
      for (const col of columns) {
        const el = document.querySelector<HTMLElement>(`[data-coluna="${CSS.escape(col.key)}"]`);
        if (!el || el.offsetParent === null) continue;
        const rect = el.getBoundingClientRect();
        if (centerX < rect.left || centerX >= rect.right) continue;
        const startMin = snapMinute(windowStart + (top - rect.top) / screenPxPerMin(), data.durationMin, STEP_MIN);
        // Coluna que junta os barbeiros (Semana, Todos): o agendamento fica com o mesmo barbeiro.
        const barberId = col.barberId ?? data.row.barberId;
        const target: DragTarget = { columnKey: col.key, barberId, dayKey: col.dayKey, startMin };
        const input = col.perBarber[barberId];
        return { target, check: checkDrop(data, target, input, col.moment, actor) };
      }
      return { target: null, check: null };
    },
    [columns, windowStart, actor],
  );
  return useDrag({ locate, coordinateGetter, onDrop, onInvalid });
}

/** Sensores, estado e fim do arrasto; cada visão diz onde o bloco está (`locate`). */
export function useDrag({ locate, coordinateGetter, onDrop, onInvalid }: {
  locate: (e: DragMoveEvent | DragEndEvent) => Omit<DragState, "data">;
  /** Passo das setas do teclado. */
  coordinateGetter: KeyboardCoordinateGetter;
  onDrop: (move: PendingMove) => void;
  onInvalid: (reason: string) => void;
}) {
  const [drag, setDrag] = useState<DragState | null>(null);
  /** Hora do último fim de arrasto: o clique que vem junto não abre o painel. */
  const endedAt = useRef(0);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
    useSensor(KeyboardSensor, { keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] }, coordinateGetter }),
  );

  const handlers = {
    onDragStart: (e: DragStartEvent) => {
      navigator.vibrate?.(12);
      setDrag({ data: e.active.data.current as DragData, target: null, check: null });
    },
    onDragMove: (e: DragMoveEvent) => {
      const data = e.active.data.current as DragData;
      const next = locate(e);
      setDrag((prev) =>
        prev && prev.target?.columnKey === next.target?.columnKey && prev.target?.startMin === next.target?.startMin && prev.check?.ok === next.check?.ok ? prev : { data, ...next },
      );
    },
    onDragEnd: (e: DragEndEvent) => {
      endedAt.current = Date.now();
      const data = e.active.data.current as DragData;
      const { target, check } = locate(e);
      setDrag(null);
      if (!target || !check) return;
      if (isSameSlot({ barberId: data.row.barberId, dayKey: data.dayKey, startMin: data.startMin }, target)) return;
      if (!check.ok) onInvalid(check.reason);
      else onDrop({ data, to: target });
    },
    onDragCancel: () => {
      endedAt.current = Date.now();
      setDrag(null);
    },
  };

  /** Clique logo depois de soltar não abre o painel. */
  const guardClick = useCallback((fn: () => void) => () => {
    if (Date.now() - endedAt.current < 400) return;
    fn();
  }, []);

  return { drag, sensors, handlers, guardClick };
}

/** Bloco arrastável: o próprio botão do bloco é a alça (toque longo, mouse ou espaço). */
export function DraggableEventBlock({ data, ...props }: ComponentProps<typeof EventBlock> & { data: DragData }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: data.row.id,
    data,
    attributes: { roleDescription: "agendamento arrastável" },
  });
  return <EventBlock {...props} dragHandle={{ ref: setNodeRef, ...listeners, ...attributes }} className={cn(props.className, "cursor-grab", isDragging && "opacity-40")} />;
}

/** Prévia no destino enquanto arrasta (ou salvando): nova hora, ou vermelho com o motivo. */
export function DragGhost({ target, durationMin, check, windowStart, pxPerMin, name, saving = false }: { target: DragTarget; durationMin: number; check: MoveCheck | null; windowStart: number; pxPerMin: number; name: string; saving?: boolean }) {
  const ok = check?.ok !== false;
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-x-0.5 z-30 overflow-hidden rounded-md border-2 border-dashed px-2 py-1 text-[0.8125rem] leading-tight shadow-lg",
        ok ? "border-tinta bg-cartao-alto text-tinta" : "border-alerta bg-alerta-fundo text-tinta",
      )}
      style={{ top: bp((target.startMin - windowStart) * pxPerMin + 1), height: bp(durationMin * pxPerMin - 2) }}
    >
      <p className="font-semibold tabular-nums">
        {fromMinutes(target.startMin)}–{fromMinutes(Math.min(1440, target.startMin + durationMin))}
      </p>
      <p className="truncate">{ok ? (saving ? "Salvando…" : name) : check?.reason}</p>
    </div>
  );
}
