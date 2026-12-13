import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { AgendaDayPicker } from "@/components/agenda/agenda-day-picker";
import { AgendaSections, CurrentCard } from "@/components/agenda/agenda-list";
import { WalkInForm } from "@/components/agenda/walk-in-form";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { Segmented } from "@/components/ui-barber/segmented";
import { isValidDayKey, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { getAgendaView, getWalkInOptions } from "@/server/agenda";
import { requireStaff } from "@/server/auth/session";

export const metadata: Metadata = { title: "Agenda · Barbearia PH" };

/** ?barbeiro=todos mostra os dois barbeiros juntos. */
const BOTH = "todos";

export default function AgendaPage({ searchParams }: PageProps<"/b/agenda">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop title="Agenda" />
          <p className="mt-6 text-tinta-2">Carregando a agenda…</p>
        </>
      }
    >
      <AgendaScreen searchParams={searchParams} />
    </Suspense>
  );
}

async function AgendaScreen({ searchParams }: { searchParams: PageProps<"/b/agenda">["searchParams"] }) {
  const session = await requireStaff();
  const { dia, barbeiro } = await searchParams;
  await connection(); // "hoje" e "agora" dependem do relógio da requisição
  const now = new Date();
  const today = toDayKeyBR(now);
  const dayKey = isValidDayKey(dia) ? dia : today;
  const db = getDb();

  const barbers = await db.barber.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  // Padrão: o barbeiro da sessão (o dono também é barbeiro); quem não tem barbeiro vê os dois.
  const fallback = barbers.some((b) => b.id === session.barberId) ? session.barberId! : BOTH;
  const selected = barbeiro === BOTH || barbers.some((b) => b.id === barbeiro) ? (barbeiro as string) : fallback;
  const barberIds = selected === BOTH ? barbers.map((b) => b.id) : [selected];

  const [view, walkIn] = await Promise.all([
    getAgendaView(db, { dayKey, barberIds, now }),
    dayKey >= today ? getWalkInOptions(db, { dayKey, barberIds, now }) : Promise.resolve(null),
  ]);
  const { day, moment } = view;
  const href = (b: string) => `/b/agenda?${new URLSearchParams({ dia: dayKey, barbeiro: b }).toString()}`;
  const nextBookingId = day.current && day.current.row.type === "booking" && !day.current.row.comanda ? day.current.row.id : null;
  const empty = day.sections.length === 0;
  const monday = weekdayOfDayKey(dayKey) === 1;

  return (
    <div className="space-y-6">
      <ScreenTop title="Agenda">
        <AgendaDayPicker basePath="/b/agenda" dayKey={dayKey} today={today} params={{ barbeiro: selected }} />
        {barbers.length > 1 && (
          <Segmented
            label="Barbeiro"
            options={[...barbers.map((b) => ({ href: href(b.id), label: b.name, active: selected === b.id })), { href: href(BOTH), label: "Os dois", active: selected === BOTH }]}
          />
        )}
        <div className="grid grid-cols-3 gap-2">
          <div>
            <p className="font-condensed text-[30px] leading-none font-bold whitespace-nowrap">
              {day.stats.attended} de {day.stats.expected}
            </p>
            <p className="text-sm text-tinta-topo">atendidos</p>
          </div>
          <div>
            <p>
              <MoneyValue cents={day.stats.entrouCents} size="lg" className="font-bold" />
            </p>
            <p className="text-sm text-tinta-topo">já entrou</p>
          </div>
          <div>
            <p>
              <MoneyValue cents={day.stats.previstoCents} size="lg" className="font-bold" />
            </p>
            <p className="text-sm text-tinta-topo">previsto</p>
          </div>
        </div>
      </ScreenTop>

      {day.current && <CurrentCard current={day.current} />}

      {empty && (
        <Notice tone="neutro" title={monday ? "A barbearia fecha às segundas" : "Nada na agenda deste dia"}>
          {moment.kind === "past" ? "Nenhum atendimento registrado neste dia." : "Sem horário de trabalho cadastrado ou sem clientes marcados."}
        </Notice>
      )}

      <AgendaSections sections={day.sections} moment={moment} barberNames={selected === BOTH ? view.barberNames : null} dayKey={dayKey} nextBookingId={nextBookingId} />

      {walkIn && walkIn.services.length > 0 && (
        <WalkInForm
          key={`${dayKey}-${selected}`}
          dayKey={dayKey}
          isToday={dayKey === today}
          barbers={barbers.filter((b) => barberIds.includes(b.id))}
          defaultBarberId={selected === BOTH ? (session.barberId && barberIds.includes(session.barberId) ? session.barberId : barberIds[0]) : selected}
          options={walkIn}
        />
      )}
    </div>
  );
}
