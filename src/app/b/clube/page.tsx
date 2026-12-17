import type { Metadata } from "next";
import Link from "next/link";
import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { Suspense } from "react";
import { cancelSubscriptionAction, registerPaymentAction, savePlanAction, setResponsibleAction, togglePlanAction } from "@/app/b/clube/actions";
import { DateField } from "@/components/calendar/date-picker";
import { PaymentSubmitButtons } from "@/components/clube/payment-submit";
import { chipClass, Field, FlashNotice } from "@/components/mais/form-parts";
import { BigActionLink, bigActionClass, pillClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { StatusBadge } from "@/components/ui-barber/notice";
import { BigStat, ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { SectionColumns } from "@/components/ui-barber/section-columns";
import { waMeLink } from "@/domain/phone";
import { paymentDayLimits } from "@/domain/subscription";
import { formatMonthLongBR, monthKeyOf, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { plural } from "@/lib/labels";
import { formatCentsForInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { requireOwner } from "@/server/auth/session";
import { clubStats, listPlans, listSubscribers, type PlanRow, type SubscriberRow } from "@/server/club-admin";
import { listActiveBarbers, type BarberOption } from "@/server/numbers";

export const metadata: Metadata = { title: "Clube e assinantes · Barbearia PH" };

const FILTERS = [
  { key: "todos", label: "Todos" },
  { key: "atrasados", label: "Atrasados" },
  { key: "vencendo", label: "Vencendo" },
  { key: "em-dia", label: "Em dia" },
] as const;
type FilterKey = (typeof FILTERS)[number]["key"];
const FILTER_KIND = { atrasados: "OVERDUE", vencendo: "DUE_SOON", "em-dia": "OK" } as const;

export default function ClubePage({ searchParams }: PageProps<"/b/clube">) {
  return (
    <Suspense fallback={<ScreenTop title="Clube PH" back={{ href: "/b/mais", label: "Mais" }} stripe />}>
      <Club searchParams={searchParams} />
    </Suspense>
  );
}

/** "dia 18" no mês de hoje; "dia 18/01" em outro mês. */
function dayLabel(key: string, todayKey: string) {
  return key.slice(0, 7) === todayKey.slice(0, 7) ? `dia ${Number(key.slice(8))}` : `dia ${key.slice(8)}/${key.slice(5, 7)}`;
}

function cutsLabel(s: SubscriberRow) {
  const used = s.cutsUsed === 0 ? "nenhum usado" : `${s.cutsUsed} de ${s.cutsIncluded} ${s.cutsUsed === 1 ? "usado" : "usados"}`;
  return `${plural(s.cutsIncluded, "corte")}, ${used}`;
}

function detail(s: SubscriberRow, today: string) {
  if (s.situation === "OVERDUE") return `${cutsLabel(s)}, venceu ${dayLabel(s.dueKey, today)}`;
  if (s.situation === "DUE_SOON") return `${cutsLabel(s)}, vence ${dayLabel(s.dueKey, today)}`;
  return `${cutsLabel(s)}, ${s.lastPaidKey ? `pago ${dayLabel(s.lastPaidKey, today)}` : `vence ${dayLabel(s.dueKey, today)}`}`;
}

async function Club({ searchParams }: { searchParams: PageProps<"/b/clube">["searchParams"] }) {
  await requireOwner();
  const sp = await searchParams;
  await connection();
  const today = toDayKeyBR(new Date());
  const db = getDb();
  const [stats, subscribers, plans, barbers] = await Promise.all([clubStats(db, today), listSubscribers(db, today), listPlans(db), listActiveBarbers(db)]);
  const filter: FilterKey = FILTERS.some((f) => f.key === sp.filtro) ? (sp.filtro as FilterKey) : "todos";
  const shown = filter === "todos" ? subscribers : subscribers.filter((s) => s.situation === FILTER_KIND[filter]);
  const overdue = subscribers.filter((s) => s.situation === "OVERDUE").length;
  const monthName = formatMonthLongBR(monthKeyOf(today)).replace(/ de \d{4}$/, "");
  const planLine = plans
    .filter((p) => p.activeSubscribers > 0)
    .map((p) => `${p.activeSubscribers} no plano ${p.name} (${formatMoney(p.priceCents)} por mês)`)
    .join("; ");

  return (
    <div className="space-y-6">
      <ScreenTop title="Clube PH" back={{ href: "/b/mais", label: "Mais" }} stripe>
        <div className="grid grid-cols-2 gap-2">
          <BigStat value={<span className="text-[2.5rem] leading-none">{stats.activeCount}</span>} label="assinantes ativos" />
          <BigStat value={<MoneyValue cents={stats.paymentsMonthCents} size="xl" className="font-bold" />} label={`mensalidades em ${monthName}`} />
        </div>
        {planLine && <p className="text-sm text-tinta-2">{planLine}.</p>}
      </ScreenTop>

      <FlashNotice ok={sp.ok} erro={sp.erro} />

      <p className="rounded-md border border-linha bg-cartao px-4 py-3.5 text-[0.9375rem] text-tinta-2">
        Mensalidade entra como <strong className="text-tinta">Recorrência</strong> nos Números, separada do caixa do dia. A visita do assinante entra
        como <strong className="text-tinta">Clube</strong>, sem cobrar.
      </p>

      <BigActionLink href="/b/clube/novo">Adicionar assinante</BigActionLink>

      <SectionColumns max={2}>
        <section aria-labelledby="assinantes" className="space-y-2">
          <SectionTitle id="assinantes" action={overdue > 0 ? <span className="text-sm text-tinta-2">{plural(overdue, "atrasado")}</span> : undefined}>
            Assinantes
          </SectionTitle>
          <nav aria-label="Filtrar assinantes" className="flex flex-wrap gap-1.5">
            {FILTERS.map((f) => (
              <Link key={f.key} href={f.key === "todos" ? "/b/clube" : `/b/clube?filtro=${f.key}`} aria-current={f.key === filter ? "page" : undefined} className={chipClass(f.key === filter, "text-sm")}>
                {f.label}
              </Link>
            ))}
          </nav>
          <ul className="border-t border-linha">
            {shown.map((s, i) => (
              <SubscriberItem key={s.id} subscriber={s} today={today} open={s.situation === "OVERDUE" && i === 0} barbers={barbers} />
            ))}
            {shown.length === 0 && <li className="border-b border-linha py-3 text-tinta-2">{subscribers.length === 0 ? "Ninguém assina ainda." : "Ninguém nesta situação."}</li>}
          </ul>
        </section>

        <section aria-labelledby="planos" className="space-y-2">
          <SectionTitle id="planos">Planos</SectionTitle>
          <ul className="border-t border-linha">
            {plans.map((p) => (
              <PlanItem key={p.id} plan={p} />
            ))}
          </ul>
          <details className="rounded-md border border-linha bg-cartao">
            <summary className="flex min-h-12 cursor-pointer list-none items-center px-4 font-semibold [&::-webkit-details-marker]:hidden">+ Novo plano</summary>
            <div className="border-t border-linha p-4">
              <PlanForm />
            </div>
          </details>
        </section>
      </SectionColumns>
    </div>
  );
}

function formatMoney(cents: number) {
  const reais = cents / 100;
  return Number.isInteger(reais) ? `R$ ${reais}` : `R$ ${formatCentsForInput(cents)}`;
}

function SubscriberItem({ subscriber: s, today, open, barbers }: { subscriber: SubscriberRow; today: string; open: boolean; barbers: BarberOption[] }) {
  const tone = s.situation === "OVERDUE" ? "alerta" : s.situation === "OK" ? "ok" : "neutro";
  return (
    <li className="border-b border-linha">
      <details open={open} className="group">
        <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-2.5 py-3 [&::-webkit-details-marker]:hidden">
          <div className="min-w-0">
            <div className="font-semibold">{s.customerName}</div>
            <div className="text-sm text-tinta-2">{detail(s, today)}</div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <StatusBadge tone={tone}>{s.label}</StatusBadge>
            {s.situation === "OVERDUE" && <span className="text-[0.8125rem] text-tinta-2 group-open:hidden">Registrar pagamento</span>}
          </div>
        </summary>
        <div className="space-y-3 pb-4">
          <form action={registerPaymentAction.bind(null, s.id)} className="space-y-2 rounded-md border border-linha bg-cartao p-3">
            <input type="hidden" name="requestId" value={randomUUID()} />
            <div className="flex justify-between gap-2">
              <span>Registrar pagamento</span>
              <MoneyValue cents={s.priceCents} className="font-semibold" />
            </div>
            <DateField label="Pago em" name="paidDay" defaultValue={today} {...paymentDayLimits(s.cycleStartKey, today)} labelClassName="text-sm text-tinta-2" />
            <PaymentSubmitButtons />
            <p className="text-sm text-tinta-2">
              {s.planName}. Ciclo atual até {s.dueKey.slice(8)}/{s.dueKey.slice(5, 7)}.
            </p>
          </form>
          <form action={setResponsibleAction.bind(null, s.id)} className="flex flex-wrap items-end gap-2">
            <label className="min-w-0 flex-1 space-y-1">
              <span className="block text-sm text-tinta-2">Barbeiro responsável (comissão da mensalidade)</span>
              <select name="responsibleBarberId" required defaultValue={s.responsibleBarberId ?? ""} className={fieldClass}>
                <option value="" disabled>
                  Sem responsável
                </option>
                {barbers.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className={pillClass("contorno", "font-normal")}>
              Salvar
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            {s.whatsapp && (
              <a href={waMeLink(s.whatsapp, `Oi, ${s.customerName.split(" ")[0]}! Aqui é da Barbearia PH, sobre a mensalidade do clube.`)} target="_blank" rel="noopener" className={pillClass("contorno", "font-normal")}>
                Chamar no WhatsApp
              </a>
            )}
            <Link href={`/b/clientes/${s.customerId}`} className={pillClass("contorno", "font-normal")}>
              Ver cliente
            </Link>
          </div>
          <details>
            <summary className="flex min-h-11 cursor-pointer list-none items-center text-[0.9375rem] text-tinta-2 underline underline-offset-4 [&::-webkit-details-marker]:hidden">
              Cancelar assinatura…
            </summary>
            <form action={cancelSubscriptionAction.bind(null, s.id)} className="mt-2 space-y-2 rounded-md border border-alerta bg-alerta-fundo p-3">
              <p>{s.customerName} sai do clube. As mensalidades já pagas continuam nos números.</p>
              <button type="submit" className={bigActionClass("contorno", "min-h-12 text-base")}>
                Confirmar o cancelamento
              </button>
            </form>
          </details>
        </div>
      </details>
    </li>
  );
}

function PlanForm({ plan }: { plan?: PlanRow }) {
  return (
    <form action={savePlanAction} className="space-y-3">
      {plan && <input type="hidden" name="id" value={plan.id} />}
      <Field label="Nome">
        <input name="name" required maxLength={60} defaultValue={plan?.name ?? ""} placeholder="Ex.: 2 cortes por mês" className={fieldClass} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Preço por mês (R$)">
          <input name="price" required inputMode="decimal" defaultValue={plan ? formatCentsForInput(plan.priceCents) : ""} className={fieldClass} />
        </Field>
        <Field label="Cortes por mês">
          <input name="cuts" required inputMode="numeric" defaultValue={plan?.cutsPerCycle ?? 2} className={fieldClass} />
        </Field>
      </div>
      <Field label="O que inclui" optional>
        <input name="description" maxLength={120} defaultValue={plan?.description ?? ""} className={fieldClass} />
      </Field>
      <button type="submit" className={pillClass("primaria", "w-full min-h-[52px]")}>
        Salvar plano
      </button>
    </form>
  );
}

function PlanItem({ plan: p }: { plan: PlanRow }) {
  return (
    <li className="border-b border-linha">
      <details className="group">
        <summary className={cn("flex min-h-14 cursor-pointer list-none items-center gap-2.5 py-2 [&::-webkit-details-marker]:hidden", !p.active && "text-tinta-2")}>
          <div className="min-w-0 flex-1">
            <div className="font-semibold">
              {p.name} {!p.active && <StatusBadge>desativado</StatusBadge>}
            </div>
            <div className="text-sm text-tinta-2">
              {p.description ?? plural(p.cutsPerCycle, "corte")} · {plural(p.activeSubscribers, "assinante")}
            </div>
          </div>
          <MoneyValue cents={p.priceCents} className="font-semibold" />
          <span className="inline-flex min-h-11 items-center px-1 text-[0.9375rem]">Editar</span>
        </summary>
        <div className="mb-4 space-y-2 rounded-md border border-linha bg-cartao p-4">
          <PlanForm plan={p} />
          <form action={togglePlanAction.bind(null, p.id, !p.active)}>
            <button type="submit" className="min-h-11 w-full text-[0.9375rem] text-tinta-2 underline underline-offset-4">
              {p.active ? "Desativar plano (quem assina continua)" : "Reativar plano"}
            </button>
          </form>
          <p className="text-sm text-tinta-2">Mudar o preço vale para as próximas mensalidades.</p>
        </div>
      </details>
    </li>
  );
}
