// Lista da agenda do dia (só exibição; os botões são Client Components de row-actions.tsx):
// cartão "Agora", seções Manhã e Tarde com agendamentos, encaixes, bloqueios e trechos livres.

import Link from "next/link";
import { Check } from "lucide-react";
import type { AgendaComanda, AgendaCurrent, AgendaRow, DayMoment } from "@/domain/agenda-day";
import { fromMinutes } from "@/domain/availability";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PaymentBadge } from "@/components/ui-barber/payment";
import { cn } from "@/lib/utils";
import { BookingActions, FreeSlotBlock, OpenComandaButton, RemoveBlock, UndoNoShow } from "./row-actions";

const pill = "inline-flex items-center rounded-full px-2 py-0.5 text-[0.8125rem] font-semibold whitespace-nowrap";

function Done({ comanda }: { comanda: AgendaComanda }) {
  return (
    <span className="flex shrink-0 items-center gap-2">
      {comanda.club ? <PaymentBadge method="CLUB" /> : comanda.mainMethod && <PaymentBadge method={comanda.mainMethod} />}
      {!comanda.club && <MoneyValue cents={comanda.paidCents} className="font-semibold text-tinta" />}
      <Check aria-label="Finalizado" role="img" strokeWidth={2.4} className="size-5 text-ok" />
    </span>
  );
}

function Who({ name, detail, muted }: { name: string; detail: string; muted?: boolean }) {
  return (
    <div className="min-w-0 flex-1">
      <p className={cn("truncate font-semibold", muted ? "text-tinta-2" : "text-tinta")}>{name}</p>
      <p className="truncate text-sm text-tinta-2">{detail}</p>
    </div>
  );
}

const timeClass = (muted: boolean) => cn("w-12 shrink-0 tabular-nums", muted ? "text-tinta-2" : "font-semibold");

function ComandaRowLink({ comanda, time, name, detail }: { comanda: AgendaComanda; time: string; name: string; detail: string }) {
  const closed = comanda.status === "CLOSED";
  return (
    <Link href={`/b/comanda/${comanda.id}`} className="flex min-h-14 items-center gap-3 py-2 hover:bg-cartao">
      <span className={timeClass(closed)}>{time}</span>
      <Who name={name} detail={detail} muted={closed} />
      {closed ? (
        <Done comanda={comanda} />
      ) : (
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span className={cn(pill, "bg-acao text-acao-tinta")}>Em atendimento</span>
          <span className="text-sm font-semibold underline underline-offset-4">Ver comanda</span>
        </span>
      )}
    </Link>
  );
}

