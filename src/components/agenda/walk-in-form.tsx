"use client";

// "Encaixar cliente sem horário": nome e WhatsApp opcionais, serviço, barbeiro (na visão "Os dois")
// e quando: agora (hoje; abre a comanda) ou um horário livre do dia (só marca na agenda).

import { useMemo, useState } from "react";
import { walkInAction } from "@/app/b/agenda/actions";
import { BigActionButton, bigActionClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { fromMinutes } from "@/domain/availability";
import { cn } from "@/lib/utils";
import type { WalkInOptions } from "@/server/agenda";
import { useAgendaAction } from "./use-agenda-action";

export function WalkInForm({
  dayKey,
  isToday,
  barbers,
  defaultBarberId,
  options,
}: {
  dayKey: string;
  isToday: boolean;
  /** Barbeiros que dá para escolher (um só quando a agenda mostra um barbeiro). */
  barbers: { id: string; name: string }[];
  defaultBarberId: string;
  options: WalkInOptions;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [serviceId, setServiceId] = useState(options.services[0]?.id ?? "");
  const [barberId, setBarberId] = useState(defaultBarberId);
  /** "agora" ou o minuto do dia em texto. */
  const [when, setWhen] = useState(isToday ? "agora" : "");
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const { pending, error, message, run } = useAgendaAction();

  const service = options.services.find((s) => s.id === serviceId);
  const slots = useMemo(() => (service ? (options.slots[barberId]?.[service.durationMin] ?? []) : []), [options, barberId, service]);
  const whenValid = when === "agora" ? isToday : slots.includes(Number(when));

  if (!open) {
    return (
      <div className="space-y-2">
        {message && (
          <p role="status" className="rounded-md border border-linha bg-cartao px-3 py-2">
            {message}
          </p>
        )}
        <button type="button" onClick={() => setOpen(true)} className={bigActionClass("contorno")}>
          Encaixar cliente sem horário
        </button>
      </div>
    );
  }

  return (
    <form
      aria-labelledby="encaixe-titulo"
      className="space-y-4 rounded-md border border-linha bg-cartao p-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!service || !whenValid) return;
        run(
          () => walkInAction({ requestId, barberId, serviceId, customerName: name, customerWhatsapp: whatsapp, dayKey, startMin: when === "agora" ? null : Number(when) }),
          () => {
            setOpen(false);
            setName("");
            setWhatsapp("");
            setRequestId(crypto.randomUUID());
          },
        );
      }}
    >
      <h2 id="encaixe-titulo" className="text-[1.625rem] leading-8 font-bold">
        Encaixar cliente
      </h2>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="block text-sm text-tinta-2">Nome (opcional)</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" className={fieldClass} />
        </label>
        <label className="block space-y-1">
          <span className="block text-sm text-tinta-2">WhatsApp (opcional)</span>
          <input value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" maxLength={30} autoComplete="off" placeholder="(11) 98765-4321" className={fieldClass} />
        </label>
      </div>
      <p className="text-sm text-tinta-2">Com o WhatsApp, o cliente já cadastrado é reaproveitado (e o clube aparece na comanda).</p>

      <fieldset className="space-y-2">
        <legend className="mb-1 font-semibold">Serviço</legend>
        <div className="grid grid-cols-2 gap-2">
          {options.services.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={s.id === serviceId}
              onClick={() => setServiceId(s.id)}
              className={cn(
                "flex min-h-14 flex-col items-start justify-center rounded-servico px-3 py-2 text-left",
                s.id === serviceId ? "border-[3px] border-tinta bg-linha" : "border border-campo bg-fundo hover:bg-linha",
              )}
            >
              <span className="leading-tight font-semibold">{s.name}</span>
              <span className="text-sm text-tinta-2">
                <MoneyValue cents={s.priceCents} /> · {s.durationMin} min
              </span>
            </button>
          ))}
        </div>
      </fieldset>

      {barbers.length > 1 && (
        <fieldset className="space-y-2">
          <legend className="mb-1 font-semibold">Barbeiro</legend>
          <div className="grid grid-cols-2 gap-2">
            {barbers.map((b) => (
              <button
                key={b.id}
                type="button"
                aria-pressed={b.id === barberId}
                onClick={() => setBarberId(b.id)}
                className={cn("min-h-11 rounded-full font-semibold", b.id === barberId ? "bg-acao text-acao-tinta" : "border border-campo text-tinta-2")}
              >
                {b.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <label className="block space-y-1">
        <span className="block font-semibold">Quando</span>
        <select value={when} onChange={(e) => setWhen(e.target.value)} className={fieldClass}>
          {isToday && <option value="agora">Agora (abre a comanda)</option>}
          {!isToday && <option value="">Escolha um horário</option>}
          {slots.map((m) => (
            <option key={m} value={String(m)}>
              {fromMinutes(m)} (marca na agenda)
            </option>
          ))}
        </select>
        {slots.length === 0 && <span className="block text-sm text-tinta-2">Sem horário livre para este serviço{isToday ? " depois de agora" : ""}.</span>}
      </label>

      {error && (
        <p role="alert" className="rounded-md border border-alerta bg-alerta-fundo px-3 py-2">
          {error}
        </p>
      )}

      <div className="space-y-2">
        <BigActionButton type="submit" disabled={pending || !service || !whenValid}>
          {pending ? "Salvando…" : when === "agora" ? "Abrir comanda" : "Marcar na agenda"}
        </BigActionButton>
        <BigActionButton tone="contorno" disabled={pending} onClick={() => setOpen(false)}>
          Cancelar
        </BigActionButton>
      </div>
    </form>
  );
}
