import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { connection } from "next/server";
import { Suspense } from "react";
import { createSubscriberAction } from "@/app/b/clube/actions";
import { DateField } from "@/components/calendar/date-picker";
import { PaymentSubmitButtons } from "@/components/clube/payment-submit";
import { chipClass, Field, FlashNotice } from "@/components/mais/form-parts";
import { pillClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { formatWhatsAppBR } from "@/domain/phone";
import { paymentDayLimits } from "@/domain/subscription";
import { toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { cn } from "@/lib/utils";
import { requireOwner } from "@/server/auth/session";
import { customersWithoutSubscription, listPlans } from "@/server/club-admin";
import { listActiveBarbers } from "@/server/numbers";
import { FORM_COLUMN } from "@/components/ui-barber/section-columns";

export const metadata: Metadata = { title: "Novo assinante · Barbearia PH" };

export default function NovoAssinantePage({ searchParams }: PageProps<"/b/clube/novo">) {
  return (
    <Suspense fallback={<ScreenTop title="Novo assinante" back={{ href: "/b/clube", label: "Clube" }} compact />}>
      <NewSubscriber searchParams={searchParams} />
    </Suspense>
  );
}

async function NewSubscriber({ searchParams }: { searchParams: PageProps<"/b/clube/novo">["searchParams"] }) {
  await requireOwner();
  const sp = await searchParams;
  await connection();
  const q = typeof sp.q === "string" ? sp.q.slice(0, 60) : "";
  const today = toDayKeyBR(new Date());
  const db = getDb();
  const [customers, plans, barbers] = await Promise.all([customersWithoutSubscription(db, q), listPlans(db), listActiveBarbers(db)]);
  const active = plans.filter((p) => p.active);

  return (
    <div className={cn("space-y-5 pb-6", FORM_COLUMN)}>
      <ScreenTop title="Novo assinante" back={{ href: "/b/clube", label: "Clube" }} compact />
      <FlashNotice erro={sp.erro} />

      <form role="search" className="flex gap-2">
        <label className="sr-only" htmlFor="busca">
          Buscar cliente
        </label>
        <input id="busca" name="q" type="search" defaultValue={q} placeholder="Nome ou WhatsApp" className={cn(fieldClass, "flex-1")} />
        <button type="submit" className={pillClass("contorno")}>
          Buscar
        </button>
      </form>

      {active.length === 0 ? (
        <p className="text-tinta-2">Crie um plano ativo no Clube antes de adicionar assinantes.</p>
      ) : (
        <form action={createSubscriberAction} className="space-y-5">
          <input type="hidden" name="requestId" value={randomUUID()} />
          <input type="hidden" name="q" value={q} />

          <fieldset className="space-y-2">
            <legend className="mb-2">
              <SectionTitle>Cliente</SectionTitle>
            </legend>
            <ul className="border-t border-linha">
              {customers.map((c, i) => (
                <li key={c.id} className="border-b border-linha">
                  <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
                    <input type="radio" name="customerId" value={c.id} required defaultChecked={i === 0 && q.length > 0} className="size-5 accent-acao" />
                    <span className="min-w-0">
                      <span className="block font-semibold">{c.name}</span>
                      {c.whatsapp && <span className="block text-sm text-tinta-2">{formatWhatsAppBR(c.whatsapp)}</span>}
                    </span>
                  </label>
                </li>
              ))}
              {customers.length === 0 && <li className="border-b border-linha py-3 text-tinta-2">{q ? "Ninguém sem assinatura com essa busca." : "Todos os clientes já assinam."}</li>}
              <li className="border-b border-linha">
                <label className="flex min-h-14 cursor-pointer items-center gap-3 py-2">
                  <input type="radio" name="customerId" value="novo" required defaultChecked={customers.length === 0} className="size-5 accent-acao" />
                  <span className="font-semibold">Cliente novo</span>
                </label>
              </li>
            </ul>
            <div className="grid gap-3 rounded-md border border-linha bg-cartao p-3 sm:grid-cols-2">
              <p className="text-sm text-tinta-2 sm:col-span-2">Só para cliente novo:</p>
              <Field label="Nome">
                <input name="name" maxLength={80} autoComplete="off" className={fieldClass} />
              </Field>
              <Field label="WhatsApp" optional>
                <input name="whatsapp" inputMode="tel" maxLength={30} placeholder="(11) 90000-0000" className={fieldClass} />
              </Field>
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="mb-2">
              <SectionTitle>Plano</SectionTitle>
            </legend>
            <div className="flex flex-wrap gap-2">
              {active.map((p, i) => (
                <label key={p.id} className={cn(chipClass(false), "has-checked:bg-acao has-checked:font-semibold has-checked:text-acao-tinta has-focus-visible:ring-2 has-focus-visible:ring-tinta")}>
                  <input type="radio" name="planId" value={p.id} defaultChecked={i === 0} required className="sr-only" />
                  {p.name} · <MoneyValue cents={p.priceCents} />
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="mb-2">
              <SectionTitle>Barbeiro responsável</SectionTitle>
            </legend>
            <p className="text-sm text-tinta-2">Quem cuida deste assinante. Se ele tiver comissão, recebe a % de serviços sobre cada mensalidade, mesmo quando o assinante corta com outro.</p>
            <div className="flex flex-wrap gap-2">
              {barbers.map((b) => (
                <label key={b.id} className={cn(chipClass(false), "has-checked:bg-acao has-checked:font-semibold has-checked:text-acao-tinta has-focus-visible:ring-2 has-focus-visible:ring-tinta")}>
                  <input type="radio" name="responsibleBarberId" value={b.id} required className="sr-only" />
                  {b.name}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="mb-2">
              <SectionTitle>Primeira mensalidade</SectionTitle>
            </legend>
            <p className="text-sm text-tinta-2">O ciclo começa no dia do pagamento. Toque na forma de pagamento para adicionar.</p>
            <DateField label="Pago em" name="paidDay" defaultValue={today} {...paymentDayLimits(null, today)} />
            <PaymentSubmitButtons />
          </fieldset>
        </form>
      )}
    </div>
  );
}
