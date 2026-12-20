import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { DayPickerLink } from "@/components/calendar/date-picker";
import { DayStrip } from "@/components/calendar/day-strip";
import { bookingHref, one, type BookingParams } from "@/components/client/booking-url";
import { BarberAvatar, ClientTop, ServiceRow, dayLabel } from "@/components/client/parts";
import { WaitlistJoin } from "@/components/client/waitlist-join";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { SectionTitle } from "@/components/ui-barber/screen-top";
import { WEEKDAY_LONG, slotPeriods } from "@/domain/booking-rules";
import type { DayMarks } from "@/domain/date-picker";
import { toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { cn } from "@/lib/utils";
import { accountCustomerId, currentBookingAccess, currentWaitlistAccess } from "@/server/auth/client-access";
import { getOwnCustomer } from "@/server/customers-public";
import { isOnWaitlist, refreshWaitlist } from "@/server/waitlist";
import { BOOKING_TAKEN_MESSAGE, BookingError, getBookingDayMarks, getBookingPicker, type PickerView } from "@/server/booking";
import { rescheduleAction } from "./actions";

export const metadata: Metadata = { title: "Agendar · Barbearia PH" };

export default function AgendarPage({ searchParams }: PageProps<"/agendar">) {
  return (
    <Suspense fallback={<p className="pt-10 text-tinta-2">Carregando horários…</p>}>
      <Agendar searchParams={searchParams} />
    </Suspense>
  );
}

async function Agendar({ searchParams }: { searchParams: PageProps<"/agendar">["searchParams"] }) {
  const sp = await searchParams;
  const params: BookingParams = {
    servico: one(sp.servico),
    barbeiro: one(sp.barbeiro),
    dia: one(sp.dia),
    hora: one(sp.hora),
    remarcar: one(sp.remarcar),
  };
  await connection(); // horários livres dependem de "agora"
  const access = await currentBookingAccess();

  let view: PickerView;
  try {
    view = await getBookingPicker(getDb(), {
      serviceId: params.servico,
      barberParam: params.barbeiro,
      dayParam: params.dia,
      hourParam: params.hora,
      rescheduleId: params.remarcar,
      access,
      now: new Date(),
    });
  } catch (error) {
    if (!(error instanceof BookingError)) throw error;
    return (
      <div className="space-y-6">
        <ClientTop back="/meus-horarios" title="Remarcar" />
        <Notice tone="erro" action={<Link href="/meus-horarios" className="inline-flex min-h-11 items-center font-semibold underline">Ver meus horários</Link>}>
          {error.message}
        </Notice>
      </div>
    );
  }

  if (view.kind === "service") {
    return (
      <div className="space-y-6">
        <ClientTop back="/" title="Agendar" />
        <section aria-labelledby="servico" className="space-y-3">
          <SectionTitle id="servico">Qual serviço?</SectionTitle>
          <ul className="border-t border-linha">
            {view.services.map((s) => (
              <ServiceRow
                key={s.id}
                name={s.name}
                durationMin={s.durationMin}
                priceCents={s.priceCents}
                action="Escolher"
                href={bookingHref("/agendar", { servico: s.id, barbeiro: params.barbeiro, dia: params.dia })}
              />
            ))}
          </ul>
        </section>
      </div>
    );
  }

  const now = new Date();
  const marks = await getBookingDayMarks(getDb(), view, now);
  // Dia aberto e sem horário livre (agendar, não remarcar): dá para entrar na lista de espera.
  let waitlist: WaitlistOffer | null = null;
  if (!view.reschedule && view.dayOpen && view.slots.length === 0 && view.dayKey >= toDayKeyBR(now)) {
    const db = getDb();
    await refreshWaitlist(db, now, view.dayKey);
    const [already, customerId] = await Promise.all([isOnWaitlist(db, await currentWaitlistAccess(), view.dayKey), accountCustomerId()]);
    const account = customerId ? await getOwnCustomer(db, customerId) : null;
    waitlist = { already, account: account ? { name: account.name, whatsappDisplay: account.whatsappDisplay } : null };
  }
  return <SlotPicker view={view} marks={marks} taken={one(sp.erro) === "ocupado"} waitlist={waitlist} />;
}

type WaitlistOffer = { already: boolean; account: { name: string; whatsappDisplay: string | null } | null };

function SlotPicker({ view, marks, taken, waitlist }: { view: Extract<PickerView, { kind: "slots" }>; marks: DayMarks; taken: boolean; waitlist: WaitlistOffer | null }) {
  const base: BookingParams = { servico: view.reschedule ? undefined : view.service.id, remarcar: view.reschedule?.id, barbeiro: view.barberChoice, dia: view.dayKey };
  const chosenBarber = view.barbers.find((b) => b.id === view.barberChoice);
  const weekdayName = WEEKDAY_LONG[weekdayOfDayKey(view.dayKey)].toLowerCase();
  const dayNumber = Number(view.dayKey.slice(8, 10));
  const options = [
    ...view.barbers.map((b) => ({ key: b.id, label: b.name, avatar: <BarberAvatar initial={b.initial} /> })),
    { key: "any", label: "Tanto faz", avatar: <BarberAvatar dashed /> },
  ];

  return (
    <div className="space-y-7">
      {view.reschedule ? (
        <ClientTop back="/meus-horarios" title="Remarcar">
          <p className="text-tinta-2">
            {view.service.name}, marcado para {dayLabel(view.reschedule.dayKey)}, {view.reschedule.time}, com {view.reschedule.barberName}. Escolha o novo horário.
          </p>
        </ClientTop>
      ) : (
        <ClientTop back="/" title={view.service.name}>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-tinta-2">
            <span>{view.service.durationMin} min</span>
            <MoneyValue cents={view.service.priceCents} className="font-semibold text-tinta" />
            <Link href={bookingHref("/agendar", { barbeiro: view.barberChoice, dia: view.dayKey })} className="inline-flex min-h-11 items-center text-tinta underline">
              Trocar serviço
            </Link>
          </div>
        </ClientTop>
      )}

      {(taken || view.hourUnavailable) && <Notice tone="erro">{BOOKING_TAKEN_MESSAGE}</Notice>}

      <section aria-labelledby="com-quem" className="space-y-3">
        <SectionTitle id="com-quem">Com quem?</SectionTitle>
        <ul className="grid grid-cols-3 gap-2">
          {options.map((o) => {
            const active = view.barberChoice === o.key;
            return (
              <li key={o.key}>
                <Link
                  href={bookingHref("/agendar", { ...base, barbeiro: o.key })}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "flex min-h-[104px] flex-col items-center justify-center gap-1.5 rounded-servico px-1.5 text-center font-semibold leading-tight",
                    active ? "border-[3px] border-tinta bg-linha" : "border border-linha bg-cartao hover:bg-linha",
                  )}
                >
                  {o.avatar}
                  {o.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="que-dia" className="space-y-3">
        <SectionTitle
          id="que-dia"
          action={
            <DayPickerLink
              basePath="/agendar"
              params={{ ...base, dia: undefined, barbeiro: view.barberChoice === "any" ? undefined : view.barberChoice }}
              value={view.dayKey}
              min={view.days[0].dayKey}
              max={view.days[view.days.length - 1].dayKey}
              marks={marks}
              disableClosed
            />
          }
        >
          Que dia?
        </SectionTitle>
        <DayStrip label="Dias" selected={view.dayKey}>
          {view.days.map((d) => {
            const active = d.dayKey === view.dayKey;
            const box = "flex h-[76px] w-[52px] shrink-0 flex-col items-center justify-center rounded-servico";
            return (
              <li key={d.dayKey}>
                {d.open ? (
                  <Link
                    href={bookingHref("/agendar", { ...base, dia: d.dayKey })}
                    aria-current={active ? "date" : undefined}
                    aria-label={`${dayLabel(d.dayKey)}`}
                    className={cn(box, active ? "bg-acao text-acao-tinta" : "border border-linha bg-cartao hover:bg-linha")}
                  >
                    <span className={cn("text-[0.8125rem]", !active && "text-tinta-2")}>{d.weekday}</span>
                    <span className="font-condensed text-[1.625rem] leading-tight font-bold">{d.dayNumber}</span>
                  </Link>
                ) : (
                  <span aria-label={`${dayLabel(d.dayKey)}, fechado`} className={cn(box, "border border-dashed border-campo text-tinta-2", active && "border-tinta")}>
                    <span className="text-[0.8125rem]">{d.weekday}</span>
                    <span className="text-xs">fechado</span>
                  </span>
                )}
              </li>
            );
          })}
        </DayStrip>
      </section>

      <section aria-labelledby="que-horas" className="space-y-3">
        <div>
          <SectionTitle id="que-horas">Que horas?</SectionTitle>
          <p className="mt-1 text-tinta-2">
            Horários livres{chosenBarber ? ` do ${chosenBarber.name}` : ""} {weekdayName === "sábado" || weekdayName === "domingo" ? "no" : "na"} {weekdayName}, {dayNumber}.
          </p>
        </div>
        {!view.dayOpen ? (
          <Notice>Fechado neste dia. Escolha outro dia.</Notice>
        ) : view.slots.length === 0 ? (
          <>
            <Notice>Sem horários livres neste dia. Escolha outro dia{chosenBarber ? " ou “Tanto faz”" : ""}, ou entre na lista de espera.</Notice>
            {waitlist?.already ? (
              <Notice
                title="Você já está na lista de espera deste dia"
                action={
                  <Link href="/meus-horarios" className="inline-flex min-h-11 items-center font-semibold underline">
                    Ver sua posição em Meus horários
                  </Link>
                }
              />
            ) : (
              waitlist && (
                <WaitlistJoin
                  dayLabel={`${weekdayName}, ${dayNumber}`}
                  serviceId={view.service.id}
                  barberId={view.barberChoice === "any" ? "" : view.barberChoice}
                  dayKey={view.dayKey}
                  account={waitlist.account}
                />
              )
            )}
          </>
        ) : (
          slotPeriods(view.slots.map((s) => s.start)).map((period) => (
            <div key={period.label} className="space-y-2">
              <h3 className="text-[0.9375rem] font-semibold text-tinta-2">{period.label}</h3>
              <ul className="grid grid-cols-4 gap-2">
                {period.slots.map((start) => {
                  const slot = view.slots.find((s) => s.start === start)!;
                  const active = view.selected?.start === start;
                  return (
                    <li key={start}>
                      <Link
                        href={bookingHref("/agendar", { ...base, hora: slot.time })}
                        aria-current={active ? "true" : undefined}
                        scroll={false}
                        className={cn(
                          "flex h-12 items-center justify-center rounded-[10px] font-semibold",
                          active ? "bg-acao text-acao-tinta" : "border border-campo bg-cartao hover:bg-linha",
                        )}
                      >
                        {slot.time}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </section>

      {view.selected && (
        <div className="sticky bottom-[calc(var(--bottom-nav-h)+0.5rem)] z-10 -mx-4 space-y-2.5 border-t border-linha bg-cartao px-4 py-4 sm:-mx-6 sm:rounded-md sm:border sm:px-6">
          <div className="flex items-baseline justify-between gap-3">
            <span>
              {dayLabel(view.dayKey)}, {view.selected.time}, com {view.selected.barberName}
            </span>
            <MoneyValue cents={view.service.priceCents} className="shrink-0 font-semibold" />
          </div>
          {view.reschedule ? (
            <form action={rescheduleAction}>
              <input type="hidden" name="agendamento" value={view.reschedule.id} />
              <input type="hidden" name="barbeiro" value={view.selected.barberId} />
              <input type="hidden" name="tantoFaz" value={view.barberChoice === "any" ? "1" : ""} />
              <input type="hidden" name="dia" value={view.dayKey} />
              <input type="hidden" name="hora" value={view.selected.time} />
              <button type="submit" className={bigActionClass("primaria")}>
                Confirmar novo horário
              </button>
            </form>
          ) : (
            <Link
              href={bookingHref("/agendar/confirmar", { servico: view.service.id, barbeiro: view.barberChoice, dia: view.dayKey, hora: view.selected.time })}
              className={bigActionClass("primaria")}
            >
              Continuar
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
