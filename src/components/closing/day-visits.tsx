import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Section } from "@/components/parts";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PaymentBadge } from "@/components/ui-barber/payment";
import { formatTimeBR } from "@/lib/dates";
import type { DayVisitView } from "@/server/closing";

/** Visitas do dia (recolhido); tocar abre o detalhe. */
export function DayVisits({ visits, dayKey }: { visits: DayVisitView[]; dayKey: string }) {
  return (
    <Section
      title="Visitas do dia"
      count={visits.length}
      action={
        <Link href={`/visitas/nova?dia=${dayKey}`} className="inline-flex min-h-11 items-center font-semibold text-couro underline underline-offset-4">
          Lançar visita neste dia
        </Link>
      }
    >
      {visits.length === 0 ? (
        <p className="text-navalha-texto">Nenhuma visita neste dia.</p>
      ) : (
        <ul className="divide-y divide-linha">
          {visits.map((v) => (
            <li key={v.id}>
              <Link href={`/visitas/${v.id}`} className="block py-2.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">
                    <span className="tabular-nums">{formatTimeBR(v.performedAt)}</span> · {v.barberName}
                  </span>
                  <MoneyValue cents={v.totalCents} className="shrink-0 font-semibold" />
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-sm text-navalha-texto">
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
