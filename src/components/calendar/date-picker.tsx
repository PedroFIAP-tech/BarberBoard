"use client";

// Calendário único do app: escolhe um dia ou um mês. No celular abre como painel embaixo; no desktop
// (>= 1024 px), como popover ao lado do botão. É um <dialog> nativo nos dois casos: foco preso dentro,
// Esc fecha e o foco volta para o botão. Regras (limites, dias desabilitados, teclado) em
// domain/date-picker.ts; o visual do dia é o do Mês da Agenda.
//
// - DayPickerLink / MonthPickerLink: navegam (?dia= / ?mes=). Sem `children`, é só o ícone.
// - DateField: campo de formulário (envia "aaaa-mm-dd" num input escondido).

import { CalendarDays, ChevronLeft, ChevronRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { LOAD_BG, LoadLegend, LoadMeter } from "@/components/agenda/load-calendar";
import { fieldClass } from "@/components/ui-barber/money-field";
import { dayText, disabledReason, monthLimits, monthsOfYear, moveDay, moveMonth, clampKey, shiftMonthOfDay, withinLimits, type DayMark, type DayMarks, type DayRules, type Limits } from "@/domain/date-picker";
import { monthWeeks, type LoadLevel } from "@/domain/month-load";
import { formatDayKeyBR, formatMonthLongBR, monthKeyOf, shiftMonthKey, toDayKeyBR } from "@/lib/dates";
import { cn } from "@/lib/utils";

/** Marcas prontas (`marks`) ou buscadas a cada mês mostrado (`loadUrl` + &mes=aaaa-mm → { days }). */
type DayOptions = Omit<DayRules, "marks"> & { marks?: DayMarks; loadUrl?: string };

const WEEKDAYS = [
  ["D", "domingo"],
  ["S", "segunda"],
  ["T", "terça"],
  ["Q", "quarta"],
  ["Q", "quinta"],
  ["S", "sexta"],
  ["S", "sábado"],
];
const focusRing = "focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-tinta";
const arrowClass = cn("inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-tinta/10 disabled:pointer-events-none disabled:opacity-30", focusRing);
const footClass = cn("inline-flex min-h-11 items-center rounded-full px-4 font-semibold hover:bg-tinta/10 disabled:pointer-events-none disabled:opacity-30", focusRing);

// ─── Moldura: painel no celular, popover no desktop ──────────────────────────

const GAP = 8;

/** Popover: embaixo do botão, ou em cima se não couber; nunca fora da janela. Botão largo: centralizado. */
function place(dialog: HTMLDialogElement, button: HTMLElement) {
  const b = button.getBoundingClientRect();
  const wanted = b.width > dialog.offsetWidth ? b.left + (b.width - dialog.offsetWidth) / 2 : b.right - dialog.offsetWidth;
  const left = Math.min(Math.max(GAP, wanted), window.innerWidth - dialog.offsetWidth - GAP);
  const below = b.bottom + GAP;
  const top = below + dialog.offsetHeight <= window.innerHeight - GAP ? below : Math.max(GAP, b.top - GAP - dialog.offsetHeight);
  dialog.style.setProperty("--x", `${left}px`);
  dialog.style.setProperty("--y", `${top}px`);
}

function CalendarTrigger({ label, className, children, body }: { label: string; className?: string; children: ReactNode; body: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const close = () => setOpen(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    dialog.showModal();
    const update = () => button.current && place(dialog, button.current);
    update();
    dialog.querySelector<HTMLElement>('[data-foco="1"]')?.focus({ preventScroll: true });
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, true);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update, true);
    };
  }, [open]);

  return (
    <>
      <button ref={button} type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)} className={className}>
        {children}
      </button>
      <dialog
        ref={ref}
        aria-label={label}
        onClose={(e) => {
          e.stopPropagation(); // no React o close sobe: fecharia também o painel (Sheet) em volta
          close();
        }}
        onClick={(e) => {
          if (e.target === ref.current) close(); // toque fora do painel
        }}
        className={cn(
          "m-0 mt-auto w-full max-w-none overflow-y-auto rounded-t-xl border border-contorno bg-cartao p-0 text-left text-base font-normal text-tinta backdrop:bg-topo/70",
          "lg:top-[var(--y)] lg:right-auto lg:bottom-auto lg:left-[var(--x)] lg:mt-0 lg:w-88 lg:rounded-xl lg:backdrop:bg-transparent",
        )}
      >
        {open && <div className="px-3 pt-2 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] lg:pb-2">{body(close)}</div>}
      </dialog>
    </>
  );
}

