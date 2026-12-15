import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { randomUUID } from "node:crypto";
import { Suspense } from "react";
import { bookingHref, one } from "@/components/client/booking-url";
import { ConfirmForm } from "@/components/client/confirm-form";
import { ClientTop, DateBlock } from "@/components/client/parts";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { fromMinutes } from "@/domain/availability";
import { getDb } from "@/lib/db";
import { accountCustomerId, currentBookingAccess } from "@/server/auth/client-access";
import { BOOKING_TAKEN_MESSAGE, getBookingPicker } from "@/server/booking";
import { newAccessToken } from "@/server/booking-access";
import { getOwnCustomer } from "@/server/customers-public";

export const metadata: Metadata = { title: "Confirmar · Barbearia PH" };

export default function ConfirmarPage({ searchParams }: PageProps<"/agendar/confirmar">) {
  return (
    <Suspense fallback={<p className="pt-10 text-tinta-2">Carregando…</p>}>
      <Confirmar searchParams={searchParams} />
    </Suspense>
  );
}

async function Confirmar({ searchParams }: { searchParams: PageProps<"/agendar/confirmar">["searchParams"] }) {
  const sp = await searchParams;
  const servico = one(sp.servico);
  const barbeiro = one(sp.barbeiro);
  const dia = one(sp.dia);
  const hora = one(sp.hora);
  await connection(); // horário livre "agora"; requestId e chave são novos a cada tela (nunca no cache)
  const db = getDb();
  const [access, customerId] = await Promise.all([currentBookingAccess(), accountCustomerId()]);
  const view = await getBookingPicker(db, { serviceId: servico, barberParam: barbeiro, dayParam: dia, hourParam: hora, access, now: new Date() });
  const back = bookingHref("/agendar", { servico, barbeiro, dia, hora });

  if (view.kind !== "slots" || !view.selected || view.dayKey !== dia) {
    return (
      <div className="space-y-6">
        <ClientTop back={back} title="Confere aí" />
        <Notice
          tone="erro"
          action={
            <Link href={bookingHref("/agendar", { servico, barbeiro, dia })} className="inline-flex min-h-11 items-center font-semibold underline">
              Escolher outro horário
            </Link>
          }
        >
          {view.kind === "slots" && view.hourUnavailable ? BOOKING_TAKEN_MESSAGE : "Escolha o serviço, o dia e o horário antes de confirmar."}
        </Notice>
      </div>
    );
  }

  const { service, selected } = view;
  const account = customerId ? await getOwnCustomer(db, customerId) : null;

  return (
    <div className="space-y-6">
      <ClientTop back={back} title="Confere aí" />

      <section aria-label="Resumo do agendamento" className="overflow-hidden rounded-md border border-linha bg-cartao">
        <div className="flex items-center gap-4 border-b border-linha px-4 pt-4 pb-3.5">
          <DateBlock dayKey={view.dayKey} />
          <div className="min-w-0 flex-1">
            <div className="font-condensed text-[1.75rem] leading-tight font-bold">{selected.time}</div>
            <div className="font-semibold">{service.name}</div>
            <div className="text-tinta-2">
              com {selected.barberName}, até {fromMinutes(selected.start + service.durationMin)}
            </div>
          </div>
        </div>
        <div className="flex items-baseline justify-between gap-3 px-4 py-3.5">
          <span>Você paga na barbearia</span>
          <MoneyValue cents={service.priceCents} size="lg" className="font-bold" />
        </div>
      </section>

      <ConfirmForm
        hidden={{
          requestId: randomUUID(),
          chave: customerId ? "" : newAccessToken(),
          servico: service.id,
          barbeiro: selected.barberId,
          tantoFaz: view.barberChoice === "any",
          dia: view.dayKey,
          hora: selected.time,
        }}
        account={account ? { name: account.name, whatsappDisplay: account.whatsappDisplay } : null}
      />
    </div>
  );
}
