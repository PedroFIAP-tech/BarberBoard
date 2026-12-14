"use client";

// Seletor de dia da Agenda: como o DayStepper do topo, mas deixa ir para os dias futuros (a agenda
// mostra o que está marcado). A data no meio abre o calendário; "Hoje" volta para o dia de hoje.
// Na Semana, as setas andam 7 dias e o meio mostra o intervalo ("13 a 19 de dez").

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatDayShortBR, shiftDayKey } from "@/lib/dates";

const arrow = "inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-campo text-tinta hover:bg-tinta/10";

export function AgendaDayPicker({
  basePath,
  dayKey,
  today,
  params = {},
  stepDays = 1,
  label: customLabel,
}: {
  basePath: string;
  dayKey: string;
  today: string;
  params?: Record<string, string>;
  /** Quantos dias cada seta anda (Semana: 7). */
  stepDays?: number;
  /** Texto do meio no lugar do dia (Semana: o intervalo). */
  label?: string;
}) {
  const router = useRouter();
  const href = (day: string) => `${basePath}?${new URLSearchParams({ ...params, dia: day }).toString()}`;
  const isToday = dayKey === today;
  const label = customLabel ?? `${isToday ? "Hoje, " : ""}${formatDayShortBR(dayKey)}`;
  const unit = stepDays === 7 ? "semana" : "dia";

  return (
    <div className="flex items-center gap-2">
      <Link href={href(shiftDayKey(dayKey, -stepDays))} aria-label={unit === "semana" ? "Semana anterior" : "Dia anterior"} className={arrow}>
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
      <label className="relative flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-full px-2 text-center hover:bg-tinta/10 has-focus-visible:outline-3 has-focus-visible:outline-tinta">
        <span className="text-lg font-semibold first-letter:uppercase">{label}</span>
        <input
          type="date"
          value={dayKey}
          onChange={(e) => e.target.value && router.push(href(e.target.value))}
          aria-label={`Escolher o dia (agora: ${label})`}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
      <Link href={href(shiftDayKey(dayKey, stepDays))} aria-label={unit === "semana" ? "Próxima semana" : "Próximo dia"} className={arrow}>
        <ChevronRight aria-hidden className="size-5" />
      </Link>
      {!isToday && (
        <Link href={href(today)} className="inline-flex min-h-11 shrink-0 items-center rounded-full px-2 font-semibold underline underline-offset-4">
          Hoje
        </Link>
      )}
    </div>
  );
}
