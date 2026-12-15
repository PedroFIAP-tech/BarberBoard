// Lotação dos dias na Agenda: medidor de 3 partes (nunca só a cor), legenda, calendário do mês
// (mini no desktop, grande na visão Mês) e a faixa da semana do celular. Server Components.
// Cor só para "quase cheio" (âmbar) e "lotado" (vermelho): "com vaga" fica no cartão neutro, porque verde
// já é Pix no app. Dia passado não tem lotação: aparece esmaecido e neutro.

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { LOAD_LABELS, monthWeeks, type LoadLevel } from "@/domain/month-load";
import { formatDayShortBR, formatMonthLongBR, weekdayOfDayKey } from "@/lib/dates";
import { cn } from "@/lib/utils";

const FILLED: Record<LoadLevel, number> = { fechado: 0, vaga: 1, quase: 2, lotado: 3 };

export const LOAD_BG: Record<LoadLevel, string> = {
  vaga: "bg-cartao",
  quase: "bg-lotacao-quase",
  lotado: "bg-lotacao-lotado",
  fechado: "hachurado",
};

/** Medidor de lotação: 1, 2 ou 3 partes cheias (com vaga, quase cheio, lotado); fechado = traço. */
export function LoadMeter({ level, inverse = false, className }: { level: LoadLevel; inverse?: boolean; className?: string }) {
  if (level === "fechado") return <span aria-hidden className={cn("block h-1 w-5 rounded-full", inverse ? "bg-acao-tinta/50" : "bg-campo", className)} />;
  const [full, empty] = inverse ? ["bg-acao-tinta", "bg-acao-tinta/25"] : ["bg-tinta", "bg-tinta/25"];
  return (
    <span aria-hidden className={cn("flex gap-0.5", className)}>
      {[0, 1, 2].map((i) => (
        <span key={i} className={cn("h-1 w-1.5 rounded-full", i < FILLED[level] ? full : empty)} />
      ))}
    </span>
  );
}

export function LoadLegend({ className }: { className?: string }) {
  return (
    <ul aria-label="Legenda da lotação" className={cn("flex flex-wrap gap-x-4 gap-y-2 text-sm text-tinta-2", className)}>
      {(["vaga", "quase", "lotado", "fechado"] as const).map((level) => (
        <li key={level} className="flex items-center gap-1.5">
          <span className={cn("flex size-5 items-center justify-center rounded border border-contorno", LOAD_BG[level])}>
            <LoadMeter level={level} className={level === "fechado" ? "w-3" : undefined} />
          </span>
          {LOAD_LABELS[level]}
        </li>
      ))}
    </ul>
  );
}

const WEEKDAY_LETTERS = ["D", "S", "T", "Q", "Q", "S", "S"];
const WEEKDAY_NAMES = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

function dayLabel(day: string, level: LoadLevel | undefined, today: string) {
  return `${day === today ? "Hoje, " : ""}${formatDayShortBR(day)}${level ? `: ${LOAD_LABELS[level]}` : ""}`;
}