function Row({ row, moment, names, dayKey, nextBookingId }: { row: AgendaRow; moment: DayMoment; names: Record<string, string> | null; dayKey: string; nextBookingId: string | null }) {
  const time = fromMinutes(row.startMin);
  const who = (barberId: string | null) => (names && barberId ? ` · ${names[barberId] ?? ""}` : "");

  if (row.type === "free") {
    return (
      <li className="flex flex-wrap items-center gap-3 border-b border-linha py-2">
        <span className={timeClass(true)}>{time}</span>
        <span className="min-w-0 flex-1 text-tinta-2">
          Livre até {fromMinutes(row.endMin)}
          {who(row.barberId)}
        </span>
        <FreeSlotBlock barberId={row.barberId} dayKey={dayKey} startMin={row.startMin} endMin={row.endMin} />
      </li>
    );
  }

  if (row.type === "block") {
    const label = row.kind === "TIME_OFF" ? "Folga" : "Bloqueado";
    const range = row.startMin === 0 && row.endMin === 1440 ? "o dia todo" : `até ${fromMinutes(row.endMin)}`;
    return (
      <li className="flex flex-wrap items-center gap-3 border-b border-linha py-2">
        <span className={timeClass(true)}>{row.startMin === 0 && row.endMin === 1440 ? "—" : time}</span>
        <Who name={`${label} ${range}`} detail={`${row.reason ?? (row.barberId === null ? "Barbearia toda" : "Sem motivo")}${who(row.barberId)}`} muted />
        {row.kind === "BLOCK" && moment.kind !== "past" && <RemoveBlock id={row.id} />}
      </li>
    );
  }

  if (row.type === "walkin") {
    return (
      <li className="border-b border-linha">
        <ComandaRowLink comanda={row.comanda} time={time} name={row.customerName ?? "Cliente sem nome"} detail={`${row.serviceName ? `${row.serviceName} · encaixe` : "Encaixe"}${who(row.barberId)}`} />
      </li>
    );
  }

  const detail = `${row.serviceName} · ${row.durationMin} min${who(row.barberId)}`;
  if (row.comanda) {
    return (
      <li className="border-b border-linha">
        <ComandaRowLink comanda={row.comanda} time={time} name={row.customerName} detail={detail} />
      </li>
    );
  }
  if (row.status === "NO_SHOW") {
    return (
      <li className="flex items-center gap-3 border-b border-linha py-2">
        <span className={timeClass(true)}>{time}</span>
        <Who name={row.customerName} detail={detail} muted />
        <span className={cn(pill, "border border-alerta bg-alerta-fundo text-tinta")}>Não veio</span>
        {moment.kind !== "future" && <UndoNoShow bookingId={row.id} />}
      </li>
    );
  }
  const actionable = moment.kind !== "future";
  return (
    <li className="space-y-2 border-b border-linha py-2">
      <div className="flex min-h-10 items-center gap-3">
        <span className={timeClass(false)}>{time}</span>
        <Who name={row.customerName} detail={detail} />
        <MoneyValue cents={row.priceCents} size="md" className="shrink-0 font-bold" />
      </div>
      {actionable && (
        <div className="pl-15">
          <BookingActions bookingId={row.id} primary={row.id === nextBookingId} canNoShow />
        </div>
      )}
    </li>
  );
}

export function CurrentCard({ current }: { current: AgendaCurrent }) {
  const { row, label } = current;
  const name = row.type === "booking" ? row.customerName : (row.customerName ?? "Cliente sem nome");
  const service = row.type === "booking" ? row.serviceName : (row.serviceName ?? "Encaixe");
  const comanda = row.comanda;
  const value = comanda ? comanda.totalCents : row.type === "booking" ? row.priceCents : 0;
  return (
    <section aria-label="Agora" className="space-y-2.5 rounded-md border border-tinta p-3.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-tinta-2">
          {label === "Próximo" ? "Próximo" : "Agora"}, {fromMinutes(row.startMin)}
        </span>
        <span className={cn(pill, "bg-acao px-2.5 text-acao-tinta")}>{label === "Em atendimento" ? "Em atendimento" : label === "Agora" ? "Na hora" : "Em seguida"}</span>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-condensed text-[1.75rem] leading-tight font-bold">{name}</p>
          <p className="text-tinta-2">{service}</p>
        </div>
        <MoneyValue cents={value} size="lg" className="shrink-0 font-bold" />
      </div>
      {comanda ? (
        <Link
          href={`/b/comanda/${comanda.id}`}
          className="flex min-h-[52px] w-full items-center justify-center rounded-full bg-acao text-[1.0625rem] font-semibold text-acao-tinta hover:bg-branco"
        >
          Ver comanda
        </Link>
      ) : (
        row.type === "booking" && <OpenComandaButton bookingId={row.id} />
      )}
    </section>
  );
}

export function AgendaSections({
  sections,
  moment,
  barberNames,
  dayKey,
  nextBookingId,
}: {
  sections: { title: string; rows: AgendaRow[] }[];
  moment: DayMoment;
  /** Nomes dos barbeiros, só na visão "Os dois". */
  barberNames: Record<string, string> | null;
  dayKey: string;
  nextBookingId: string | null;
}) {
  return (
    <>
      {sections.map((s) => (
        <section key={s.title} aria-labelledby={`agenda-${s.title}`} className="space-y-1">
          <h2 id={`agenda-${s.title}`} className="text-titulo font-bold">
            {s.title}
          </h2>
          <ul className="border-t border-linha">
            {s.rows.map((row, i) => (
              <Row key={`${row.type}-${row.startMin}-${i}`} row={row} moment={moment} names={barberNames} dayKey={dayKey} nextBookingId={nextBookingId} />
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
