"use client";

// Seletor de dia do topo carvão: setas de 44 px e a data no meio ("Hoje, ter 3 de nov"),
// que abre o calendário. Navega por link: /rota?dia=aaaa-mm-dd (+ outros parâmetros).

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { formatDayShortBR, shiftDayKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

const arrow = "inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-talco/60 text-espuma hover:bg-espuma/10";

export function DayStepper({
  basePath,
  dayKey,
  today,
  params = {},
}: {
  basePath: string;
  dayKey: string;
  today: string;
  /** Outros parâmetros da URL a manter (ex.: { barbeiro: "abc" }). */
  params?: Record<string, string>;
}) {
  const router = useRouter();
  const href = (day: string) => {
    const query = new URLSearchParams({ ...params, dia: day });
    return `${basePath}?${query.toString()}`;
  };
  const isToday = dayKey === today;
  const label = `${isToday ? "Hoje, " : ""}${formatDayShortBR(dayKey)}`;

  return (
    <div className="flex items-center gap-2">
      <Link href={href(shiftDayKey(dayKey, -1))} aria-label="Dia anterior" className={arrow}>
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
      <label className="relative flex min-h-11 flex-1 cursor-pointer items-center justify-center rounded-full px-2 text-center hover:bg-espuma/10 has-focus-visible:outline-3 has-focus-visible:outline-espuma">
        <span className="text-lg font-semibold first-letter:uppercase">{label}</span>
        <input
          type="date"
          value={dayKey}
          max={today}
          onChange={(e) => e.target.value && router.push(href(e.target.value))}
          aria-label={`Escolher o dia (agora: ${label})`}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
      {dayKey < today ? (
        <Link href={href(shiftDayKey(dayKey, 1))} aria-label="Próximo dia" className={arrow}>
          <ChevronRight aria-hidden className="size-5" />
        </Link>
      ) : (
        <span aria-hidden className={cn(arrow, "pointer-events-none opacity-30")}>
          <ChevronRight className="size-5" />
        </span>
      )}
    </div>
  );
}
