// "De onde veio" do Caixa do dia (só exibição): Serviço, Extra, Produto e A classificar.

import Link from "next/link";
import type { DaySummary } from "@/domain/closing";
import { Row, RowList } from "@/components/parts";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { SectionTitle } from "@/components/ui-barber/screen-top";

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
                <Link href="/b/classificar" className="ml-1 font-semibold text-tinta underline underline-offset-4">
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
