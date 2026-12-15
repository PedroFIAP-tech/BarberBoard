// Seletor de dia das telas do barbeiro (Agenda, Comandas, Caixa, Lançar): setas de 44 px e, no meio, o
// dia mostrado com o ícone do calendário, que abre o mês. Navega por link: /rota?dia=aaaa-mm-dd (+ outros
// parâmetros). Na Semana da Agenda as setas andam 7 dias e o meio mostra o intervalo.

import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { DayPickerLink } from "@/components/calendar/date-picker";
import { formatDayShortBR, shiftDayKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

const arrow = "inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-campo text-tinta hover:bg-tinta/10";

export function DayStepper({
  basePath,
  dayKey,
  today,
  params = {},
  max,
  stepDays = 1,
  label: customLabel,
  loadUrl,
}: {
  basePath: string;
  dayKey: string;
  today: string;
  /** Outros parâmetros da URL a manter (ex.: { barbeiro: "abc" }). */
  params?: Record<string, string>;
  /** Último dia que dá para abrir (Caixa e Lançar: hoje). Sem ele, vai para o futuro. */
  max?: string;
  /** Quantos dias cada seta anda (Semana: 7). */
  stepDays?: 1 | 7;
  /** Texto do meio no lugar do dia (Semana: o intervalo). */
  label?: string;
  /** De onde vem a lotação mostrada no calendário (ver calendarLoadUrl). */
  loadUrl?: string;
}) {
  const href = (day: string) => `${basePath}?${new URLSearchParams({ ...params, dia: day }).toString()}`;
  const isToday = dayKey === today;
  const label = customLabel ?? `${isToday ? "Hoje, " : ""}${formatDayShortBR(dayKey)}`;
  const [prevLabel, nextLabel] = stepDays === 7 ? ["Semana anterior", "Próxima semana"] : ["Dia anterior", "Próximo dia"];
  const next = shiftDayKey(dayKey, stepDays);

  return (
    <div className="flex items-center gap-2">
      <Link href={href(shiftDayKey(dayKey, -stepDays))} aria-label={prevLabel} className={arrow}>
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
      <DayPickerLink basePath={basePath} params={params} value={dayKey} max={max} loadUrl={loadUrl} label={`Abrir calendário (agora: ${label})`}>
        {label}
      </DayPickerLink>
      {!max || next <= max ? (
        <Link href={href(next)} aria-label={nextLabel} className={arrow}>
          <ChevronRight aria-hidden className="size-5" />
        </Link>
      ) : (
        <span aria-hidden className={cn(arrow, "pointer-events-none opacity-30")}>
          <ChevronRight className="size-5" />
        </span>
      )}
      {!isToday && (
        <Link href={href(today)} className="inline-flex min-h-11 shrink-0 items-center rounded-full px-2 font-semibold underline underline-offset-4">
          Hoje
        </Link>
      )}
    </div>
  );
}
