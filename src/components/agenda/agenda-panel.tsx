"use client";

// O que a grade (Dia e Semana) e o Mês do desktop têm em comum: o painel (detalhes do atendimento, Novo
// agendamento, Encaixe agora, Bloquear, confirmar o remarcar), gravar a remarcação com Desfazer e
// "Avisar no WhatsApp", e o aviso. Cada visão só desenha os atendimentos e chama setPanel/commit.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { moveBookingAction } from "@/app/b/agenda/actions";
import { BigActionButton, BigActionLink, pillClass } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Sheet } from "@/components/ui-barber/sheet";
import { Toast } from "@/components/ui-barber/toast";
import type { DayMoment } from "@/domain/agenda-day";
import type { GridColumnInput, GridEvent, UnavailableBand } from "@/domain/agenda-grid";
import { firstName, rescheduleMessage, whenLabel } from "@/domain/agenda-move";
import { fromMinutes } from "@/domain/availability";
import { waMeLink } from "@/domain/phone";
import { formatDayShortBR } from "@/lib/dates";
import type { AgendaService } from "@/server/agenda";
import type { PendingMove } from "./grid-drag";
import { eventName, eventService, eventStatus, eventWhatsapp } from "./grid-event";
import { BlockForm, NewBookingForm, WalkInNowForm, type QuickFormProps } from "./quick-forms";
import { BookingActions, RemoveBlock, UndoNoShow } from "./row-actions";

/** Evento do desktop (botões da lateral) para abrir o painel sem hora. */
export const AGENDA_ACTION_EVENT = "agenda:acao";
export type AgendaActionKind = "novo" | "encaixe" | "bloquear";

export type PanelDay = { dayKey: string; moment: DayMoment };
/** Um dia mostrado, com a agenda de cada barbeiro. */
export type AgendaDayData = PanelDay & { perBarber: Record<string, GridColumnInput> };

type SlotPanel = {
  kind: "vazio" | AgendaActionKind;
  dayKey: string;
  barberId: string | null;
  startMin: number | null;
  /** Tocou num dia do Mês: sem hora, mas o dia já está escolhido. */
  fromDay?: boolean;
};
type Panel =
  | SlotPanel
  | { kind: "evento"; event: GridEvent; column: PanelDay; draggable: boolean }
  | { kind: "faixa"; band: UnavailableBand; column: PanelDay }
  | { kind: "confirmar"; move: PendingMove };

type ToastState = { message: string; whatsappHref?: string | null; undo?: () => Promise<void> } | null;

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function useAgendaPanel<T extends AgendaDayData>({ columns, todayKey, barbers, services, defaultBarberId }: {
  /** Os dias (ou colunas) mostrados. */
  columns: T[];
  todayKey: string;
  barbers: { id: string; name: string }[];
  services: AgendaService[];
  defaultBarberId: string;
}) {
  const [panel, setPanel] = useState<Panel | null>(null);
  const [toast, setToast] = useState<ToastState>(null);
  const [undoing, setUndoing] = useState(false);
  /**
   * Remarcação sendo gravada: a prévia fica no destino (e o bloco antigo apagado) até a agenda voltar
   * com os dados novos; a resposta da action chega um pouco antes deles. Vale enquanto `columns` for o
   * mesmo de quando soltou.
   */
  const [savingState, setSaving] = useState<{ move: PendingMove; columns: T[] } | null>(null);
  const saving = savingState && savingState.columns === columns ? savingState.move : null;
  const names = useMemo(() => Object.fromEntries(barbers.map((b) => [b.id, b.name])), [barbers]);

  // Agenda de cada barbeiro em cada dia mostrado (painel do horário vazio).
  const inputs = useMemo(() => {
    const map = new Map<string, GridColumnInput>();
    for (const c of columns) for (const [barberId, input] of Object.entries(c.perBarber)) if (!map.has(`${c.dayKey}|${barberId}`)) map.set(`${c.dayKey}|${barberId}`, input);
    return map;
  }, [columns]);
  const momentOf = useCallback((dayKey: string): DayMoment => columns.find((c) => c.dayKey === dayKey)?.moment ?? { kind: "future" }, [columns]);
  const barbersOn = useCallback((dayKey: string) => barbers.filter((b) => inputs.has(`${dayKey}|${b.id}`)), [barbers, inputs]);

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

  const close = useCallback(() => setPanel(null), []);
  const done = useCallback((message: string) => {
    setPanel(null);
    setToast({ message });
  }, []);

  const element: ReactNode = (
    <>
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

  return { setPanel, setToast, saving, commit, firstDay, names, element, busy: panel !== null || undoing || saving !== null };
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
    <Sheet open onClose={close} title={startMin !== null || panel.fromDay ? where : "Novo"}>
      <div className="space-y-2">
        {canFuture && services.length > 0 && <BigActionButton onClick={() => setPanel({ ...panel, kind: "novo" })}>Novo agendamento</BigActionButton>}
        {services.length > 0 && (isToday || (startMin === null && !panel.fromDay)) && (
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

function EventSheet({ panel, close, names }: { panel: { event: GridEvent; column: PanelDay; draggable: boolean }; close: () => void; names: Record<string, string> }) {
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
