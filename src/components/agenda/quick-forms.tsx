"use client";

// Formulários do painel da grade (tocar num horário vazio ou no botão +): Novo agendamento, Encaixe
// agora e Bloquear, com barbeiro e hora já preenchidos. Os horários oferecidos vêm do domain
// (bookingSlotsOf, openGapsOf) com os dados que a grade já tem; o servidor confere de novo ao gravar.

import { useEffect, useMemo, useState } from "react";
import { blockAction, blockDayAction, walkInAction, type BlockDayResult } from "@/app/b/agenda/actions";
import { DateField } from "@/components/calendar/date-picker";
import { BigActionButton } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import type { DayMoment } from "@/domain/agenda-day";
import { bookingSlotsOf, openGapsOf, type GridColumnInput } from "@/domain/agenda-grid";
import { firstName, whenLabel } from "@/domain/agenda-move";
import { fromMinutes } from "@/domain/availability";
import { formatDayShortBR } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { AgendaService } from "@/server/agenda";
import { calendarLoadUrl } from "./agenda-url";
import { useAgendaAction } from "./use-agenda-action";

export type QuickFormProps = {
  dayKey: string;
  todayKey: string;
  moment: DayMoment;
  /** Barbeiros que dá para escolher. */
  barbers: { id: string; name: string }[];
  barberId: string;
  startMin: number | null;
  inputsFor: (barberId: string) => GridColumnInput | null;
  services: AgendaService[];
  onDone: (message: string) => void;
  onCancel: () => void;
};

function ErrorLine({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="rounded-md border border-alerta bg-alerta-fundo px-3 py-2">
      {error}
    </p>
  ) : null;
}

