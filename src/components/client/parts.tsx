// Peças da visão do cliente (sem regra de negócio): topo com voltar, bloco de data, lista de
// serviços, cartão de agendamento e avatar do barbeiro.

import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PoleStripe } from "@/components/ui-barber/screen-top";
import { pillClass } from "@/components/ui-barber/buttons";
import { WEEKDAY_SHORT } from "@/domain/booking-rules";
import { weekdayOfDayKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** "2026-12-15" → { weekday: "Ter", day: 15, month: "dez" }. */
export function dayParts(dayKey: string) {
  return { weekday: WEEKDAY_SHORT[weekdayOfDayKey(dayKey)], day: Number(dayKey.slice(8, 10)), month: MONTHS[Number(dayKey.slice(5, 7)) - 1] };
}

/** "Ter, 15 de dez" */
export function dayLabel(dayKey: string) {
  const p = dayParts(dayKey);
  return `${p.weekday}, ${p.day} de ${p.month}`;
}

/** "22/nov" */
export function dayShort(dayKey: string) {
  const p = dayParts(dayKey);
  return `${String(p.day).padStart(2, "0")}/${p.month}`;
}

const WEEKDAY_PHRASE = ["no domingo", "na segunda", "na terça", "na quarta", "na quinta", "na sexta", "no sábado"];

/** "Agendado com o Paulo na terça, às 16:00." (dia da semana do agendamento). */
export function bookingSentence(prefix: string, barberName: string, dayKey: string, time: string) {
  return `${prefix} com o ${barberName} ${WEEKDAY_PHRASE[weekdayOfDayKey(dayKey)]}, ${dayParts(dayKey).day}, às ${time}.`;
}

/** Topo preto com "voltar" de 44 px (fluxos do cliente). */
export function ClientTop({ back, title, children, stripe = false, big = false }: { back?: string; title: ReactNode; children?: ReactNode; stripe?: boolean; big?: boolean }) {
  return (
    <header data-surface="topo" className="-mx-4 flex flex-col gap-2.5 bg-topo px-4 pt-3 pb-5 sm:-mx-6 sm:px-6">
      {back ? (
        <Link href={back} aria-label="Voltar" className="-ml-2.5 flex size-11 items-center justify-center text-tinta hover:text-branco">
          <ChevronLeft aria-hidden className="size-6" strokeWidth={2.2} />
        </Link>
      ) : (
        <div className="h-3" />
      )}
      <h1 className={cn("leading-none font-bold", big ? "text-[48px] leading-[0.95]" : "text-[34px]")}>{title}</h1>
      {children}
      {stripe && <PoleStripe className="mt-1" />}
    </header>
  );
}

/** Bloco "Ter / 15 / dez" dos cartões. */
export function DateBlock({ dayKey, size = "md" }: { dayKey: string; size?: "md" | "lg" }) {
  const p = dayParts(dayKey);
  return (
    <div className="w-16 shrink-0 text-center">
      <div className="text-[13px] text-tinta-2">{p.weekday}</div>
      <div className={cn("font-condensed leading-none font-bold", size === "lg" ? "text-[44px]" : "text-[40px]")}>{p.day}</div>
      <div className="text-[13px] text-tinta-2">{p.month}</div>
    </div>
  );
}

/** Círculo com a inicial do barbeiro (ou tracejado no "Tanto faz"). */
export function BarberAvatar({ initial, dashed = false }: { initial?: string; dashed?: boolean }) {
  if (dashed) return <span aria-hidden className="size-12 rounded-full border-2 border-dashed border-campo" />;
  return (
    <span aria-hidden className="flex size-12 items-center justify-center rounded-full bg-topo font-condensed text-[22px] font-bold text-tinta">
      {initial}
    </span>
  );
}

/** Linha de serviço: nome, duração, preço e "Agendar". */
export function ServiceRow({ name, durationMin, priceCents, href, action = "Agendar" }: { name: string; durationMin: number; priceCents: number; href: string; action?: string }) {
  return (
    <li className="flex items-center gap-3 border-b border-linha py-3.5">
      <div className="min-w-0 flex-1">
        <div className="text-[17px] font-semibold">{name}</div>
        <div className="text-sm text-tinta-2">{durationMin} min</div>
      </div>
      <MoneyValue cents={priceCents} size="md" className="shrink-0 font-bold" />
      <Link href={href} className={pillClass("primaria")} aria-label={`${action} ${name}`}>
        {action}
      </Link>
    </li>
  );
}