/** Calendário do mês com a lotação de cada dia; tocar num dia abre o Dia. */
export function MonthCalendar({
  monthKey,
  selected,
  today,
  loads,
  href,
  prevHref,
  nextHref,
  size = "mini",
}: {
  monthKey: string;
  selected: string;
  today: string;
  loads: Record<string, LoadLevel>;
  href: (day: string) => string;
  prevHref: string;
  nextHref: string;
  size?: "mini" | "grande";
}) {
  const big = size === "grande";
  return (
    <section aria-label={`Calendário de ${formatMonthLongBR(monthKey)}`} className="space-y-2">
      <div className="flex items-center gap-1">
        <p className={cn("min-w-0 flex-1 font-semibold first-letter:uppercase", big ? "text-lg" : "")}>{formatMonthLongBR(monthKey)}</p>
        <Link href={prevHref} aria-label="Mês anterior" className="inline-flex size-11 items-center justify-center rounded-full hover:bg-tinta/10">
          <ChevronLeft aria-hidden className="size-5" />
        </Link>
        <Link href={nextHref} aria-label="Próximo mês" className="inline-flex size-11 items-center justify-center rounded-full hover:bg-tinta/10">
          <ChevronRight aria-hidden className="size-5" />
        </Link>
      </div>
      <table className="w-full table-fixed border-separate border-spacing-1">
        <thead>
          <tr>
            {WEEKDAY_LETTERS.map((l, i) => (
              <th key={i} scope="col" abbr={WEEKDAY_NAMES[i]} className="text-xs font-normal text-tinta-2">
                {l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {monthWeeks(monthKey).map((week, w) => (
            <tr key={w}>
              {week.map((day, i) => {
                if (!day) return <td key={i} />;
                const past = day < today;
                const level = past ? undefined : loads[day];
                return (
                  <td key={day} className="p-0">
                    <Link
                      href={href(day)}
                      aria-label={dayLabel(day, level, today)}
                      aria-current={day === selected ? "date" : undefined}
                      className={cn(
                        "flex w-full flex-col items-center justify-center gap-1 rounded-md tabular-nums hover:outline-2 hover:outline-tinta/40",
                        big ? "min-h-16" : "min-h-11",
                        level ? LOAD_BG[level] : "bg-cartao",
                        past && "opacity-55",
                        day === selected && "outline-2 outline-tinta",
                      )}
                    >
                      <span className={cn(big ? "text-lg" : "text-sm", day === today ? "font-bold underline underline-offset-4" : "")}>{Number(day.slice(8))}</span>
                      {level && <LoadMeter level={level} />}
                    </Link>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/**
 * Celular, no padrão do App Barber: o mês (tocar abre a visão Mês) com setas que andam uma semana, e
 * a faixa dos 7 dias com a lotação de cada um.
 */
export function WeekStrip({
  days,
  selected,
  today,
  loads,
  href,
  monthLabel,
  monthHref,
  prevHref,
  nextHref,
  calendar,
}: {
  days: string[];
  selected: string;
  today: string;
  loads: Record<string, LoadLevel>;
  href: (day: string) => string;
  monthLabel: string;
  monthHref: string;
  prevHref: string;
  nextHref: string;
  /** Botão do calendário, ao lado das setas. */
  calendar?: ReactNode;
}) {
  return (
    <nav aria-label="Dias da semana" className="space-y-1">
      <div className="flex items-center">
        <Link href={prevHref} aria-label="Semana anterior" className="inline-flex size-11 items-center justify-center rounded-full hover:bg-tinta/10">
          <ChevronLeft aria-hidden className="size-5" />
        </Link>
        <Link href={monthHref} className="flex min-h-11 flex-1 items-center justify-center rounded-full font-semibold first-letter:uppercase hover:bg-tinta/10">
          <span className="first-letter:uppercase">{monthLabel}</span>
          <span className="sr-only"> (abrir o mês)</span>
        </Link>
        <Link href={nextHref} aria-label="Próxima semana" className="inline-flex size-11 items-center justify-center rounded-full hover:bg-tinta/10">
          <ChevronRight aria-hidden className="size-5" />
        </Link>
        {calendar}
      </div>
      <ul className="grid grid-cols-7 gap-1">
        {days.map((day) => {
          const past = day < today;
          const level = past ? undefined : loads[day];
          const active = day === selected;
          return (
            <li key={day}>
              <Link
                href={href(day)}
                aria-label={dayLabel(day, level, today)}
                aria-current={active ? "date" : undefined}
                className={cn(
                  "flex min-h-16 flex-col items-center justify-center gap-1 rounded-md tabular-nums",
                  active ? "bg-acao text-acao-tinta" : level ? LOAD_BG[level] : "bg-cartao",
                  past && !active && "opacity-55",
                )}
              >
                <span className={cn("text-xs", active ? "" : "text-tinta-2")}>{WEEKDAY_LETTERS[weekdayOfDayKey(day)]}</span>
                <span className={cn("text-lg leading-none font-semibold", day === today && "underline underline-offset-4")}>{Number(day.slice(8))}</span>
                {level && <LoadMeter level={level} inverse={active} />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