function Header({ title, unit, onPrev, onNext, hasPrev, hasNext }: { title: string; unit: "Mês" | "Ano"; onPrev: () => void; onNext: () => void; hasPrev: boolean; hasNext: boolean }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={onPrev} disabled={!hasPrev} aria-label={`${unit} anterior`} className={arrowClass}>
        <ChevronLeft aria-hidden className="size-5" />
      </button>
      <p aria-live="polite" className="min-w-0 flex-1 text-center text-lg font-semibold first-letter:uppercase">
        {title}
      </p>
      <button type="button" onClick={onNext} disabled={!hasNext} aria-label={`Próximo ${unit.toLowerCase()}`} className={arrowClass}>
        <ChevronRight aria-hidden className="size-5" />
      </button>
    </div>
  );
}

// ─── Dias ────────────────────────────────────────────────────────────────────

/** Lotação do mês mostrado; se a busca falhar, o calendário funciona sem as marcas. */
function useMonthMarks(month: string, marks: DayMarks | undefined, loadUrl: string | undefined): DayMarks | undefined {
  const [loaded, setLoaded] = useState<Record<string, DayMarks>>({});
  const missing = !!loadUrl && !loaded[month];
  useEffect(() => {
    if (!missing) return;
    const abort = new AbortController();
    fetch(`${loadUrl}&mes=${month}`, { signal: abort.signal })
      .then((r) => (r.ok ? r.json() : { days: {} }))
      .then((data: { days: DayMarks }) => setLoaded((all) => ({ ...all, [month]: data.days })))
      .catch(() => {});
    return () => abort.abort();
  }, [missing, loadUrl, month]);
  return loadUrl ? loaded[month] : marks;
}

const isLoad = (mark: DayMark | undefined): mark is LoadLevel => mark !== undefined && mark !== "livre" && mark !== "sem-horario";

