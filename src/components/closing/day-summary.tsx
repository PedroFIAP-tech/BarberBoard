// Blocos do Fechamento do dia (só exibição): total que entrou, barra do poste, de onde veio,
// por barbeiro e taxas da maquininha.

import Link from "next/link";
import type { DaySummary } from "@/domain/closing";
import type { PoleSegment } from "@/domain/pole";
import { plural } from "@/lib/labels";
import { Row, RowList, Section } from "@/components/parts";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PoleBar, PoleLegend } from "@/components/ui-barber/pole-bar";
import { PAYMENT_STYLE } from "@/components/ui-barber/payment-style";
import { SectionTitle } from "@/components/ui-barber/screen-top";

/** "Entrou hoje": total de 104 px, clientes · ticket médio · líquido, barra do poste e legenda. */
export function DayTotals({ summary, segments, isToday }: { summary: DaySummary; segments: PoleSegment[]; isToday: boolean }) {
  return (
    <section aria-labelledby="entrou" className="space-y-4">
      <div>
        <h2 id="entrou" className="font-condensed text-[22px] leading-7 font-bold">
          {isToday ? "Entrou hoje" : "Entrou no dia"}
        </h2>
        <MoneyValue cents={summary.groups.grossCents} size="total" className="block font-bold" />
      </div>
      <dl className="grid grid-cols-3 gap-2 border-y border-linha py-3">
        <div>
          <dt className="text-sm text-navalha-texto">Clientes</dt>
          <dd className="font-condensed text-[28px] leading-8 font-semibold">{summary.visitCount}</dd>
        </div>
        <div>
          <dt className="text-sm text-navalha-texto">Ticket médio</dt>
          <dd>
            <MoneyValue cents={summary.tickets.generalCents} size="lg" />
          </dd>
        </div>
        <div>
          <dt className="text-sm text-navalha-texto">Líquido</dt>
          <dd>
            <MoneyValue cents={summary.netCents} size="lg" />
          </dd>
        </div>
      </dl>
      <PoleBar segments={segments} />
      <PoleLegend byPayment={summary.byPayment} segments={segments} />
    </section>
  );
}

/** "De onde veio": Serviço, Extra, Produto e A classificar (com link para classificar). */
export function RevenueSources({ summary }: { summary: DaySummary }) {
  const { groups } = summary;
  return (
    <section aria-labelledby="de-onde" className="space-y-1">
      <SectionTitle id="de-onde">De onde veio</SectionTitle>
      <RowList>
        <Row title="Serviço" value={<MoneyValue cents={groups.serviceCents} />} />
        <Row title="Extra" value={<MoneyValue cents={groups.extraCents} />} />
        <Row title="Produto" value={<MoneyValue cents={groups.productCents} />} />
        {(groups.unclassifiedCents > 0 || summary.pendingCount > 0) && (
          <Row
            title={
              <span>
                A classificar{" "}
                <Link href="/classificar" className="ml-1 font-semibold text-couro underline underline-offset-4">
                  classificar {summary.pendingCount}
                </Link>
              </span>
            }
            value={<MoneyValue cents={groups.unclassifiedCents} />}
          />
        )}
      </RowList>
    </section>
  );
}

/** "Por barbeiro": um cartão por barbeiro com valor, clientes e ticket. */
export function BarberCards({ summary, barbers }: { summary: DaySummary; barbers: { id: string; name: string }[] }) {
  const byId = new Map(summary.byBarber.map((b) => [b.barberId, b]));
  return (
    <section aria-labelledby="por-barbeiro" className="space-y-2">
      <SectionTitle id="por-barbeiro">Por barbeiro</SectionTitle>
      <ul className="grid grid-cols-2 gap-2">
        {barbers.map((barber) => {
          const t = byId.get(barber.id);
          return (
            <li key={barber.id} className="rounded-md border border-linha bg-toalha p-3">
              <p className="font-semibold">{barber.name}</p>
              <MoneyValue cents={t?.grossCents ?? 0} size="lg" className="block" />
              <p className="text-sm text-navalha-texto">{plural(t?.count ?? 0, "cliente")}</p>
              <p className="text-sm text-navalha-texto">
                ticket <MoneyValue cents={t?.ticketCents ?? 0} />
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Taxas da maquininha por forma: taxa e líquido (recolhido). */
export function FeesSection({ summary }: { summary: DaySummary }) {
  return (
    <Section title="Taxas da maquininha">
      <p className="text-sm text-navalha-texto">À direita, o líquido de cada forma (recebido menos a taxa).</p>
      <RowList>
        {summary.byPayment.map((p) => (
          <Row
            key={p.method}
            title={`${PAYMENT_STYLE[p.method].label} · ${plural(p.count, "visita")}`}
            value={<MoneyValue cents={p.netCents} />}
            detail={
              <>
                recebido <MoneyValue cents={p.grossCents} /> · taxa <MoneyValue cents={p.feeCents} />
              </>
            }
          />
        ))}
        <Row title="Total de taxas" value={<MoneyValue cents={summary.feeCents} />} />
      </RowList>
    </Section>
  );
}
