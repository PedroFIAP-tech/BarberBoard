import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { CircleCheck } from "lucide-react";
import { Suspense } from "react";
import { bookingHref } from "@/components/client/booking-url";
import { PushInvite, PushToggle } from "@/components/push/push-toggle";
import { ClientTop, DateBlock, bookingSentence, dayLabel, dayShort } from "@/components/client/parts";
import { BigActionLink, bigActionClass, pillClass } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice, StatusBadge } from "@/components/ui-barber/notice";
import { PoleStripe, SectionTitle } from "@/components/ui-barber/screen-top";
import { getDb } from "@/lib/db";
import { currentBookingAccess } from "@/server/auth/client-access";
import { getSession } from "@/server/auth/session";
import { getClientBooking, listClientBookings, type ClientBooking } from "@/server/booking";
import { hasAnyAccess } from "@/server/booking-access";
import { getShopView } from "@/server/shop";
import { cancelBookingAction } from "./actions";

export const metadata: Metadata = { title: "Meus horários · Barbearia PH" };

export default function MeusHorariosPage({ searchParams }: PageProps<"/meus-horarios">) {
  return (
    <div className="space-y-6">
      <ClientTop title="Meus horários" />
      <Suspense fallback={<p className="text-tinta-2">Carregando seus horários…</p>}>
        <MeusHorarios searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

const ERRORS: Record<string, string> = {
  cancelar: "Não deu para cancelar: o horário já começou, já foi cancelado ou não é deste aparelho.",
  remarcar: "Não deu para remarcar: o horário já começou, já foi cancelado ou não é deste aparelho.",
};

async function MeusHorarios({ searchParams }: { searchParams: PageProps<"/meus-horarios">["searchParams"] }) {
  const sp = await searchParams;
  await connection();
  const now = new Date();
  const db = getDb();
  const [access, session] = await Promise.all([currentBookingAccess(), getSession()]);
  const [{ upcoming, previous }, shop] = await Promise.all([listClientBookings(db, access, now), getShopView(db)]);
  const loggedClient = session?.role === "CLIENT" && !!session.customerId;

  const noticeId = [sp.agendado, sp.remarcado, sp.cancelado].find((v): v is string => typeof v === "string");
  const noticeBooking = noticeId ? await getClientBooking(db, noticeId, access, now) : null;
  const noticeText = noticeBooking
    ? sp.cancelado
      ? `Horário de ${dayLabel(noticeBooking.dayKey).toLowerCase()}, ${noticeBooking.time}, cancelado.`
      : bookingSentence(sp.remarcado ? "Remarcado" : "Agendado", noticeBooking.barberName, noticeBooking.dayKey, noticeBooking.time)
    : null;
  const toCancel = typeof sp.cancelar === "string" ? upcoming.find((b) => b.id === sp.cancelar && b.canChange) : undefined;
  const [next, ...others] = upcoming;

  return (
    <>
      {noticeText && (
        <div role="status" className="flex items-center gap-2.5 rounded-[10px] border border-linha bg-cartao px-3.5 py-3">
          <CircleCheck aria-hidden className="size-5 shrink-0 text-ok" />
          <span>{noticeText}</span>
        </div>
      )}
      {/* Depois de agendar: convite para os avisos no celular (só pede permissão se tocar). */}
      {sp.agendado && noticeBooking && <PushInvite />}
      {typeof sp.erro === "string" && ERRORS[sp.erro] && <Notice tone="erro">{ERRORS[sp.erro]}</Notice>}

      {toCancel && <CancelConfirm booking={toCancel} />}

      {!hasAnyAccess(access) || (upcoming.length === 0 && previous.length === 0) ? (
        <Notice
          title={loggedClient ? "Você ainda não tem horários" : "Nenhum horário neste aparelho"}
          action={
            <div className="space-y-2">
              <BigActionLink href="/agendar">Agendar um horário</BigActionLink>
              {!loggedClient && (
                <Link href="/entrar?volta=/meus-horarios" className="flex min-h-11 items-center justify-center font-semibold underline">
                  Entrar para ver os horários da sua conta
                </Link>
              )}
            </div>
          }
        >
          {loggedClient
            ? "Quando você agendar, seus horários aparecem aqui."
            : "Sem conta, aparecem aqui só os horários agendados neste aparelho."}
        </Notice>
      ) : (
        <>
          <section aria-labelledby="proximo" className="space-y-3">
            <SectionTitle id="proximo">{upcoming.length > 1 ? "Próximos" : "Próximo"}</SectionTitle>
            {next ? <NextCard booking={next} address={shop.address} /> : <p className="text-tinta-2">Nenhum horário marcado.</p>}
            {others.length > 0 && (
              <ul className="border-t border-linha">
                {others.map((b) => (
                  <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-linha py-3">
                    <span className="w-24 text-tinta-2">
                      {dayShort(b.dayKey)} {b.time}
                    </span>
                    <span className="min-w-0 flex-1 basis-44">
                      {b.serviceName}, com {b.barberName}
                    </span>
                    {b.canChange && (
                      <span className="flex gap-1">
                        <Link href={bookingHref("/agendar", { remarcar: b.id })} className="inline-flex min-h-11 items-center px-2 font-semibold underline">
                          Remarcar
                        </Link>
                        <Link href={`/meus-horarios?cancelar=${b.id}`} className="inline-flex min-h-11 items-center px-2 font-semibold underline">
                          Cancelar
                        </Link>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          {previous.length > 0 && (
            <section aria-labelledby="anteriores" className="space-y-2">
              <SectionTitle id="anteriores">Anteriores</SectionTitle>
              <ul className="border-t border-linha">
                {previous.map((b) => (
                  <li key={b.id} className="flex items-center gap-3 border-b border-linha py-3">
                    <span className="w-16 shrink-0 text-tinta-2">{dayShort(b.dayKey)}</span>
                    <span className="min-w-0 flex-1">
                      {b.serviceName}, com {b.barberName}
                      {b.status !== "DONE" && (
                        <StatusBadge tone={b.status === "NO_SHOW" ? "alerta" : "neutro"} className="ml-2 align-middle">
                          {b.statusLabel}
                        </StatusBadge>
                      )}
                    </span>
                    {b.canRepeat && (
                      <Link
                        href={bookingHref("/agendar", { servico: b.serviceId, barbeiro: b.barberId })}
                        className="inline-flex min-h-11 shrink-0 items-center font-semibold"
                        aria-label={`Repetir ${b.serviceName} com ${b.barberName}`}
                      >
                        Repetir
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!loggedClient && (
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-tinta-2">
              Sem conta, aparecem só os horários deste aparelho.
              <Link href="/entrar?volta=/meus-horarios" className="inline-flex min-h-11 items-center font-semibold text-tinta underline">
                Entrar
              </Link>
            </p>
          )}
        </>
      )}

      {/* Sem conta, é aqui que se liga ou desliga os avisos deste aparelho (com conta, também em Conta). */}
      {!sp.agendado && hasAnyAccess(access) && (
        <section aria-labelledby="avisos" className="space-y-3">
          <SectionTitle id="avisos">Avisos no celular</SectionTitle>
          <PushToggle audience="cliente" title="Receber avisos no celular" hideIfUnavailable />
        </section>
      )}
    </>
  );
}

function NextCard({ booking, address }: { booking: ClientBooking; address: string | null }) {
  return (
    <div data-surface="topo" className="space-y-3.5 rounded-md bg-topo p-4">
      <div className="flex items-center gap-4">
        <DateBlock dayKey={booking.dayKey} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="font-condensed text-[1.875rem] leading-tight font-bold">{booking.time}</div>
          <div className="font-semibold">{booking.serviceName}</div>
          <div className="text-tinta-2">
            com {booking.barberName}, <MoneyValue cents={booking.priceCents} />
          </div>
          {booking.status !== "SCHEDULED" && <StatusBadge className="mt-1">{booking.statusLabel}</StatusBadge>}
        </div>
      </div>
      <PoleStripe className="h-2" />
      {booking.canChange && (
        <div className="grid grid-cols-2 gap-2">
          <Link href={bookingHref("/agendar", { remarcar: booking.id })} className={pillClass("primaria", "min-h-12 w-full")}>
            Remarcar
          </Link>
          <Link href={`/meus-horarios?cancelar=${booking.id}`} className={pillClass("contorno", "min-h-12 w-full border-tinta-2")}>
            Cancelar
          </Link>
        </div>
      )}
      {address && (
        <a
          href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
          target="_blank"
          rel="noreferrer"
          className="flex min-h-11 items-center justify-center underline"
        >
          Como chegar na barbearia
        </a>
      )}
    </div>
  );
}

function CancelConfirm({ booking }: { booking: ClientBooking }) {
  return (
    <section aria-labelledby="cancelar" role="alertdialog" className="space-y-3 rounded-xl border border-alerta bg-alerta-fundo p-4">
      <h2 id="cancelar" className="text-2xl leading-7 font-bold">
        Cancelar este horário?
      </h2>
      <p>
        {booking.serviceName} com {booking.barberName}, {dayLabel(booking.dayKey).toLowerCase()}, às {booking.time}.
      </p>
      <form action={cancelBookingAction} className="grid grid-cols-2 gap-2">
        <input type="hidden" name="agendamento" value={booking.id} />
        <Link href="/meus-horarios" className={pillClass("contorno", "min-h-12 w-full")}>
          Voltar
        </Link>
        <button type="submit" className={bigActionClass("primaria", "min-h-12 text-base")}>
          Sim, cancelar
        </button>
      </form>
    </section>
  );
}
