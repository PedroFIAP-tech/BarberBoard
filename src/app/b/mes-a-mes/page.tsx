import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Download } from "lucide-react";
import { RecorteNav, decimalBR, hrefWith, wholeBR } from "@/components/numeros/parts";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { Notice } from "@/components/ui-barber/notice";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { MONTHLY_LINES, type MonthlyValues } from "@/domain/monthly";
import { monthName } from "@/domain/periods";
import { toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { cn } from "@/lib/utils";
import { hasOwnerAccess } from "@/domain/roles";
import { requireStaff } from "@/server/auth/session";
import { ensureRecurringExpenses } from "@/server/expenses";
import { getMonthlyView, listActiveBarbers, monthsForTable } from "@/server/numbers";

export const metadata: Metadata = { title: "Mês a mês · Barbearia PH" };

const MONTH_SHORT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export default function MesAMesPage({ searchParams }: PageProps<"/b/mes-a-mes">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop title="Mês a mês" back={{ href: "/b/numeros", label: "Números" }} />
          <p className="mt-6 text-tinta-2">Carregando…</p>
        </>
      }
    >
      <Monthly searchParams={searchParams} />
    </Suspense>
  );
}

function cellText(line: (typeof MONTHLY_LINES)[number], values: MonthlyValues): string {
  const v = values[line.key];
  if (v === null) return "—";
  if (line.unit === "percent") return `${v}%`;
  if (line.unit === "count") return v.toLocaleString("pt-BR");
  return line.key.startsWith("tm") ? decimalBR(v) : wholeBR(v);
}

async function Monthly({ searchParams }: { searchParams: PageProps<"/b/mes-a-mes">["searchParams"] }) {
  const session = await requireStaff();
  const params = await searchParams;
  await connection();
  const today = toDayKeyBR(new Date());
  const currentYear = Number(today.slice(0, 4));
  const yearParam = typeof params.ano === "string" && /^\d{4}$/.test(params.ano) ? Number(params.ano) : null;
  const year = yearParam !== null && yearParam >= 2000 && yearParam <= currentYear ? yearParam : null;
  const db = getDb();
  await ensureRecurringExpenses(db, today);
  const barbers = await listActiveBarbers(db);
  const barberId = barbers.find((b) => b.id === params.recorte)?.id ?? null;
  const { table, notes } = await getMonthlyView(db, { months: monthsForTable({ year, currentMonthKey: today.slice(0, 7) }), barberId, today });
  const last = table.months[table.months.length - 1];
  const recorte = barberId ?? undefined;

  const ranges = [
    { label: "Últimos 6 meses", href: hrefWith("/b/mes-a-mes", { recorte }), active: year === null },
    { label: String(currentYear), href: hrefWith("/b/mes-a-mes", { recorte, ano: String(currentYear) }), active: year === currentYear },
    { label: String(currentYear - 1), href: hrefWith("/b/mes-a-mes", { recorte, ano: String(currentYear - 1) }), active: year === currentYear - 1 },
  ];
  const exportYear = year ?? currentYear;
  const exportDate = exportYear === currentYear ? today : `${exportYear}-12-31`;

  return (
    <div className="space-y-6">
      <ScreenTop title="Mês a mês" back={{ href: hrefWith("/b/numeros", { recorte }), label: "Números" }}>
        <RecorteNav basePath="/b/mes-a-mes" params={{ ano: year === null ? undefined : String(year) }} barbers={barbers} selected={barberId} />
        <nav aria-label="Meses">
          <ul className="grid grid-cols-3 gap-1.5">
            {ranges.map((r) => (
              <li key={r.label}>
                <Link
                  href={r.href}
                  aria-current={r.active ? "page" : undefined}
                  className="flex min-h-11 items-center justify-center rounded-full border border-contorno px-2 text-center text-sm leading-tight text-tinta-2 hover:text-tinta aria-[current=page]:border-tinta aria-[current=page]:font-semibold aria-[current=page]:text-tinta"
                >
                  {r.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </ScreenTop>

      <section className="space-y-2.5">
        <p className="text-tinta-2">Arraste a tabela pro lado. A média usa os meses fechados.</p>
        {barberId !== null && <p className="text-sm text-tinta-2">No recorte por barbeiro não há recorrência (a mensalidade é da Unidade).</p>}
        <div className="-mr-4 overflow-x-auto border-t border-linha sm:-mr-6" tabIndex={0} role="region" aria-label="Tabela mês a mês">
          <table className="border-collapse text-[0.9375rem] whitespace-nowrap">
            <thead>
              <tr className="text-[0.8125rem] text-tinta-2">
                <th scope="col" className="sticky left-0 z-10 bg-fundo py-2.5 pr-3 text-left font-medium">
                  <span className="sr-only">Indicador</span>
                </th>
                {table.months.map((m) => (
                  <th key={m.monthKey} scope="col" className={cn("px-3 py-2.5 text-right font-medium", !m.closed && "font-semibold text-tinta")}>
                    {MONTH_SHORT[Number(m.monthKey.slice(5, 7)) - 1]}
                    {m.monthKey.slice(0, 4) !== today.slice(0, 4) && <span className="text-tinta-2">/{m.monthKey.slice(2, 4)}</span>}
                  </th>
                ))}
                <th scope="col" className="py-2.5 pr-5 pl-3 text-right font-medium">
                  Média
                </th>
              </tr>
            </thead>
            <tbody>
              {MONTHLY_LINES.map((line) => {
                const strong = line.key === "totalCents";
                const divider = line.key === "totalCents" || line.key === "tmGeneralCents";
                return (
                  <tr key={line.key} className={cn("border-t", divider ? "border-campo" : "border-linha")}>
                    <th scope="row" className={cn("sticky left-0 z-10 bg-fundo py-2.5 pr-3 text-left", strong ? "font-bold" : "font-medium")}>
                      {line.label}
                    </th>
                    {table.months.map((m) => (
                      <td key={m.monthKey} className={cn("px-3 py-2.5 text-right", strong ? "font-bold" : !m.closed && "font-semibold")}>
                        {cellText(line, m)}
                      </td>
                    ))}
                    <td className={cn("py-2.5 pr-5 pl-3 text-right text-tinta-2", strong && "font-bold")}>{table.average ? cellText(line, table.average) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="text-sm text-tinta-2">Valores em reais. TM = ticket médio (total do grupo ÷ clientes, com os de clube).</p>
      </section>

      {table.closedCount === 0 && (
        <Notice tone="neutro" title="Ainda sem mês fechado">
          A média aparece quando houver um mês completo.
        </Notice>
      )}

      {last && notes.length > 0 && (
        <section className="flex flex-col gap-1.5 rounded-md border border-linha bg-cartao p-4">
          <span className="font-semibold">O que mudou em {monthName(last.monthKey, today)}</span>
          <span className="text-tinta-2">{notes.join(" ")}</span>
        </section>
      )}

      {hasOwnerAccess(session.role) && (
        <a
          href={hrefWith("/b/numeros/exportar", { periodo: "ano", data: exportDate, recorte })}
          download
          className={bigActionClass("contorno", "min-h-[52px] text-base")}
        >
          <Download aria-hidden className="size-5" />
          Baixar planilha de {exportYear}
        </a>
      )}
    </div>
  );
}
