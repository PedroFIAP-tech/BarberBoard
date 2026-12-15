import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ClientTop } from "@/components/client/parts";
import { PillLink } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice, StatusBadge } from "@/components/ui-barber/notice";
import { BigStat, SectionTitle } from "@/components/ui-barber/screen-top";
import { cutsLeft, savingsCents, situationLabel, subscriptionSituation } from "@/domain/subscription";
import { formatDayKeyBR, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { getSession } from "@/server/auth/session";
import { listActivePlans, singleCutPriceCents, type ShopPlan } from "@/server/shop";
import { activeSubscriptionOf, type ActiveSubscription } from "@/server/subscriptions";

export const metadata: Metadata = { title: "Clube PH · Barbearia PH" };

export default function ClubePage() {
  return (
    <div className="space-y-6">
      <ClientTop back="/" title="Clube PH" big stripe>
        <p className="max-w-xs text-tinta-2">Paga uma vez por mês e vem cortar sem passar no caixa.</p>
      </ClientTop>
      <Suspense fallback={<p className="text-tinta-2">Carregando o clube…</p>}>
        <Clube />
      </Suspense>
    </div>
  );
}

async function Clube() {
  await connection(); // situação depende de hoje
  const db = getDb();
  const session = await getSession();
  const customerId = session?.role === "CLIENT" ? session.customerId : null;
  const [plans, cutPrice, subscription] = await Promise.all([
    listActivePlans(db),
    singleCutPriceCents(db),
    customerId ? activeSubscriptionOf(db, customerId) : null,
  ]);
  const today = toDayKeyBR(new Date());

  return (
    <>
      {subscription && <MySubscription sub={subscription} today={today} />}

      <section aria-label="Planos" className="space-y-3">
        {plans.length === 0 && <Notice>O clube ainda não está aberto. Pergunte ao barbeiro na sua próxima visita.</Notice>}
        {plans.map((plan, i) => (
          <PlanCard key={plan.id} plan={plan} cutPrice={cutPrice} highlight={i === 0} subscribed={subscription !== null} />
        ))}
      </section>

      <section aria-labelledby="como-funciona" className="space-y-2">
        <SectionTitle id="como-funciona">Como funciona</SectionTitle>
        <ol className="list-decimal space-y-1.5 pl-6">
          <li>Assina com o barbeiro e paga a mensalidade na barbearia.</li>
          <li>Agenda normal pelo app, sem pagar no dia.</li>
          <li>Os cortes do plano valem dentro do mês da mensalidade.</li>
        </ol>
      </section>
    </>
  );
}

function PlanCard({ plan, cutPrice, highlight, subscribed }: { plan: ShopPlan; cutPrice: number | null; highlight: boolean; subscribed: boolean }) {
  const economy = cutPrice !== null ? savingsCents(plan.priceCents, plan.cutsPerCycle, cutPrice) : null;
  return (
    <div className={highlight ? "space-y-2.5 rounded-md border-[3px] border-tinta bg-cartao p-4" : "space-y-2.5 rounded-md border border-linha bg-cartao p-4"}>
      {highlight && <span className="inline-block rounded-full bg-linha px-2.5 py-0.5 text-[0.8125rem] font-semibold">Disponível agora</span>}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-[1.75rem] leading-8 font-bold">{plan.name}</h2>
        <span className="whitespace-nowrap">
          <MoneyValue cents={plan.priceCents} size="lg" className="font-bold" />
          <span className="text-tinta-2">/mês</span>
        </span>
      </div>
      <p className="text-tinta-2">
        {plan.cutsPerCycle} cortes no mês.
        {cutPrice !== null && economy !== null && (
          <>
            {" "}
            Avulso sairia <MoneyValue cents={plan.cutsPerCycle * cutPrice} />
            {economy > 0 ? (
              <>
                : você economiza <MoneyValue cents={economy} className="font-semibold text-tinta" />.
              </>
            ) : (
              "."
            )}
          </>
        )}{" "}
        Agenda pelo app e não paga no dia.
      </p>
      {!subscribed && (
        <Notice title="Assine com o barbeiro na sua próxima visita">
          O pagamento da mensalidade é feito na barbearia. Agende um horário e peça para entrar no clube.
        </Notice>
      )}
      {!subscribed && <PillLink href="/agendar" className="w-full min-h-12">Agendar um horário</PillLink>}
    </div>
  );
}

function MySubscription({ sub, today }: { sub: ActiveSubscription; today: string }) {
  const situation = subscriptionSituation(sub.dueKey, today);
  const left = cutsLeft(sub.cutsIncluded, sub.cutsUsed);
  return (
    <section aria-labelledby="minha-assinatura" data-surface="topo" className="space-y-3 rounded-md bg-topo p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="minha-assinatura" className="text-[1.625rem] leading-8 font-bold">
          Sua assinatura
        </h2>
        <StatusBadge tone={situation.kind === "OVERDUE" ? "alerta" : situation.kind === "OK" ? "ok" : "neutro"}>{situationLabel(situation, sub.dueKey)}</StatusBadge>
      </div>
      <p className="text-tinta-2">
        {sub.planName}, <MoneyValue cents={sub.priceCents} />
        /mês. Vence em {formatDayKeyBR(sub.dueKey)}.
      </p>
      <div className="grid grid-cols-2 gap-3">
        <BigStat value={sub.cutsUsed} label={sub.cutsUsed === 1 ? "corte usado" : "cortes usados"} />
        <BigStat value={left} label={left === 1 ? "corte restante" : "cortes restantes"} />
      </div>
      {situation.kind === "OVERDUE" && <p className="text-tinta-2">Mensalidade atrasada: acerte com o barbeiro na próxima visita.</p>}
      <Link href="/agendar" className="inline-flex min-h-11 items-center font-semibold underline">
        Agendar um corte
      </Link>
    </section>
  );
}
