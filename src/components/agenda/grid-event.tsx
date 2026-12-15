"use client";

// Bloco de um atendimento na grade, como no EasyWeek: faixa de cima com o horário ("10:00–10:40"),
// embaixo o nome em destaque, o WhatsApp e o serviço; atalhos no próprio bloco (WhatsApp e Abrir ou
// Ver comanda). Faixa branca = serviço principal ou combo; cinza = extra; finalizado = cor da forma
// de pagamento, com o nome escrito. Tocar no resto do bloco abre o painel com os detalhes.

import Link from "next/link";
import { Check, ClipboardList, ClipboardPlus, MessageCircle } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { openComandaAction } from "@/app/b/agenda/actions";
import { PAYMENT_STYLE } from "@/components/ui-barber/payment-style";
import type { DayMoment } from "@/domain/agenda-day";
import type { GridEvent, GridEventRow } from "@/domain/agenda-grid";
import { firstName } from "@/domain/agenda-move";
import { fromMinutes } from "@/domain/availability";
import { formatWhatsAppBR, waMeLink } from "@/domain/phone";
import { cn } from "@/lib/utils";
import { bp } from "./grid-scale";
import { useAgendaAction } from "./use-agenda-action";

/** Bloco com menos que isso (px) mostra só a faixa com horário e nome. */
const COMPACT_PX = 52;

export const eventName = (row: GridEventRow) => (row.type === "booking" ? row.customerName : (row.customerName ?? "Cliente sem nome"));
export const eventService = (row: GridEventRow) => (row.type === "booking" ? row.serviceName : row.serviceName ? `${row.serviceName} · encaixe` : "Encaixe");
export const eventWhatsapp = (row: GridEventRow) => (row.type === "booking" ? (row.customerWhatsapp ?? null) : null);

/** Situação escrita (para o leitor de tela e o painel). */
export function eventStatus(row: GridEventRow): string | null {
  if (row.type === "booking" && row.status === "NO_SHOW") return "Não veio";
  if (row.comanda?.status === "CLOSED") return row.comanda.club ? "Finalizado no clube" : `Finalizado${row.comanda.mainMethod ? ` no ${PAYMENT_STYLE[row.comanda.mainMethod].label}` : ""}`;
  if (row.comanda?.status === "OPEN") return "Em atendimento";
  return null;
}

/** Cor do atendimento pelo estado: não veio, forma de pagamento (finalizado) ou a categoria do serviço. */
export function strip(row: GridEventRow): { className: string; label: string | null } {
  if (row.type === "booking" && row.status === "NO_SHOW") return { className: "bg-linha text-tinta-2", label: "Não veio" };
  const c = row.comanda;
  if (c?.status === "CLOSED") {
    const key = c.club ? "CLUB" : c.mainMethod;
    return key ? { className: PAYMENT_STYLE[key].solid, label: PAYMENT_STYLE[key].label } : { className: "bg-linha text-tinta", label: null };
  }
  return row.serviceCategory === "EXTRA" ? { className: "bg-tinta-2 text-acao-tinta", label: null } : { className: "bg-branco text-acao-tinta", label: null };
}

const shortcut =
  "pointer-events-auto relative inline-flex size-7 shrink-0 items-center justify-center rounded-full after:absolute after:-inset-2 after:content-[''] hover:bg-acao-tinta/15";

function OpenComandaShortcut({ bookingId, name }: { bookingId: string; name: string }) {
  const { pending, error, run } = useAgendaAction();
  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => run(() => openComandaAction({ bookingId }))}
      aria-label={`Abrir comanda de ${name}`}
      title={error ?? "Abrir comanda"}
      className={cn(shortcut, pending && "animate-pulse")}
    >
      <ClipboardPlus aria-hidden className="size-4" />
    </button>
  );
}