function BarberChoice({ barbers, value, onChange }: { barbers: { id: string; name: string }[]; value: string; onChange: (id: string) => void }) {
  if (barbers.length < 2) return null;
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 font-semibold">Barbeiro</legend>
      <div className="grid grid-cols-2 gap-2">
        {barbers.map((b) => (
          <button
            key={b.id}
            type="button"
            aria-pressed={b.id === value}
            onClick={() => onChange(b.id)}
            className={cn("min-h-11 rounded-full font-semibold", b.id === value ? "bg-acao text-acao-tinta" : "border border-campo text-tinta-2")}
          >
            {b.name}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function ServiceChoice({ services, value, onChange }: { services: AgendaService[]; value: string; onChange: (id: string) => void }) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-1 font-semibold">Serviço</legend>
      <div className="grid grid-cols-2 gap-2">
        {services.map((s) => (
          <button
            key={s.id}
            type="button"
            aria-pressed={s.id === value}
            onClick={() => onChange(s.id)}
            className={cn(
              "flex min-h-14 flex-col items-start justify-center rounded-servico px-3 py-2 text-left",
              s.id === value ? "border-[3px] border-tinta bg-linha" : "border border-campo bg-fundo hover:bg-linha",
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
  );
}

function CustomerFields({ name, whatsapp, setName, setWhatsapp, required }: { name: string; whatsapp: string; setName: (v: string) => void; setWhatsapp: (v: string) => void; required: boolean }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block space-y-1">
        <span className="block text-sm text-tinta-2">Nome{required ? "" : " (opcional)"}</span>
        <input name="nome" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" className={fieldClass} />
      </label>
      <label className="block space-y-1">
        <span className="block text-sm text-tinta-2">WhatsApp{required ? "" : " (opcional)"}</span>
        <input name="whatsapp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" maxLength={30} autoComplete="off" placeholder="(11) 98765-4321" className={fieldClass} />
      </label>
    </div>
  );
}

/** Novo agendamento num horário livre (marca na agenda; cliente achado pelo WhatsApp ou criado). */
export function NewBookingForm(props: QuickFormProps) {
  const { dayKey, todayKey, moment, barbers, services, inputsFor, onDone, onCancel } = props;
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [barberId, setBarberId] = useState(props.barberId);
  const [serviceId, setServiceId] = useState(services[0]?.id ?? "");
  const [start, setStart] = useState(props.startMin === null ? "" : String(props.startMin));
  const [requestId] = useState(() => crypto.randomUUID());
  const { pending, error, run } = useAgendaAction();

  const service = services.find((s) => s.id === serviceId);
  const input = inputsFor(barberId);
  const slots = useMemo(() => (service && input ? bookingSlotsOf(input, service.durationMin, moment) : []), [service, input, moment]);
  const startOk = slots.includes(Number(start)) && start !== "";
  const missingCustomer = name.trim() === "" && whatsapp.trim() === "";

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!service || !startOk || missingCustomer) return;
        const startMin = Number(start);
        run(
          () => walkInAction({ requestId, barberId, serviceId, customerName: name, customerWhatsapp: whatsapp, dayKey, startMin }),
          () => onDone(`Marcado: ${firstName(name || "Cliente")}, ${whenLabel(dayKey, startMin, todayKey)}`),
        );
      }}
    >
      <CustomerFields name={name} whatsapp={whatsapp} setName={setName} setWhatsapp={setWhatsapp} required />
      <p className="text-sm text-tinta-2">Nome ou WhatsApp. Com o WhatsApp, o cliente já cadastrado é reaproveitado.</p>
      <ServiceChoice services={services} value={serviceId} onChange={setServiceId} />
      <BarberChoice barbers={barbers} value={barberId} onChange={setBarberId} />
      <label className="block space-y-1">
        <span className="block font-semibold">Horário</span>
        <select name="horario" value={startOk ? start : ""} onChange={(e) => setStart(e.target.value)} className={fieldClass}>
          <option value="">Escolha um horário</option>
          {slots.map((m) => (
            <option key={m} value={String(m)}>
              {fromMinutes(m)}
            </option>
          ))}
        </select>
        {start !== "" && !startOk && slots.length > 0 && (
          <span className="block text-sm text-tinta-2">
            {service?.name} não cabe às {fromMinutes(Number(start))}. Escolha outro horário.
          </span>
        )}
        {slots.length === 0 && <span className="block text-sm text-tinta-2">Sem horário livre para este serviço neste dia.</span>}
      </label>
      <ErrorLine error={error} />
      <div className="space-y-2">
        <BigActionButton type="submit" disabled={pending || !service || !startOk || missingCustomer}>
          {pending ? "Salvando…" : "Marcar na agenda"}
        </BigActionButton>
        <BigActionButton tone="contorno" disabled={pending} onClick={onCancel}>
          Voltar
        </BigActionButton>
      </div>
    </form>
  );
}

/** Encaixe agora (só hoje): abre a comanda na hora. Nome e WhatsApp opcionais. */
export function WalkInNowForm(props: Pick<QuickFormProps, "dayKey" | "barbers" | "barberId" | "services" | "onCancel">) {
  const { dayKey, barbers, services, onCancel } = props;
  const [name, setName] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [barberId, setBarberId] = useState(props.barberId);
  const [serviceId, setServiceId] = useState(services[0]?.id ?? "");
  const [requestId] = useState(() => crypto.randomUUID());
  const { pending, error, run } = useAgendaAction();

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (!serviceId) return;
        run(() => walkInAction({ requestId, barberId, serviceId, customerName: name, customerWhatsapp: whatsapp, dayKey, startMin: null }));
      }}
    >
      <CustomerFields name={name} whatsapp={whatsapp} setName={setName} setWhatsapp={setWhatsapp} required={false} />
      <ServiceChoice services={services} value={serviceId} onChange={setServiceId} />
      <BarberChoice barbers={barbers} value={barberId} onChange={setBarberId} />
      <ErrorLine error={error} />
      <div className="space-y-2">
        <BigActionButton type="submit" disabled={pending || !serviceId}>
          {pending ? "Abrindo…" : "Abrir comanda agora"}
        </BigActionButton>
        <BigActionButton tone="contorno" disabled={pending} onClick={onCancel}>
          Voltar
        </BigActionButton>
      </div>
    </form>
  );
}

const STEP = 15;

/** A agenda do dia escolhido no Bloquear: a da grade, ou lida agora quando o dia não está na tela. */
function useBlockDay({ dayKey, moment, inputsFor }: QuickFormProps, day: string, barberId: string) {
  const [loaded, setLoaded] = useState<{ key: string; result: BlockDayResult } | null>(null);
  const onScreen = day === dayKey;
  const key = `${day}|${barberId}`;
  useEffect(() => {
    if (onScreen) return;
    let current = true;
    blockDayAction({ barberId, dayKey: day })
      .catch((): BlockDayResult => ({ ok: false, error: "Não foi possível abrir esse dia. Tente de novo." }))
      .then((result) => current && setLoaded({ key, result }));
    return () => {
      current = false;
    };
  }, [onScreen, barberId, day, key]);
  if (onScreen) return { input: inputsFor(barberId), moment, loading: false, error: null };
  const result = loaded?.key === key ? loaded.result : null;
  if (!result) return { input: null, moment, loading: true, error: null };
  return result.ok ? { input: result.input, moment: result.moment, loading: false, error: null } : { input: null, moment, loading: false, error: result.error };
}

