import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { updateCustomerAction } from "@/app/b/clientes/actions";
import { Field, FlashNotice } from "@/components/mais/form-parts";
import { pillClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { StatusBadge } from "@/components/ui-barber/notice";
import { ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { isMissing, lastVisitLabel, shortDayLabel, visitsLabel, whatsAppMessage } from "@/domain/customers";
import { formatWhatsAppBR, waMeLink } from "@/domain/phone";
import { formatTimeBR, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { requireStaff } from "@/server/auth/session";
import { getCustomerDetail } from "@/server/customers";
import { getShopSettings } from "@/server/schedule";
import { FORM_COLUMN } from "@/components/ui-barber/section-columns";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Cliente · Barbearia PH" };

const BOOKING_STATUS: Record<string, string> = {
  SCHEDULED: "agendado",
  IN_PROGRESS: "em atendimento",
  DONE: "atendido",
  NO_SHOW: "não veio",
  CANCELLED: "cancelado",
};

export default function ClientePage({ params, searchParams }: PageProps<"/b/clientes/[id]">) {
  return (
    <Suspense fallback={<ScreenTop title="Cliente" back={{ href: "/b/clientes", label: "Clientes" }} compact />}>
      <CustomerDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function CustomerDetail({ params, searchParams }: Pick<PageProps<"/b/clientes/[id]">, "params" | "searchParams">) {
  await requireStaff();
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  await connection();
  const db = getDb();
  const [c, shop] = await Promise.all([getCustomerDetail(db, id), getShopSettings(db)]);
  if (!c) notFound();
  const today = toDayKeyBR(new Date());
  const lastKey = c.lastVisitAt ? toDayKeyBR(c.lastVisitAt) : null;
  const missing = isMissing(lastKey, today);

  return (
    <div className={cn("space-y-6 pb-6", FORM_COLUMN)}>
      <ScreenTop title={c.name} back={{ href: "/b/clientes", label: "Clientes" }} compact>
        <p className="text-tinta-topo">
          {lastVisitLabel(lastKey, today)}
          {c.visitCount > 0 && `, ${visitsLabel(c.visitCount)}`}
          {c.visitCount > 0 && (
            <>
              {", "}
              <MoneyValue cents={c.totalCents} /> no total
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          {c.subscription && <StatusBadge>Clube: {c.subscription.plan.name}</StatusBadge>}
          {missing && <StatusBadge tone="alerta">Sumido</StatusBadge>}
        </div>
        {c.whatsapp && (
          <a href={waMeLink(c.whatsapp, whatsAppMessage(c.name, shop.name, missing))} target="_blank" rel="noopener" className={pillClass("primaria", "w-full sm:w-auto")}>
            WhatsApp {formatWhatsAppBR(c.whatsapp)}
          </a>
        )}
      </ScreenTop>

      <FlashNotice ok={sp.ok} erro={sp.erro} />

      <section aria-labelledby="comandas" className="space-y-2">
        <SectionTitle id="comandas">Últimas comandas</SectionTitle>
        <ul className="border-t border-linha">
          {c.comandas.map((a) => (
            <li key={a.id} className="flex min-h-14 items-center gap-3 border-b border-linha py-2">
              <span className="min-w-0 flex-1">
                <span className="block">
                  {shortDayLabel(toDayKeyBR(a.performedAt), today)}, {a.items.join(" + ") || "a classificar"}
                </span>
                <span className="block text-sm text-tinta-2">
                  com {a.barberName}
                  {a.open && " · aberta"}
                </span>
              </span>
              {a.club ? <StatusBadge>Clube</StatusBadge> : <MoneyValue cents={a.totalCents} className="font-semibold" />}
            </li>
          ))}
          {c.comandas.length === 0 && <li className="border-b border-linha py-3 text-tinta-2">Nenhuma comanda ainda.</li>}
        </ul>
      </section>

      <section aria-labelledby="agendamentos" className="space-y-2">
        <SectionTitle id="agendamentos">Agendamentos</SectionTitle>
        <ul className="border-t border-linha">
          {c.bookings.map((b) => (
            <li key={b.id} className="flex min-h-14 items-center gap-3 border-b border-linha py-2">
              <span className="min-w-0 flex-1">
                <span className="block">
                  {shortDayLabel(toDayKeyBR(b.startsAt), today)} às {formatTimeBR(b.startsAt)}, {b.serviceName}
                </span>
                <span className="block text-sm text-tinta-2">com {b.barberName}</span>
              </span>
              <span className="text-sm text-tinta-2">{BOOKING_STATUS[b.status] ?? b.status}</span>
            </li>
          ))}
          {c.bookings.length === 0 && <li className="border-b border-linha py-3 text-tinta-2">Nenhum agendamento pelo app.</li>}
        </ul>
      </section>

      <section aria-labelledby="editar" className="space-y-2">
        <SectionTitle id="editar">Editar cadastro</SectionTitle>
        <form action={updateCustomerAction.bind(null, c.id)} className="space-y-3 rounded-md border border-linha bg-cartao p-4">
          <Field label="Nome">
            <input name="name" required maxLength={80} defaultValue={c.name} className={fieldClass} />
          </Field>
          <Field label="WhatsApp" optional hint="Com DDD. Deixe vazio para tirar.">
            <input name="whatsapp" inputMode="tel" maxLength={30} defaultValue={c.whatsapp ? formatWhatsAppBR(c.whatsapp) : ""} className={fieldClass} />
          </Field>
          <button type="submit" className={pillClass("primaria", "w-full min-h-[52px]")}>
            Salvar
          </button>
          <p className="text-sm text-tinta-2">Cliente desde {shortDayLabel(toDayKeyBR(c.createdAt), today)}.</p>
        </form>
      </section>
    </div>
  );
}
