// Blocos do Caixa do dia (só exibição): "Entrou hoje" no topo preto com clientes, ticket de quem
// pagou, líquido e a barra do poste; comandas abertas; por barbeiro; taxas da maquininha.

import Link from "next/link";
import type { CashDayTotals } from "@/domain/cash-day";
import type { PoleSegment } from "@/domain/pole";
import { plural } from "@/lib/labels";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PoleBar, PoleLegend } from "@/components/ui-barber/pole-bar";
import { PAYMENT_STYLE } from "@/components/ui-barber/payment-style";
import { SectionTitle } from "@/components/ui-barber/screen-top";

/** Dentro do topo preto: total de 104 px, clientes · ticket de quem pagou · líquido, barra do poste e legenda. */
export function CashTop({ cash, segments, isToday }: { cash: CashDayTotals; segments: PoleSegment[]; isToday: boolean }) {
  return (
    <section aria-labelledby="entrou" className="space-y-4 pt-3 lg:grid lg:grid-cols-2 lg:items-end lg:gap-x-10 lg:space-y-0">
      <div className="space-y-4">
        <div>
          <p id="entrou" className="text-tinta-topo">
            {isToday ? "Entrou hoje" : "Entrou no dia"}
          </p>
          <MoneyValue cents={cash.entrouCents} size="total" className="block font-bold" />
        </div>
        <div className="flex flex-wrap gap-x-7 gap-y-3">
          <div>
            <p className="font-condensed text-[1.75rem] leading-none font-bold">{cash.clients}</p>
            <p className="text-sm text-tinta-topo">{cash.clients === 1 ? "cliente" : "clientes"}</p>
          </div>
          <div>
            <MoneyValue cents={cash.ticketCents} size="lg" className="block leading-none font-bold" />
            <p className="text-sm text-tinta-topo">ticket de quem pagou</p>
          </div>
          <div>
            <MoneyValue cents={cash.netCents} size="lg" className="block leading-none font-bold" />
            <p className="text-sm text-tinta-topo">líquido</p>
          </div>
        </div>
      </div>
      <p className="sr-only">Ticket médio de quem pagou: o que entrou dividido pelos clientes que pagaram (visita de clube fica fora).</p>
      {/* Desktop: a barra das formas de pagamento fica ao lado do total. */}
      <div className="space-y-4">
        <PoleBar segments={segments} className="mt-2" />
        <PoleLegend byPayment={cash.byMethod} segments={segments} />
      </div>
    </section>
  );
}

/** "N comandas ainda abertas (R$ X)" com o link para a agenda do dia. */
export function OpenComandasNotice({ count, totalCents, dayKey }: { count: number; totalCents: number; dayKey: string }) {
  return (
    <div role="status" className="space-y-2.5 rounded-xl border border-contorno bg-cartao-alto px-4 py-3.5">
      <p>
        <strong>{plural(count, "comanda ainda aberta", "comandas ainda abertas")}</strong> (<MoneyValue cents={totalCents} />
        ). Finalize antes de fechar o caixa: {count === 1 ? "ela só entra" : "elas só entram"} no total depois de {count === 1 ? "paga" : "pagas"}.
      </p>
      <Link
        href={`/b/comandas?dia=${dayKey}&barbeiro=todos&filtro=abertas`}
        className="inline-flex min-h-11 items-center rounded-full bg-acao px-4.5 font-semibold text-acao-tinta hover:bg-branco"
      >
        Ver comandas abertas
      </Link>
    </div>
  );
}

/** "Por barbeiro": entrou, clientes e ticket de quem pagou. */
export function BarberCashCards({ cash, barbers }: { cash: CashDayTotals; barbers: { id: string; name: string }[] }) {
  const byId = new Map(cash.byBarber.map((b) => [b.barberId, b]));
  return (
    <section aria-labelledby="por-barbeiro" className="space-y-3">
      <SectionTitle id="por-barbeiro">Por barbeiro</SectionTitle>
      <ul className="grid grid-cols-2 gap-3">
        {barbers.map((barber) => {
          const t = byId.get(barber.id);
          return (
            <li key={barber.id} className="rounded-md border border-linha bg-cartao p-4">
              <p className="font-semibold">{barber.name}</p>
              <MoneyValue cents={t?.entrouCents ?? 0} size="xl" className="mt-1.5 block font-bold" />
              <p className="text-sm text-tinta-2">
                {plural(t?.clients ?? 0, "cliente")}, ticket <MoneyValue cents={t?.ticketCents ?? 0} />
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** "Taxas da maquininha − R$ 4,78"; abre o detalhe por forma. */
export function FeesLine({ cash }: { cash: CashDayTotals }) {
  return (
    <details className="group text-sm text-tinta-2">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span>
          Taxas da maquininha <span aria-hidden className="ml-1 inline-block transition-transform group-open:rotate-90">›</span>
        </span>
        <span>
          − <MoneyValue cents={cash.feeCents} />
        </span>
      </summary>
      <ul className="border-t border-linha">
        {cash.byMethod.map((m) => (
          <li key={m.method} className="flex items-center justify-between gap-3 border-b border-linha py-2">
            <span>
              {PAYMENT_STYLE[m.method].label} · {plural(m.count, "pagamento")}
            </span>
            <span className="text-right">
              taxa <MoneyValue cents={m.feeCents} /> · líquido <MoneyValue cents={m.netCents} />
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
