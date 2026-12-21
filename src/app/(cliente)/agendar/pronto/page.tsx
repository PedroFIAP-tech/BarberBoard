import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Check, X } from "lucide-react";
import { Suspense } from "react";
import { bookingSentence } from "@/components/client/parts";
import { PushInvite } from "@/components/push/push-toggle";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { getDb } from "@/lib/db";
import { currentBookingAccess } from "@/server/auth/client-access";
import { getClientBooking } from "@/server/booking";
import { listActivePlans } from "@/server/shop";

export const metadata: Metadata = { title: "Agendado · Barbearia PH" };

// Depois de agendar sem conta: as vantagens de criar conta (canvas Cliente-Vantagens), por cima de
// "Meus horários" esmaecido. "Criar minha conta" → /entrar; "Agora não" → /meus-horarios.
export default function ProntoPage({ searchParams }: PageProps<"/agendar/pronto">) {
  return (
    <Suspense fallback={<p className="pt-10 text-tinta-2">Carregando…</p>}>
      <Pronto searchParams={searchParams} />
    </Suspense>
  );
}

async function Pronto({ searchParams }: { searchParams: PageProps<"/agendar/pronto">["searchParams"] }) {
  const { id } = await searchParams;
  await connection();
  const db = getDb();
  const [booking, plans] = await Promise.all([
    typeof id === "string" ? getClientBooking(db, id, await currentBookingAccess(), new Date()) : null,
    listActivePlans(db),
  ]);
  const plan = plans[0];
  const later = booking ? `/meus-horarios?agendado=${booking.id}` : "/meus-horarios";
  const benefits = [
    "Remarcar ou cancelar com um toque, sem mandar mensagem",
    "Ver seus horários em qualquer aparelho",
    "Repetir o último corte com o mesmo barbeiro",
  ];

  return (
    <div className="flex min-h-[calc(100dvh-var(--bottom-nav-h)-1.5rem)] flex-col">
      <div aria-hidden className="-mx-4 flex-1 space-y-2.5 bg-fundo px-4 pt-6 pb-6 text-campo sm:-mx-6 sm:px-6">
        <div className="font-condensed text-[1.875rem] font-bold uppercase">Meus horários</div>
        {booking && <div className="rounded-md border border-cartao-alto p-3.5">{bookingSentence("Agendado", booking.barberName, booking.dayKey, booking.time)}</div>}
      </div>

      <section aria-labelledby="vantagens" className="-mx-4 space-y-3.5 rounded-t-2xl border-t border-contorno bg-cartao px-4 pt-3 pb-5 sm:-mx-6 sm:px-6">
        <div aria-hidden className="mx-auto h-1 w-10 rounded-full bg-contorno" />
        <div className="flex items-start justify-between gap-3">
          <h2 id="vantagens" className="text-[2rem] leading-none font-bold">
            Agendado! Quer criar sua conta?
          </h2>
          <Link href={later} aria-label="Fechar" className="-mr-2 flex size-11 shrink-0 items-center justify-center text-tinta-2 hover:text-tinta">
            <X aria-hidden className="size-6" />
          </Link>
        </div>
        {booking && <p className="font-semibold">{bookingSentence("Seu horário ficou marcado", booking.barberName, booking.dayKey, booking.time)}</p>}
        <PushInvite className="bg-fundo" />
        <p className="text-tinta-2">Você já agendou sem cadastro. Com conta, você ganha:</p>
        <ul className="space-y-2.5">
          {[
            ...benefits,
            ...(plan
              ? [
                  <>
                    Assinar o Clube: {plan.cutsPerCycle} cortes por <MoneyValue cents={plan.priceCents} /> por mês
                  </>,
                ]
              : []),
          ].map((text, i) => (
            <li key={i} className="flex items-start gap-2.5">
              <Check aria-hidden className="mt-0.5 size-5 shrink-0 text-ok" />
              <span>{text}</span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-tinta-2">Entre com o mesmo WhatsApp que você acabou de passar: os horários deste aparelho continuam aqui.</p>
        <Link href={`/entrar?volta=${encodeURIComponent("/meus-horarios")}`} className={bigActionClass("primaria")}>
          Criar minha conta
        </Link>
        <Link href={later} className="flex min-h-11 items-center justify-center text-[0.9375rem] text-tinta-2 hover:text-tinta">
          Agora não
        </Link>
      </section>
    </div>
  );
}
