import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Section } from "@/components/parts";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PaymentBadge } from "@/components/ui-barber/payment";
import { formatTimeBR } from "@/lib/dates";
import type { DayVisitView } from "@/server/closing";

/**
 * Comandas fechadas do dia (recolhido); tocar abre a comanda (ou o detalhe da visita do histórico).
 * `historyLaunch`: mostra o atalho para lançar visita do histórico (dias passados).
 */
export function DayVisits({ visits, dayKey, historyLaunch = true }: { visits: DayVisitView[]; dayKey: string; historyLaunch?: boolean }) {
  return (
    <Section
      title="Comandas do dia"
      count={visits.length}
      action={
        historyLaunch ? (
          <Link href={`/b/lancar?dia=${dayKey}`} className="inline-flex min-h-11 items-center font-semibold text-tinta underline underline-offset-4">
            Lançar visita do histórico neste dia
          </Link>
        ) : undefined
      }
    >
      {visits.length === 0 ? (
        <p className="text-tinta-2">Nenhuma comanda fechada neste dia.</p>
      ) : (
        <ul className="divide-y divide-linha">
          {visits.map((v) => (
            <li key={v.id}>
              <Link href={v.isComanda ? `/b/comanda/${v.id}` : `/b/visitas/${v.id}`} className="block py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">
                    <span className="tabular-nums">{formatTimeBR(v.performedAt)}</span> · {v.barberName}
                  </span>
                  <MoneyValue cents={v.totalCents} className="shrink-0 font-semibold" />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-tinta-2">
                  {v.itemsLabel ? <span className="truncate">{v.itemsLabel}</span> : <Badge variant="warning">a classificar</Badge>}
                  <PaymentBadge method={v.subscriptionVisit ? "CLUB" : v.paymentMethod} />
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