/** Bloquear um trecho livre do barbeiro (dia, de, até, motivo). */
export function BlockForm(props: QuickFormProps) {
  const { todayKey, barbers, onDone, onCancel } = props;
  const [barberId, setBarberId] = useState(props.barberId);
  const [day, setDay] = useState(props.dayKey);
  const { input, moment, loading, error: dayError } = useBlockDay(props, day, barberId);
  const gaps = useMemo(() => (input ? openGapsOf(input, moment) : []), [input, moment]);
  const starts = useMemo(() => gaps.flatMap((g) => Array.from({ length: Math.floor((g.end - g.start) / STEP) }, (_, i) => g.start + i * STEP)), [gaps]);
  const initialFrom = props.startMin !== null && starts.includes(props.startMin) ? props.startMin : (starts[0] ?? null);
  const [from, setFrom] = useState<number | null>(initialFrom);
  const effectiveFrom = from !== null && starts.includes(from) ? from : (starts[0] ?? null);
  const gap = gaps.find((g) => effectiveFrom !== null && g.start <= effectiveFrom && effectiveFrom < g.end);
  const ends = gap && effectiveFrom !== null ? Array.from({ length: Math.floor((gap.end - effectiveFrom) / STEP) }, (_, i) => effectiveFrom + (i + 1) * STEP) : [];
  const [to, setTo] = useState<number | null>(null);
  const effectiveTo = to !== null && ends.includes(to) ? to : (ends.find((m) => m >= (effectiveFrom ?? 0) + 60) ?? ends[ends.length - 1] ?? null);
  const [reason, setReason] = useState("");
  const { pending, error, run } = useAgendaAction();

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        if (effectiveFrom === null || effectiveTo === null) return;
        run(
          () => blockAction({ barberId, dayKey: day, startMin: effectiveFrom, endMin: effectiveTo, reason }),
          () => onDone(`Bloqueado das ${fromMinutes(effectiveFrom)} às ${fromMinutes(effectiveTo)}${day === todayKey ? "" : `, ${formatDayShortBR(day)}`}`),
        );
      }}
    >
      <BarberChoice barbers={barbers} value={barberId} onChange={setBarberId} />
      <DateField label="Dia" value={day} onChange={setDay} min={todayKey} loadUrl={calendarLoadUrl(barberId)} disableClosed />
      {loading ? (
        <p role="status" className="text-tinta-2">
          Abrindo o dia…
        </p>
      ) : dayError ? (
        <ErrorLine error={dayError} />
      ) : starts.length === 0 ? (
        <p className="text-tinta-2">Sem trecho livre para bloquear neste dia.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="block text-sm text-tinta-2">De</span>
            <select name="de" value={effectiveFrom ?? ""} onChange={(e) => setFrom(Number(e.target.value))} className={fieldClass}>
              {starts.map((m) => (
                <option key={m} value={m}>
                  {fromMinutes(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="block text-sm text-tinta-2">Até</span>
            <select name="ate" value={effectiveTo ?? ""} onChange={(e) => setTo(Number(e.target.value))} className={fieldClass}>
              {ends.map((m) => (
                <option key={m} value={m}>
                  {fromMinutes(m)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <label className="block space-y-1">
        <span className="block text-sm text-tinta-2">Motivo (opcional)</span>
        <input name="motivo" value={reason} maxLength={120} onChange={(e) => setReason(e.target.value)} className={fieldClass} autoComplete="off" />
      </label>
      <ErrorLine error={error} />
      <div className="space-y-2">
        <BigActionButton type="submit" disabled={pending || effectiveFrom === null || effectiveTo === null}>
          {pending ? "Salvando…" : "Bloquear"}
        </BigActionButton>
        <BigActionButton tone="contorno" disabled={pending} onClick={onCancel}>
          Voltar
        </BigActionButton>
      </div>
    </form>
  );
}
