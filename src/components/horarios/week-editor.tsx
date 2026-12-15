"use client";

// Semana de um barbeiro: cada dia aberto ou fechado, com uma ou mais faixas (ex.: 09:00–12:00 e
// 13:00–19:00). "Copiar para os outros dias abertos" repete as faixas. Envia o JSON da semana para
// saveWeekAction; a validação de verdade (sobreposição etc.) é no servidor e no banco.

import { useState } from "react";
import { X } from "lucide-react";
import { saveWeekAction } from "@/app/b/horarios/actions";
import { Switch } from "@/components/mais/form-parts";
import { bigActionClass, pillClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { WEEK_ORDER, WEEKDAY_NAMES } from "@/domain/work-week";
import { cn } from "@/lib/utils";

type Range = { start: string; end: string };
type Day = { weekday: number; open: boolean; ranges: Range[] };

const DEFAULT_RANGES: Range[] = [
  { start: "09:00", end: "12:00" },
  { start: "13:00", end: "19:00" },
];

const CLOSED_HINT: Record<number, string> = { 0: "Fechado (a confirmar)", 1: "Fechado" };

function summary(ranges: Range[]) {
  const parts = ranges.map((r) => `${r.start} às ${r.end}`);
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} e ${parts.at(-1)}`;
}

export function WeekEditor({ barberId, week }: { barberId: string; week: { weekday: number; ranges: Range[] }[] }) {
  const [days, setDays] = useState<Day[]>(() =>
    WEEK_ORDER.map((weekday) => {
      const ranges = week.find((d) => d.weekday === weekday)?.ranges ?? [];
      return { weekday, open: ranges.length > 0, ranges };
    }),
  );
  const [editing, setEditing] = useState<number | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const change = (weekday: number, fn: (d: Day) => Day) => setDays((list) => list.map((d) => (d.weekday === weekday ? fn(d) : d)));
  const template = () => days.find((d) => d.open && d.ranges.length > 0)?.ranges ?? DEFAULT_RANGES;

  function toggle(day: Day, open: boolean) {
    change(day.weekday, (d) => ({ ...d, open, ranges: open && d.ranges.length === 0 ? template().map((r) => ({ ...r })) : d.ranges }));
    setEditing(open ? day.weekday : null);
  }

  function copyToOthers(from: Day) {
    const others = days.filter((d) => d.open && d.weekday !== from.weekday);
    setDays((list) => list.map((d) => (d.open && d.weekday !== from.weekday ? { ...d, ranges: from.ranges.map((r) => ({ ...r })) } : d)));
    setCopied(others.length === 0 ? "Nenhum outro dia aberto." : `Copiado para ${others.map((d) => WEEKDAY_NAMES[d.weekday].toLowerCase()).join(", ")}.`);
  }

  const payload = JSON.stringify(days.map((d) => ({ weekday: d.weekday, ranges: d.open ? d.ranges : [] })));

  return (
    <form action={saveWeekAction.bind(null, barberId)} className="space-y-4">
      <input type="hidden" name="week" value={payload} />
      <ul className="border-t border-linha">
        {days.map((day) => {
          const name = WEEKDAY_NAMES[day.weekday];
          const isEditing = editing === day.weekday && day.open;
          return (
            <li key={day.weekday} className="space-y-2 border-b border-linha py-3">
              <div className="flex min-h-11 items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold">{name}</div>
                  <div className="text-sm text-tinta-2">{day.open ? summary(day.ranges) || "Sem faixa: fechado" : (CLOSED_HINT[day.weekday] ?? "Fechado")}</div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {day.open && !isEditing && (
                    <button type="button" onClick={() => setEditing(day.weekday)} className={pillClass("contorno", "text-[0.9375rem] font-normal")}>
                      Editar
                    </button>
                  )}
                  <label className="inline-flex min-h-11 cursor-pointer items-center px-1">
                    <Switch aria-label={`${name} aberto`} checked={day.open} onChange={(e) => toggle(day, e.currentTarget.checked)} />
                  </label>
                </div>
              </div>

              {isEditing && (
                <div className="space-y-2">
                  {day.ranges.map((r, i) => (
                    <div key={i} className="flex items-center gap-2">
                      <input
                        type="time"
                        step={300}
                        aria-label={`${name}, início da faixa ${i + 1}`}
                        value={r.start}
                        onChange={(e) => change(day.weekday, (d) => ({ ...d, ranges: d.ranges.map((x, j) => (j === i ? { ...x, start: e.target.value } : x)) }))}
                        className={cn(fieldClass, "h-11 min-w-0 flex-1 px-2")}
                      />
                      <span className="text-tinta-2">às</span>
                      <input
                        type="time"
                        step={300}
                        aria-label={`${name}, fim da faixa ${i + 1}`}
                        value={r.end}
                        onChange={(e) => change(day.weekday, (d) => ({ ...d, ranges: d.ranges.map((x, j) => (j === i ? { ...x, end: e.target.value } : x)) }))}
                        className={cn(fieldClass, "h-11 min-w-0 flex-1 px-2")}
                      />
                      <button
                        type="button"
                        aria-label={`Tirar a faixa ${i + 1} de ${name.toLowerCase()}`}
                        onClick={() => change(day.weekday, (d) => ({ ...d, ranges: d.ranges.filter((_, j) => j !== i) }))}
                        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-tinta-2 hover:bg-cartao"
                      >
                        <X aria-hidden className="size-5" />
                      </button>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => change(day.weekday, (d) => ({ ...d, ranges: [...d.ranges, { start: "13:00", end: "19:00" }] }))}
                      className={pillClass("contorno", "font-normal")}
                    >
                      + Faixa
                    </button>
                    <button type="button" onClick={() => copyToOthers(day)} className={pillClass("contorno", "font-normal")}>
                      Copiar para os outros dias abertos
                    </button>
                  </div>
                  {copied && (
                    <p role="status" className="text-sm text-tinta-2">
                      {copied}
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <button type="submit" className={bigActionClass("primaria")}>
        Salvar horários
      </button>
    </form>
  );
}
