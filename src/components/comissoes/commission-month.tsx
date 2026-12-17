// Comissão de um barbeiro no mês (server component, sem regra de negócio): resumo de serviços,
// produtos e clube (bruto, líquido e comissão), pendente e pago, ritmo contra o mês passado e o
// detalhe por comanda e por assinante. Usado em "Minha comissão" e em Comissões (dono).

import Link from "next/link";
import { ChangeLine, Line, LineList, reaisInt } from "@/components/numeros/parts";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { StatusBadge } from "@/components/ui-barber/notice";
import { SectionTitle } from "@/components/ui-barber/screen-top";
import { SectionColumns } from "@/components/ui-barber/section-columns";
import type { CommissionPart } from "@/domain/commission";
import { monthName } from "@/domain/periods";
import { formatDayShortBR, formatTimeBR } from "@/lib/dates";
import { formatBps } from "@/lib/money";
import type { CommissionMonthView } from "@/server/commissions";

function PartCard({ title, part, bps, empty }: { title: string; part: CommissionPart; bps: number | null; empty: string }) {
  return (
    <section className="space-y-2 rounded-md border border-linha bg-cartao p-3.5" aria-label={title}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-semibold">{title}</h3>
        {bps !== null && <span className="text-sm text-tinta-2">{formatBps(bps)}</span>}
      </div>
      {part.count === 0 ? (
        <p className="text-sm text-tinta-2">{empty}</p>
      ) : (
        <LineList>
          <Line label="Bruto" value={<MoneyValue cents={part.grossCents} />} />
          <Line label="Líquido (base)" muted value={<MoneyValue cents={part.netCents} />} />
          <Line label="Comissão" strong value={<MoneyValue cents={part.commissionCents} className="font-semibold" />} />
        </LineList>
      )}
    </section>
  );
}

export function CommissionMonth({ view, today, self }: { view: CommissionMonthView; today: string; self: boolean }) {
  const { summary: s, rule, pace } = view;
  const previous = monthName(pace.previousMonthKey, today);
  const paceText =
    pace.changePercent === null
      ? pace.previousCents === 0
        ? `Sem comissão em ${previous} para comparar.`
        : null
      : `${Math.abs(pace.changePercent)}% ${pace.changePercent >= 0 ? "a mais" : "a menos"} que ${previous}${pace.partial ? " no mesmo trecho do mês" : ""} (${reaisInt(pace.previousCents)}).`;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-tinta bg-cartao p-3.5">
          <span className="block text-sm text-tinta-2">Pendente</span>
          <MoneyValue cents={s.pendingCents} size="xl" condensed className="font-bold" />
        </div>
        <div className="rounded-md border border-linha bg-cartao p-3.5">
          <span className="block text-sm text-tinta-2">Pago</span>
          <MoneyValue cents={s.paidCents} size="xl" condensed className="font-bold" />
        </div>
      </div>
      <div className="space-y-1">
        <p>
          Total no mês: <MoneyValue cents={s.totalCents} className="font-semibold" />
          {rule ? (
            <span className="text-tinta-2">
              {" "}
              · {formatBps(rule.serviceBps)} em serviços e clube, {formatBps(rule.productBps)} em produtos
            </span>
          ) : null}
        </p>
        {paceText && <ChangeLine percent={pace.changePercent} text={`Ritmo: ${paceText}`} className="text-sm" />}
        <p className="text-sm text-tinta-2">
          A base é o líquido: o valor cobrado (com desconto) menos a taxa da maquininha
          {rule?.deductProductCost ? "; no produto, também o custo" : ""}. A % fica congelada quando a comanda é finalizada.
        </p>
      </div>

      <SectionColumns max={3}>
        <PartCard title="Serviços" part={s.services} bps={rule?.serviceBps ?? null} empty="Nenhum serviço no mês." />
        <PartCard title="Produtos" part={s.products} bps={rule?.productBps ?? null} empty="Nenhum produto no mês." />
        <PartCard title="Clube (mensalidades)" part={s.club} bps={rule?.serviceBps ?? null} empty={self ? "Nenhuma mensalidade de assinante seu." : "Nenhuma mensalidade de assinante dele."} />
      </SectionColumns>

      <section aria-labelledby="detalhe" className="space-y-2">
        <SectionTitle id="detalhe">Por comanda e assinante</SectionTitle>
        {view.details.length === 0 ? (
          <p className="text-tinta-2">Nada ainda em {monthName(view.monthKey, today)}.</p>
        ) : (
          <ul className="border-t border-linha">
            {view.details.map((d) => (
              <li key={d.id} className="flex items-start justify-between gap-3 border-b border-linha py-3">
                <div className="min-w-0">
                  <div className="font-semibold">
                    {d.appointmentId ? (
                      <Link href={`/b/comanda/${d.appointmentId}`} className="underline-offset-4 hover:underline">
                        {d.who}
                      </Link>
                    ) : (
                      d.who
                    )}
                  </div>
                  <div className="text-sm text-tinta-2">
                    {formatDayShortBR(d.dayKey)}
                    {d.at ? ` ${formatTimeBR(d.at)}` : ""} · {d.what}
                  </div>
                  <div className="text-[0.8125rem] text-tinta-2">
                    base <MoneyValue cents={d.serviceNetCents + d.productNetCents} /> de <MoneyValue cents={d.serviceGrossCents + d.productGrossCents} />
                  </div>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <MoneyValue cents={d.amountCents} className="font-semibold" />
                  <StatusBadge tone={d.status === "PAID" ? "ok" : "neutro"}>{d.status === "PAID" ? "Paga" : "Pendente"}</StatusBadge>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