export function EventBlock({
  event,
  windowStart,
  pxPerMin,
  moment,
  barberName,
  onOpen,
  dragHandle,
  style,
  className,
  children,
}: {
  event: GridEvent;
  windowStart: number;
  pxPerMin: number;
  moment: DayMoment;
  /** Nome do barbeiro quando a coluna mistura barbeiros (Semana, Todos). */
  barberName: string | null;
  onOpen: () => void;
  /** Alça do arrastar (ref, eventos e atributos do dnd-kit), aplicada no botão do bloco. */
  dragHandle?: Record<string, unknown>;
  style?: CSSProperties;
  className?: string;
  children?: ReactNode;
}) {
  const { row } = event;
  const name = eventName(row);
  const service = eventService(row);
  const phone = eventWhatsapp(row);
  const time = `${fromMinutes(event.startMin)}–${fromMinutes(event.endMin)}`;
  const height = (event.endMin - event.startMin) * pxPerMin - 2;
  const compact = height < COMPACT_PX;
  const s = strip(row);
  const status = eventStatus(row);
  const noShow = row.type === "booking" && row.status === "NO_SHOW";
  const canOpenComanda = row.type === "booking" && row.status === "SCHEDULED" && !row.comanda && moment.kind !== "future";

  return (
    <div
      data-evento={row.type === "booking" ? row.id : row.comanda.id}
      className={cn("@container absolute z-10 touch-manipulation", className)}
      style={{
        top: bp((event.startMin - windowStart) * pxPerMin + 1),
        height: bp(height),
        left: `calc(${(event.lane / event.lanes) * 100}% + 2px)`,
        width: `calc(${100 / event.lanes}% - 4px)`,
        ...style,
      }}
    >
      <button
        type="button"
        {...dragHandle}
        onClick={onOpen}
        aria-label={`${time}, ${name}, ${service}${barberName ? `, ${barberName}` : ""}${status ? `, ${status}` : ""}`}
        className="absolute inset-0 touch-manipulation rounded-md"
      />
      <div
        className={cn(
          "pointer-events-none relative flex h-full flex-col overflow-hidden rounded-md border border-linha bg-cartao text-left",
          noShow && "opacity-60",
        )}
      >
        <div className={cn("flex h-7 shrink-0 items-center gap-1 px-2 text-[0.8125rem] font-semibold tabular-nums", s.className)}>
          <span className="truncate @max-[100px]:hidden">{time}</span>
          <span className="hidden @max-[100px]:inline">{fromMinutes(event.startMin)}</span>
          {compact && <span className="min-w-0 truncate font-normal">· {name}</span>}
          <span className="ml-auto flex items-center gap-1">
            {s.label && <span className="hidden truncate @min-[150px]:inline">{s.label}</span>}
            {row.comanda?.status === "CLOSED" && <Check aria-hidden strokeWidth={2.6} className="size-4" />}
            {!compact && phone && (
              <a href={waMeLink(phone)} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp de ${name}`} className={cn(shortcut, "hidden @min-[120px]:inline-flex")}>
                <MessageCircle aria-hidden className="size-4" />
              </a>
            )}
            {!compact && row.comanda && (
              <Link href={`/b/comanda/${row.comanda.id}`} aria-label={`Ver comanda de ${name}`} className={cn(shortcut, "hidden @min-[120px]:inline-flex")}>
                <ClipboardList aria-hidden className="size-4" />
              </Link>
            )}
            {!compact && canOpenComanda && row.type === "booking" && (
              <span className="hidden @min-[120px]:inline-flex">
                <OpenComandaShortcut bookingId={row.id} name={name} />
              </span>
            )}
          </span>
        </div>
        {!compact && (
          <div className="min-w-0 px-2 py-1 leading-tight">
            <p className={cn("truncate font-semibold @max-[100px]:hidden", noShow && "line-through")}>{name}</p>
            <p className={cn("hidden truncate font-semibold @max-[100px]:block", noShow && "line-through")}>{firstName(name)}</p>
            {phone && <p className="hidden truncate text-[0.8125rem] text-tinta-2 @min-[130px]:block">{formatWhatsAppBR(phone)}</p>}
            <p className="truncate text-[0.8125rem] text-tinta-2">
              {service}
              {barberName ? ` · ${barberName}` : ""}
            </p>
            {row.comanda?.status === "OPEN" && <p className="mt-0.5 truncate text-[0.8125rem] font-semibold text-tinta">Em atendimento</p>}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}
