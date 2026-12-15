"use client";

// Botões das linhas da agenda: Abrir comanda / Não veio, desfazer o "não veio", Bloquear um trecho
// livre e remover um bloqueio.

import { useState } from "react";
import { blockAction, openComandaAction, removeBlockAction, undoNoShowAction } from "@/app/b/agenda/actions";
import { noShowAction } from "@/app/b/comanda/actions";
import { pillClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { fromMinutes } from "@/domain/availability";
import { cn } from "@/lib/utils";
import { useAgendaAction } from "./use-agenda-action";

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="rounded-md border border-alerta bg-alerta-fundo px-3 py-2 text-sm">
      {error}
    </p>
  ) : null;
}

/** "Abrir comanda" (pílula) e "Não veio" de um agendamento marcado. */
export function BookingActions({ bookingId, primary, canNoShow }: { bookingId: string; primary: boolean; canNoShow: boolean }) {
  const { pending, error, run } = useAgendaAction();
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={pending} onClick={() => run(() => openComandaAction({ bookingId }))} className={pillClass(primary ? "primaria" : "contorno")}>
          {pending ? "Abrindo…" : "Abrir comanda"}
        </button>
        {canNoShow && (
          <button
            type="button"
            disabled={pending}
            onClick={() => run(async () => ({ ...(await noShowAction({ bookingId })), comandaId: null }))}
            className="min-h-11 px-2 text-tinta-2 underline underline-offset-4"
          >
            Não veio
          </button>
        )}
      </div>
      <ErrorLine error={error} />
    </div>
  );
}

/** Botão grande do cartão "Agora". */
export function OpenComandaButton({ bookingId }: { bookingId: string }) {
  const { pending, error, run } = useAgendaAction();
  return (
    <div className="space-y-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => run(() => openComandaAction({ bookingId }))}
        className="flex min-h-[52px] w-full items-center justify-center rounded-full bg-acao text-[1.0625rem] font-semibold text-acao-tinta hover:bg-branco disabled:opacity-50"
      >
        {pending ? "Abrindo…" : "Abrir comanda"}
      </button>
      <ErrorLine error={error} />
    </div>
  );
}

export function UndoNoShow({ bookingId }: { bookingId: string }) {
  const { pending, error, run } = useAgendaAction();
  return (
    <div className="space-y-1">
      <button type="button" disabled={pending} onClick={() => run(() => undoNoShowAction({ bookingId }))} className="min-h-11 px-2 text-tinta underline underline-offset-4">
        Desfazer
      </button>
      <ErrorLine error={error} />
    </div>
  );
}

const STEP = 15;
/** O próprio início/fim e os horários redondos (de 15 em 15) entre eles. */
const options = (from: number, to: number) => {
  const list = [from];
  for (let m = Math.ceil((from + 1) / STEP) * STEP; m < to; m += STEP) list.push(m);
  if (to > from) list.push(to);
  return [...new Set(list)];
};

/** "Bloquear" num trecho livre: abre o formulário com início, fim e motivo. */
export function FreeSlotBlock({ barberId, dayKey, startMin, endMin }: { barberId: string; dayKey: string; startMin: number; endMin: number }) {
  const [openForm, setOpenForm] = useState(false);
  const [from, setFrom] = useState(startMin);
  const [to, setTo] = useState(endMin);
  const [reason, setReason] = useState("");
  const { pending, error, run } = useAgendaAction();
  const id = `bloq-${barberId}-${startMin}`;

  if (!openForm) {
    return (
      <button type="button" onClick={() => setOpenForm(true)} className={pillClass("contorno", "px-3.5 text-sm font-normal")}>
        Bloquear
      </button>
    );
  }
  return (
    <form
      className="mt-2 w-full basis-full space-y-2 rounded-md border border-linha bg-cartao p-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => blockAction({ barberId, dayKey, startMin: from, endMin: to, reason }), () => setOpenForm(false));
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <label htmlFor={`${id}-de`} className="space-y-1">
          <span className="block text-sm text-tinta-2">De</span>
          <select id={`${id}-de`} value={from} onChange={(e) => setFrom(Number(e.target.value))} className={fieldClass}>
            {options(startMin, endMin).slice(0, -1).map((m) => (
              <option key={m} value={m}>
                {fromMinutes(m)}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={`${id}-ate`} className="space-y-1">
          <span className="block text-sm text-tinta-2">Até</span>
          <select id={`${id}-ate`} value={to} onChange={(e) => setTo(Number(e.target.value))} className={fieldClass}>
            {options(startMin, endMin).slice(1).map((m) => (
              <option key={m} value={m}>
                {fromMinutes(m)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label htmlFor={`${id}-motivo`} className="block space-y-1">
        <span className="block text-sm text-tinta-2">Motivo (opcional)</span>
        <input id={`${id}-motivo`} value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} className={fieldClass} autoComplete="off" />
      </label>
      <ErrorLine error={error} />
      <div className="grid grid-cols-2 gap-2">
        <button type="submit" disabled={pending} className={pillClass("primaria", "w-full")}>
          {pending ? "Salvando…" : "Bloquear"}
        </button>
        <button type="button" disabled={pending} onClick={() => setOpenForm(false)} className={pillClass("contorno", "w-full")}>
          Cancelar
        </button>
      </div>
    </form>
  );
}

export function RemoveBlock({ id }: { id: string }) {
  const { pending, error, run } = useAgendaAction();
  return (
    <div className={cn("space-y-1")}>
      <button type="button" disabled={pending} onClick={() => run(() => removeBlockAction({ id }))} className={pillClass("contorno", "px-3.5 text-sm font-normal")}>
        {pending ? "Removendo…" : "Desbloquear"}
      </button>
      <ErrorLine error={error} />
    </div>
  );
}