function DayCalendar({ value, min, max, marks, loadUrl, disableClosed, onPick, onClear, onClose }: DayOptions & { value: string | null; onPick: (day: string) => void; onClear?: () => void; onClose: () => void }) {
  const [today] = useState(() => toDayKeyBR(new Date()));
  const limits: Limits = { min, max };
  const [focused, setFocused] = useState(() => clampKey(value ?? today, limits));
  const grid = useRef<HTMLTableElement>(null);
  const month = monthKeyOf(focused);
  const shownMarks = useMonthMarks(month, marks, loadUrl);
  const rules: DayRules = { ...limits, marks: shownMarks, disableClosed };
  const months = monthLimits(limits);
  const weeks = monthWeeks(month);
  // Sempre 6 semanas de altura: as setas e o rodapé não pulam ao trocar de mês.
  while (weeks.length < 6) weeks.push(Array.from({ length: 7 }, () => null));

  // Depois do teclado, o foco acompanha o dia (que pode estar em outro mês, só desenhado agora).
  const follow = useRef(false);
  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-dia="${focused}"]`)?.focus();
  }, [focused]);

  function onKeyDown(e: KeyboardEvent) {
    const next = moveDay(focused, e.key, limits);
    if (next === null) return;
    e.preventDefault();
    if (next === focused) return;
    follow.current = true;
    setFocused(next);
  }

  return (
    <div className="space-y-2">
      <Header
        title={formatMonthLongBR(month)}
        unit="Mês"
        hasPrev={withinLimits(shiftMonthKey(month, -1), months)}
        hasNext={withinLimits(shiftMonthKey(month, 1), months)}
        onPrev={() => setFocused(shiftMonthOfDay(focused, -1, limits))}
        onNext={() => setFocused(shiftMonthOfDay(focused, 1, limits))}
      />
      <table ref={grid} role="grid" aria-label={formatMonthLongBR(month)} onKeyDown={onKeyDown} className="w-full table-fixed border-separate border-spacing-0.5">
        <thead>
          <tr>
            {WEEKDAYS.map(([letter, name]) => (
              <th key={name} scope="col" abbr={name} className="text-center text-xs font-normal text-tinta-2">
                {letter}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeks.map((week, w) => (
            <tr key={w}>
              {week.map((day, i) => {
                if (!day) return <td key={i} className="h-11" />;
                const mark = shownMarks?.[day];
                const reason = disabledReason(day, rules);
                return (
                  <td key={day} className="p-0" aria-selected={day === value}>
                    <button
                      type="button"
                      data-dia={day}
                      data-foco={day === focused ? "1" : undefined}
                      tabIndex={day === focused ? 0 : -1}
                      aria-label={dayText(day, today, mark, reason)}
                      aria-current={day === today ? "date" : undefined}
                      // aria-disabled (e não disabled): o teclado passa por cima do dia e ouve o motivo.
                      aria-disabled={reason !== null || undefined}
                      onFocus={() => setFocused(day)}
                      onClick={() => {
                        if (reason === null) onPick(day);
                      }}
                      className={cn(
                        "flex min-h-11 w-full flex-col items-center justify-center gap-1 rounded-md tabular-nums",
                        focusRing,
                        isLoad(mark) && mark !== "vaga" ? LOAD_BG[mark] : "bg-cartao-alto",
                        reason ? "cursor-not-allowed text-tinta-2" : "hover:ring-2 hover:ring-tinta/40",
                        (reason === "antes" || reason === "depois") && "bg-transparent opacity-60",
                        // Como na Agenda: com a lotação à vista, o dia passado (sem lotação) fica esmaecido.
                        loadUrl && reason === null && day < today && "bg-transparent text-tinta-2",
                        day === value && "ring-2 ring-tinta",
                      )}
                    >
                      <span className={cn("text-sm leading-none", reason && reason !== "fechado" && "line-through", day === today && "font-bold underline underline-offset-4")}>{Number(day.slice(8))}</span>
                      {isLoad(mark) && <LoadMeter level={mark} />}
                      {mark === "livre" && <span aria-hidden className="size-1.5 rounded-full bg-tinta" />}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {loadUrl && <LoadLegend className="px-1" />}
      {marks && <BookingLegend />}
      <div className="flex items-center justify-between">
        <button type="button" disabled={disabledReason(today, rules) !== null} onClick={() => onPick(today)} className={footClass}>
          Hoje
        </button>
        {onClear && value && (
          <button type="button" onClick={onClear} className={footClass}>
            Limpar
          </button>
        )}
        <button type="button" onClick={onClose} className={footClass}>
          Fechar
        </button>
      </div>
    </div>
  );
}

function BookingLegend() {
  const box = "flex size-5 items-center justify-center rounded border border-contorno text-xs";
  return (
    <ul aria-label="Legenda" className="flex flex-wrap gap-x-4 gap-y-2 px-1 text-sm text-tinta-2">
      <li className="flex items-center gap-1.5">
        <span className={box}>
          <span aria-hidden className="size-1.5 rounded-full bg-tinta" />
        </span>
        Tem horário
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden className={cn(box, "line-through")}>
          1
        </span>
        Sem horário
      </li>
      <li className="flex items-center gap-1.5">
        <span className={cn(box, "hachurado")} />
        Fechado
      </li>
    </ul>
  );
}

// ─── Meses ───────────────────────────────────────────────────────────────────

const MONTH_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function MonthCalendarPicker({ value, min, max, onPick, onClose }: Limits & { value: string; onPick: (month: string) => void; onClose: () => void }) {
  const [current] = useState(() => monthKeyOf(toDayKeyBR(new Date())));
  const limits: Limits = { min, max };
  const [focused, setFocused] = useState(() => clampKey(value, limits));
  const grid = useRef<HTMLDivElement>(null);
  const year = focused.slice(0, 4);
  const years: Limits = { min: min?.slice(0, 4), max: max?.slice(0, 4) };

  const follow = useRef(false);
  useEffect(() => {
    if (!follow.current) return;
    follow.current = false;
    grid.current?.querySelector<HTMLElement>(`[data-mes="${focused}"]`)?.focus();
  }, [focused]);

  return (
    <div className="space-y-2">
      <Header
        title={year}
        unit="Ano"
        hasPrev={withinLimits(String(Number(year) - 1), years)}
        hasNext={withinLimits(String(Number(year) + 1), years)}
        onPrev={() => setFocused(clampKey(shiftMonthKey(focused, -12), limits))}
        onNext={() => setFocused(clampKey(shiftMonthKey(focused, 12), limits))}
      />
      <div
        ref={grid}
        role="group"
        aria-label={`Meses de ${year}`}
        onKeyDown={(e) => {
          const next = moveMonth(focused, e.key, limits);
          if (next === null) return;
          e.preventDefault();
          if (next === focused) return;
          follow.current = true;
          setFocused(next);
        }}
        className="grid grid-cols-3 gap-1.5"
      >
        {monthsOfYear(year).map((m, i) => {
          const off = !withinLimits(m, limits);
          return (
            <button
              key={m}
              type="button"
              data-mes={m}
              data-foco={m === focused ? "1" : undefined}
              tabIndex={m === focused ? 0 : -1}
              aria-label={`${formatMonthLongBR(m)}${off ? ": indisponível" : ""}`}
              aria-pressed={m === value}
              aria-disabled={off || undefined}
              onClick={() => {
                if (!off) onPick(m);
              }}
              className={cn(
                "min-h-12 rounded-md first-letter:uppercase",
                focusRing,
                off ? "cursor-not-allowed text-tinta-2 line-through opacity-60" : "bg-cartao-alto hover:ring-2 hover:ring-tinta/40",
                m === current && "font-bold underline underline-offset-4",
                m === value && "ring-2 ring-tinta",
              )}
            >
              <span className="inline-block first-letter:uppercase">{MONTH_SHORT[i]}</span>
            </button>
          );
        })}
      </div>
      <div className="flex items-center justify-between">
        <button type="button" disabled={!withinLimits(current, limits)} onClick={() => onPick(current)} className={footClass}>
          Este mês
        </button>
        <button type="button" onClick={onClose} className={footClass}>
          Fechar
        </button>
      </div>
    </div>
  );
}

// ─── Botões que navegam ──────────────────────────────────────────────────────

type LinkTarget = {
  basePath: string;
  /** Outros parâmetros da URL a manter. */
  params?: Record<string, string | null | undefined>;
};

function hrefOf({ basePath, params = {} }: LinkTarget, name: string, value: string) {
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v) query.set(k, v);
  query.set(name, value);
  return `${basePath}?${query.toString()}`;
}

const iconButton = cn("inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-campo text-tinta hover:bg-tinta/10", focusRing);
const textButton = cn("inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-full px-1 text-center hover:bg-tinta/10", focusRing);

function TriggerContent({ children }: { children?: ReactNode }) {
  return (
    <>
      <CalendarDays aria-hidden className="size-5 shrink-0" />
      {children && <span className="inline-block text-lg leading-tight font-semibold first-letter:uppercase">{children}</span>}
    </>
  );
}

/** Escolhe o dia e navega para ?dia=aaaa-mm-dd. `children` = texto ao lado do ícone (o dia mostrado). */
export function DayPickerLink({ basePath, params, value, label = "Abrir calendário", children, ...day }: LinkTarget & DayOptions & { value: string; label?: string; children?: ReactNode }) {
  const router = useRouter();
  return (
    <CalendarTrigger
      label={label}
      className={children ? textButton : iconButton}
      body={(close) => (
        <DayCalendar
          {...day}
          value={value}
          onClose={close}
          onPick={(d) => {
            close();
            if (d !== value) router.push(hrefOf({ basePath, params }, "dia", d), { scroll: false });
          }}
        />
      )}
    >
      <TriggerContent>{children}</TriggerContent>
    </CalendarTrigger>
  );
}

/** Escolhe o mês e navega. `param` "mes" = aaaa-mm; "data" (Números) e "dia" (Agenda) = o dia 1 do mês. */
export function MonthPickerLink({
  basePath,
  params,
  value,
  param = "mes",
  min,
  max,
  label = "Escolher o mês",
  children,
}: LinkTarget & Limits & { value: string; param?: "mes" | "data" | "dia"; label?: string; children?: ReactNode }) {
  const router = useRouter();
  return (
    <CalendarTrigger
      label={label}
      className={children ? textButton : iconButton}
      body={(close) => (
        <MonthCalendarPicker
          value={value}
          min={min}
          max={max}
          onClose={close}
          onPick={(m) => {
            close();
            router.push(hrefOf({ basePath, params }, param, param === "mes" ? m : `${m}-01`), { scroll: false });
          }}
        />
      )}
    >
      <TriggerContent>{children}</TriggerContent>
    </CalendarTrigger>
  );
}

// ─── Campo de formulário ─────────────────────────────────────────────────────

/**
 * Campo de data. Controlado (`value` + `onChange`) ou não (`defaultValue`). Com `clearable`, pode ficar
 * vazio. O estado sobrevive a um erro da action (o React limpa só os campos não controlados).
 */
export function DateField({
  label,
  name,
  value,
  defaultValue = "",
  onChange,
  clearable = false,
  labelClassName = "font-semibold",
  ...day
}: DayOptions & {
  label: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (day: string) => void;
  /** Pode ficar vazio (botão Limpar). */
  clearable?: boolean;
  labelClassName?: string;
}) {
  const [inner, setInner] = useState(defaultValue);
  const current = value ?? inner;
  const set = (d: string) => {
    setInner(d);
    onChange?.(d);
  };
  return (
    <div className="space-y-1.5">
      <span aria-hidden className={cn("block", labelClassName)}>
        {label}
      </span>
      {name && <input type="hidden" name={name} value={current} />}
      <CalendarTrigger
        label={`${label}: ${current ? formatDayKeyBR(current) : "escolher"}`}
        className={cn(fieldClass, "flex items-center justify-between gap-2 text-left", focusRing)}
        body={(close) => (
          <DayCalendar
            {...day}
            value={current || null}
            onClose={close}
            onPick={(d) => {
              set(d);
              close();
            }}
            onClear={
              clearable
                ? () => {
                    set("");
                    close();
                  }
                : undefined
            }
          />
        )}
      >
        <span className={cn("truncate", !current && "text-tinta-2")}>{current ? formatDayKeyBR(current) : "Escolher"}</span>
        <CalendarDays aria-hidden className="size-5 shrink-0" />
      </CalendarTrigger>
    </div>
  );
}
