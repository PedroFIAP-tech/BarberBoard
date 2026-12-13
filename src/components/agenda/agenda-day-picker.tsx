"use client";

// Seletor de dia da Agenda: como o DayStepper do topo, mas deixa ir para os dias futuros (a agenda
// mostra o que está marcado). A data no meio abre o calendário; "Hoje" volta para o dia de hoje.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatDayShortBR, shiftDayKey } from "@/lib/dates";

const arrow = "inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-campo text-tinta hover:bg-tinta/10";

export function AgendaDayPicker({ basePath, dayKey, today, params = {} }: { basePath: string; dayKey: string; today: string; params?: Record<string, string> }) {
  const router = useRouter();
  const href = (day: string) => `${basePath}?${new URLSearchParams({ ...params, dia: day }).toString()}`;
  const isToday = dayKey === today;
  const label = `${isToday ? "Hoje, " : ""}${formatDayShortBR(dayKey)}`;

  return (
    <div className="flex items-center gap-2">
      <Link href={href(shiftDayKey(dayKey, -1))} aria-label="Dia anterior" className={arrow}>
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
      <Link href={href(shiftDayKey(dayKey, 1))} aria-label="Próximo dia" className={arrow}>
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
