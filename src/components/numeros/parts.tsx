// Peças das telas Números, Metas e Mês a mês: recorte (Unidade/barbeiro), período, barras e
// cartões. Só exibição; as contas vêm do domain/servidor. Funcionam sem JavaScript (links).

import Link from "next/link";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { MonthPickerLink } from "@/components/calendar/date-picker";
import { Segmented } from "@/components/ui-barber/segmented";
import { PERIOD_KINDS, hasNextPeriod, periodLabel, shiftPeriod, type Period, type PeriodKind } from "@/domain/periods";
import { monthKeyOf } from "@/lib/dates";
import { cn } from "@/lib/utils";

/** "R$ 9.798" (reais inteiros, arredondados): números grandes e listas, como no canvas. */
export function reaisInt(cents: number): string {
  const sign = cents < 0 ? "− " : "";
  return `${sign}R$ ${Math.round(Math.abs(cents) / 100).toLocaleString("pt-BR")}`;
}

/** "6.300" (tabela, sem "R$"). */
export const wholeBR = (cents: number) => Math.round(cents / 100).toLocaleString("pt-BR");

/** "52,36" (tabela, com centavos e sem "R$"). */
export const decimalBR = (cents: number) => (cents / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function hrefWith(basePath: string, params: Record<string, string | null | undefined>): string {
  const query = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
  const text = query.toString();
  return text ? `${basePath}?${text}` : basePath;
}

/** Unidade / Paulo / Luiz (ou barbeiros primeiro, como nas Metas). `recorte` = id ou "unidade". */
export function RecorteNav({
  basePath,
  params,
  barbers,
  selected,
  unitFirst = true,
  withUnit = true,
}: {
  basePath: string;
  params: Record<string, string | null | undefined>;
  barbers: { id: string; name: string }[];
  /** Id do barbeiro; null = Unidade. */
  selected: string | null;
  unitFirst?: boolean;
  withUnit?: boolean;
}) {
  const unit = { href: hrefWith(basePath, { ...params, recorte: "unidade" }), label: "Unidade", active: selected === null };
  const people = barbers.map((b) => ({ href: hrefWith(basePath, { ...params, recorte: b.id }), label: b.name, active: selected === b.id }));
  const options = withUnit ? (unitFirst ? [unit, ...people] : [...people, unit]) : people;
  return <Segmented label="Barbeiro" options={options} />;
}

const arrow = "inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-campo text-tinta hover:bg-tinta/10";

/**
 * Dia / Semana / Mês / Ano e as setas para o período anterior e o seguinte (nunca o futuro). O calendário
 * escolhe um mês e abre os números dele (visão Mês).
 */
export function PeriodNav({ period, today, params }: { period: Period; today: string; params: Record<string, string | null | undefined> }) {
  const href = (kind: PeriodKind, data: string) => hrefWith("/b/numeros", { ...params, periodo: kind, data });
  const prev = shiftPeriod(period, -1);
  const next = shiftPeriod(period, 1);
  return (
    <div className="space-y-3">
      <nav aria-label="Período">
        <ul className="grid grid-cols-4 gap-1.5">
          {PERIOD_KINDS.map((k) => (
            <li key={k.kind}>
              <Link
                href={href(k.kind, period.end < today ? period.end : today)}
                aria-current={k.kind === period.kind ? "page" : undefined}
                className="flex min-h-11 items-center justify-center rounded-full border border-contorno text-tinta-2 hover:text-tinta aria-[current=page]:border-tinta aria-[current=page]:font-semibold aria-[current=page]:text-tinta"
              >
                {k.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="flex items-center gap-2">
        <Link href={href(period.kind, prev.start)} aria-label="Período anterior" className={arrow}>
          <ChevronLeft aria-hidden className="size-5" />
        </Link>
        <MonthPickerLink
          basePath="/b/numeros"
          params={{ ...params, periodo: "mes" }}
          param="data"
          value={monthKeyOf(period.start)}
          max={monthKeyOf(today)}
          label={`Escolher o mês (agora: ${periodLabel(period, today)})`}
        >
          {periodLabel(period, today)}
        </MonthPickerLink>
        {hasNextPeriod(period, today) ? (
          <Link href={href(period.kind, next.end < today ? next.end : today)} aria-label="Próximo período" className={arrow}>
            <ChevronRight aria-hidden className="size-5" />
          </Link>
        ) : (
          <span aria-hidden className={cn(arrow, "pointer-events-none opacity-30")}>
            <ChevronRight className="size-5" />
          </span>
        )}
      </div>
    </div>
  );
}

/** Variação contra o período anterior ("24% a mais que novembro"). Alta em verde, queda neutra. */
export function ChangeLine({ percent, text, className }: { percent: number | null; text: string | null; className?: string }) {
  if (text === null || percent === null) return null;
  return <p className={cn("font-semibold", percent > 0 ? "text-ok" : "text-tinta-2", className)}>{text}</p>;
}

/** Cartão pequeno com rótulo em cima e número grande embaixo. */
export function StatCard({ label, children, size = "md" }: { label: ReactNode; children: ReactNode; size?: "md" | "sm" }) {
  return (
    <div className={cn("min-w-0 rounded-md border border-linha bg-cartao", size === "md" ? "p-3.5" : "p-3")}>
      <div className="text-sm text-tinta-2">{label}</div>
      <div className={cn("font-condensed leading-tight font-bold whitespace-nowrap", size === "md" ? "text-[1.875rem]" : "text-[1.625rem]")}>{children}</div>
    </div>
  );
}

/** Linha "De onde veio": rótulo, valor (%) e barra. */
export function ShareBar({ label, value, percent }: { label: string; value: string; percent: number }) {
  return (
    <div>
      <div className="flex justify-between gap-3">
        <span>{label}</span>
        <span className="font-semibold whitespace-nowrap">
          {value} ({percent}%)
        </span>
      </div>
      <div className="mt-1.5 h-2.5 rounded-full bg-cartao-alto" aria-hidden>
        <div className="h-2.5 rounded-full bg-tinta" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

/** "Mais pedidos": nome, barra proporcional ao maior e quantidade. */
export function RankBars({ items }: { items: { name: string; count: number }[] }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <ul className="space-y-2.5">
      {items.map((i) => (
        <li key={i.name} className="grid grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)_2.5rem] items-center gap-2.5">
          <span className="leading-tight">{i.name}</span>
          <div className="h-2.5 rounded-full bg-cartao-alto" aria-hidden>
            <div className="h-2.5 rounded-full bg-tinta" style={{ width: `${Math.round((i.count * 100) / max)}%` }} />
          </div>
          <span className="text-right font-semibold">{i.count}</span>
        </li>
      ))}
    </ul>
  );
}

const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const WEEKDAY_LONG = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

/** "Dias mais fortes": clientes por dia da semana (só os dias abertos ou com movimento). */
export function WeekdayBars({ weekdays, openWeekdays }: { weekdays: number[]; openWeekdays: number[] }) {
  // Ordem de terça... até segunda: a semana da barbearia (segunda fechada fica no fim, se aparecer).
  const order = [2, 3, 4, 5, 6, 0, 1].filter((w) => openWeekdays.includes(w) || weekdays[w] > 0);
  const max = Math.max(0, ...order.map((w) => weekdays[w]));
  const label = `Clientes por dia: ${order.map((w) => `${WEEKDAY_LONG[w]} ${weekdays[w]}`).join(", ")}`;
  return (
    <div>
      <div role="img" aria-label={label} className="grid h-36 items-end gap-2.5" style={{ gridTemplateColumns: `repeat(${order.length}, minmax(0, 1fr))` }}>
        {order.map((w) => {
          const top = max > 0 && weekdays[w] === max;
          return (
            <div key={w} className="flex h-full flex-col items-center justify-end gap-1.5">
              <span className={cn("text-[0.8125rem]", top ? "font-semibold text-tinta" : "text-tinta-2")}>{weekdays[w]}</span>
              <div
                className={cn("w-full rounded-t", top ? "bg-tinta" : "bg-tinta/40")}
                style={{ height: `${max === 0 ? 2 : Math.max(2, Math.round((weekdays[w] * 100) / max))}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1.5 grid gap-2.5 text-center text-sm text-tinta-2" style={{ gridTemplateColumns: `repeat(${order.length}, minmax(0, 1fr))` }}>
        {order.map((w) => (
          <span key={w} className={cn(max > 0 && weekdays[w] === max && "font-semibold text-tinta")}>
            {WEEKDAY_SHORT[w]}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Lista "rótulo ... valor" com divisórias (Entradas e saídas, Esperado até hoje). */
export function LineList({ children }: { children: ReactNode }) {
  return <div className="flex flex-col border-t border-linha">{children}</div>;
}

export function Line({ label, value, strong = false, muted = false }: { label: ReactNode; value: ReactNode; strong?: boolean; muted?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between gap-3 border-b border-linha", strong ? "py-3" : "py-2.5")}>
      <span className={cn("min-w-0", strong && "font-semibold", muted && "text-tinta-2")}>{label}</span>
      <span className={cn("shrink-0 whitespace-nowrap", strong && "font-condensed text-[1.625rem] font-bold")}>{value}</span>
    </div>
  );
}

/** Link-cartão (Metas do mês / Mês a mês). */
export function CardLink({ href, title, hint, strong = false }: { href: string; title: string; hint: string; strong?: boolean }) {
  return (
    <Link
      href={href}
      className={cn("flex min-h-[72px] min-w-0 flex-col justify-center rounded-md border px-3.5 hover:bg-cartao", strong ? "border-tinta" : "border-contorno")}
    >
      <span className="font-semibold">{title}</span>
      <span className="text-sm text-tinta-2">{hint}</span>
    </Link>
  );
}

/** "sobrancelha" → "sobrancelhas"; "selagem" → "selagens"; 1 fica no singular. */
export function pluralName(name: string, count: number): string {
  const lower = name.toLocaleLowerCase("pt-BR");
  if (count === 1) return lower;
  if (lower.endsWith("m")) return `${lower.slice(0, -1)}ns`;
  if (/[aeiouáéíóú]$/.test(lower)) return `${lower}s`;
  if (lower.endsWith("l")) return `${lower.slice(0, -1)}is`;
  return `${lower}es`;
}

/** Setas de mês (‹ Dezembro de 2026 ›) por link, com o calendário de meses no meio; não passa de `maxMonth`. */
export function MonthNav({ basePath, monthKey, label, prevMonth, nextMonth, maxMonth, params }: {
  basePath: string;
  monthKey: string;
  label: string;
  prevMonth: string;
  /** null = sem próximo (mês corrente). */
  nextMonth: string | null;
  maxMonth: string;
  params: Record<string, string | null | undefined>;
}) {
  return (
    <div className="flex items-center gap-2" data-mes={monthKey}>
      <Link href={hrefWith(basePath, { ...params, mes: prevMonth })} aria-label="Mês anterior" className={arrow}>
        <ChevronLeft aria-hidden className="size-5" />
      </Link>
      <MonthPickerLink basePath={basePath} params={params} value={monthKey} max={maxMonth} label={`Escolher o mês (agora: ${label})`}>
        {label}
      </MonthPickerLink>
      {nextMonth ? (
        <Link href={hrefWith(basePath, { ...params, mes: nextMonth })} aria-label="Próximo mês" className={arrow}>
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

/** "+ R$ 50" / "− R$ 110" (reais inteiros). */
export function signedReais(cents: number): string {
  if (Math.round(cents / 100) === 0) return "R$ 0";
  return `${cents > 0 ? "+" : "−"} R$ ${Math.round(Math.abs(cents) / 100).toLocaleString("pt-BR")}`;
}
