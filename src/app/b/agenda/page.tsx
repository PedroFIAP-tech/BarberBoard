import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { AgendaGrid, type GridColumnProp } from "@/components/agenda/agenda-grid";
import { DayWaitlist } from "@/components/agenda/day-waitlist";
import { AgendaMonth, type MonthDayProp } from "@/components/agenda/agenda-month";
import { AgendaSections, CurrentCard } from "@/components/agenda/agenda-list";
import { agendaHref, ALL_BARBERS, calendarLoadUrl, parseVisao, VISOES, type AgendaVisao } from "@/components/agenda/agenda-url";
import { BarberAvatarRow, BarberList, BarberPills, type BarberOption } from "@/components/agenda/barber-filter";
import { DesktopActions } from "@/components/agenda/desktop-actions";
import { LoadLegend, MonthCalendar, WeekStrip } from "@/components/agenda/load-calendar";
import { AutoRefresh } from "@/components/agenda/use-auto-refresh";
import { WalkInForm } from "@/components/agenda/walk-in-form";
import { DayPickerLink, MonthPickerLink } from "@/components/calendar/date-picker";
import { DayStepper } from "@/components/ui-barber/day-stepper";
import { pillClass } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { Segmented } from "@/components/ui-barber/segmented";
import type { AgendaStats } from "@/domain/agenda-day";
import { gridWindow, type GridColumnInput } from "@/domain/agenda-grid";
import { monthDays } from "@/domain/agenda-month";
import { unionRanges, WEEKDAY_SHORT } from "@/domain/booking-rules";
import { formatDayRangeBR, formatMonthLongBR, isValidDayKey, monthKeyOf, shiftDayKey, shiftMonthKey, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";
import { moveActorRole } from "@/domain/roles";
import { getDb } from "@/lib/db";
import { listDayWaitlist, refreshWaitlist } from "@/server/waitlist";
import { columnOf, getAgendaDays, getAgendaView, getDaysLoad, getWalkInOptions, listAgendaServices, loadDayKeys, type AgendaDayInputs } from "@/server/agenda";
import { requireStaff } from "@/server/auth/session";

export const metadata: Metadata = { title: "Agenda · Barbearia PH" };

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

const monthArrow = "inline-flex size-11 shrink-0 items-center justify-center rounded-full border border-campo text-tinta hover:bg-tinta/10";

/** "qui 17" (cabeçalho da Semana). */
const dayTitle = (dayKey: string) => `${WEEKDAY_SHORT[weekdayOfDayKey(dayKey)].toLowerCase()} ${Number(dayKey.slice(8))}`;

/** Semana com "Todos": uma coluna por dia juntando os barbeiros (expediente de qualquer um deles). */
function mergedColumn(inputs: AgendaDayInputs, barberIds: string[], dayKey: string): GridColumnInput {
  const perBarber = barberIds.map((id) => columnOf(inputs, id, dayKey));
  return {
    workRanges: unionRanges(perBarber.flatMap((c) => c.workRanges)),
    closedLabel: perBarber[0]?.closedLabel ?? "",
    blocks: inputs.blocks.filter((b) => b.barberId === null),
    bookings: inputs.bookings,
    walkIns: inputs.walkIns,
  };
}

function Stats({ stats }: { stats: AgendaStats }) {
  return (
    <div className="grid grid-cols-3 gap-2 lg:max-w-2xl">
      <div>
        <p className="font-condensed text-[1.875rem] leading-none font-bold whitespace-nowrap">
          {stats.attended} de {stats.expected}
        </p>
        <p className="text-sm text-tinta-topo">atendidos</p>
      </div>
      <div>
        <p>
          <MoneyValue cents={stats.entrouCents} size="lg" className="font-bold" />
        </p>
        <p className="text-sm text-tinta-topo">já entrou</p>
      </div>
      <div>
        <p>
          <MoneyValue cents={stats.previstoCents} size="lg" className="font-bold" />
        </p>
        <p className="text-sm text-tinta-topo">previsto</p>
      </div>
    </div>
  );
}

async function AgendaScreen({ searchParams }: { searchParams: PageProps<"/b/agenda">["searchParams"] }) {
  const session = await requireStaff();
  const { dia, barbeiro, visao: rawVisao } = await searchParams;
  await connection(); // "hoje" e "agora" dependem do relógio da requisição
  const now = new Date();
  const today = toDayKeyBR(now);
  const dayKey = isValidDayKey(dia) ? dia : today;
  const visao = parseVisao(rawVisao);
  const db = getDb();

  const barbers = await db.barber.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  // Padrão: o barbeiro da sessão (o dono também é barbeiro); quem não tem barbeiro (ADMIN) vê todos.
  const fallback = barbers.some((b) => b.id === session.barberId) ? session.barberId! : ALL_BARBERS;
  const selected = barbeiro === ALL_BARBERS || barbers.some((b) => b.id === barbeiro) ? (barbeiro as string) : fallback;
  const barberIds = selected === ALL_BARBERS ? barbers.map((b) => b.id) : [selected];

  const href = (p: { dia?: string; barbeiro?: string; visao?: AgendaVisao } = {}) => agendaHref({ dia: dayKey, barbeiro: selected, visao, ...p });
  const dayHref = (d: string) => href({ dia: d, visao: visao === "mes" ? "dia" : visao });
  // O calendário mantém a visão: na Semana, abre a semana do dia escolhido.
  const pickerParams: Record<string, string> = { barbeiro: selected, ...(visao !== "dia" ? { visao } : {}) };
  const monthKey = monthKeyOf(dayKey);
  const monthHref = (delta: number) => {
    const m = shiftMonthKey(monthKey, delta);
    return href({ dia: m === monthKeyOf(today) ? today : `${m}-01` });
  };
  const weekStart = shiftDayKey(dayKey, -weekdayOfDayKey(dayKey));
  const stripDays = Array.from({ length: 7 }, (_, i) => shiftDayKey(weekStart, i));

  const barberOptions: BarberOption[] = [
    ...(barbers.length > 1 ? [{ key: ALL_BARBERS, name: "Todos", href: href({ barbeiro: ALL_BARBERS }), active: selected === ALL_BARBERS, all: true }] : []),
    ...barbers.map((b) => ({ key: b.id, name: b.name, href: href({ barbeiro: b.id }), active: selected === b.id })),
  ];
  const defaultBarberId = selected !== ALL_BARBERS ? selected : session.barberId && barberIds.includes(session.barberId) ? session.barberId : (barberIds[0] ?? "");
  const actor = { role: moveActorRole(session.role), barberId: session.barberId };

  // Semana: 3 dias a partir do escolhido no celular, a semana inteira (dom–sáb) no desktop.
  const mobileWeek = [0, 1, 2].map((i) => shiftDayKey(dayKey, i));
  const weekDays = [...new Set([...mobileWeek, ...stripDays])].sort();

  const calendarDays = visao === "mes" ? monthDays(monthKey) : [];

  // A vez de 30 min da lista de espera é reavaliada ao abrir a Agenda (não depende de cron).
  if (visao === "dia" || visao === "lista") await refreshWaitlist(db, now, dayKey);
  const [loads, view, weekData, monthData, services, walkIn, waitlist] = await Promise.all([
    getDaysLoad(db, { dayKeys: loadDayKeys(monthKey, stripDays), barberIds, now }),
    visao === "dia" || visao === "lista" ? getAgendaView(db, { dayKey, barberIds, now }) : Promise.resolve(null),
    visao === "semana" ? getAgendaDays(db, { dayKeys: weekDays, barberIds, now }) : Promise.resolve(null),
    // O calendário inteiro numa leitura só (inclui os dias de fora do mês que aparecem).
    visao === "mes" ? getAgendaDays(db, { dayKeys: calendarDays.map((d) => d.dayKey), barberIds, now }) : Promise.resolve(null),
    visao !== "lista" ? listAgendaServices(db) : Promise.resolve([]),
    visao === "lista" && dayKey >= today ? getWalkInOptions(db, { dayKey, barberIds, now }) : Promise.resolve(null),
    visao === "dia" || visao === "lista" ? listDayWaitlist(db, dayKey, now) : Promise.resolve([]),
  ]);

  let columns: GridColumnProp[] = [];
  if (visao === "dia" && view) {
    columns = barberIds.map((id) => {
      const input = columnOf(view.inputs, id, dayKey);
      return { key: id, dayKey, barberId: id, title: view.barberNames[id] ?? "", moment: view.moment, display: input, perBarber: { [id]: input } };
    });
  }
  if (visao === "semana" && weekData) {
    columns = weekData.map(({ dayKey: d, moment, inputs }) => {
      const perBarber = Object.fromEntries(barberIds.map((id) => [id, columnOf(inputs, id, d)]));
      const inMobile = mobileWeek.includes(d);
      const inDesktop = stripDays.includes(d);
      return {
        key: d,
        dayKey: d,
        barberId: selected === ALL_BARBERS ? null : selected,
        title: dayTitle(d),
        href: href({ dia: d, visao: "dia" }),
        moment,
        display: selected === ALL_BARBERS ? mergedColumn(inputs, barberIds, d) : perBarber[selected],
        perBarber,
        show: inMobile && inDesktop ? "sempre" : inMobile ? "celular" : "desktop",
      };
    });
  }
  const monthColumns: MonthDayProp[] = (monthData ?? []).map(({ dayKey: d, moment, inputs }, i) => ({
    dayKey: d,
    moment,
    inMonth: calendarDays[i].inMonth,
    perBarber: Object.fromEntries(barberIds.map((id) => [id, columnOf(inputs, id, d)])),
  }));
  const gridWin = gridWindow(columns.flatMap((c) => [c.display, ...Object.values(c.perBarber)]));
  const monday = weekdayOfDayKey(dayKey) === 1;

  return (
    // Desktop: o topo preto ocupa a largura toda; embaixo, a grade e a lateral começam na mesma altura.
    <div className="space-y-4">
      <ScreenTop title="Agenda">
        <div className="space-y-4">
          <Segmented label="Visão" options={VISOES.map((v) => ({ href: href({ visao: v.value }), label: v.label, active: visao === v.value }))} />
          {visao !== "mes" && (
            <div className="hidden lg:block">
              <DayStepper
                basePath="/b/agenda"
                dayKey={dayKey}
                today={today}
                params={pickerParams}
                loadUrl={calendarLoadUrl(selected)}
                stepDays={visao === "semana" ? 7 : 1}
                label={visao === "semana" ? formatDayRangeBR(stripDays[0], stripDays[6]) : undefined}
              />
            </div>
          )}
          {visao !== "mes" && (
            <div className="lg:hidden">
              <WeekStrip
                days={stripDays}
                selected={dayKey}
                today={today}
                loads={loads}
                href={dayHref}
                monthLabel={formatMonthLongBR(monthKeyOf(stripDays[3]))}
                monthHref={href({ visao: "mes" })}
                prevHref={href({ dia: shiftDayKey(dayKey, -7) })}
                nextHref={href({ dia: shiftDayKey(dayKey, 7) })}
                calendar={<DayPickerLink basePath="/b/agenda" params={pickerParams} value={dayKey} loadUrl={calendarLoadUrl(selected)} />}
              />
            </div>
          )}
          {barberOptions.length > 1 && (
            <div className="lg:hidden">
              <BarberAvatarRow options={barberOptions} />
            </div>
          )}
          {view && (visao === "dia" || visao === "lista") && <Stats stats={view.day.stats} />}
        </div>
      </ScreenTop>

      {/* O Mês usa a largura toda (o filtro de barbeiro fica na barra dele); as outras visões têm a lateral. */}
      <div className={visao === "mes" ? undefined : "lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:gap-6"}>
        <div className="min-w-0 space-y-4">
          {visao === "dia" && view && (
            <>
              {view.day.current && <CurrentCard current={view.day.current} />}
              {/* Acima da grade: na visão Dia a grade ocupa a altura da tela. */}
              <DayWaitlist items={waitlist} />
              {view.day.sections.length === 0 && monday && (
                <Notice tone="neutro" title="A barbearia fecha às segundas">
                  Toque em outro dia na faixa de cima.
                </Notice>
              )}
              <p className="text-sm text-tinta-2">
                Toque num horário vazio para agendar, encaixar ou bloquear. <Link href={href({ visao: "lista" })} className="underline underline-offset-4">Ver em lista</Link>
              </p>
              <AgendaGrid columns={columns} window={gridWin} todayKey={today} actor={actor} barbers={barbers} services={services} defaultBarberId={defaultBarberId} view="dia" />
            </>
          )}

          {visao === "semana" && (
            <>
              <p className="text-sm text-tinta-2">
                Toque no dia para abrir. <Link href={href({ visao: "lista" })} className="underline underline-offset-4">Ver em lista</Link>
              </p>
              <AgendaGrid columns={columns} window={gridWin} todayKey={today} actor={actor} barbers={barbers} services={services} defaultBarberId={defaultBarberId} view="semana" />
            </>
          )}

          {visao === "mes" && (
            <div className="hidden space-y-4 lg:block">
              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-1">
                <div className="flex items-center gap-2">
                  <Link href={href({ dia: today })} className={pillClass("contorno")}>
                    Hoje
                  </Link>
                  <Link href={monthHref(-1)} aria-label="Mês anterior" className={monthArrow}>
                    <ChevronLeft aria-hidden className="size-5" />
                  </Link>
                  <Link href={monthHref(1)} aria-label="Próximo mês" className={monthArrow}>
                    <ChevronRight aria-hidden className="size-5" />
                  </Link>
                </div>
                <MonthPickerLink basePath="/b/agenda" params={pickerParams} param="dia" value={monthKey} label={`Escolher o mês (agora: ${formatMonthLongBR(monthKey)})`}>
                  {formatMonthLongBR(monthKey).replace(" de ", " ")}
                </MonthPickerLink>
                {barberOptions.length > 1 ? <BarberPills options={barberOptions} /> : <span />}
              </div>
              <AgendaMonth key={monthKey} days={monthColumns} todayKey={today} actor={actor} barbers={barbers} services={services} defaultBarberId={defaultBarberId} barbeiro={selected} />
            </div>
          )}

          {visao === "mes" && (
            <div className="space-y-4 lg:hidden">
              <MonthCalendar
                monthKey={monthKey}
                selected={dayKey}
                today={today}
                loads={loads}
                href={(d) => href({ dia: d, visao: "dia" })}
                prevHref={monthHref(-1)}
                nextHref={monthHref(1)}
                size="grande"
              />
              <LoadLegend />
              {barberOptions.length > 1 && (
                <p className="text-sm text-tinta-2">Lotação de {barbers.find((b) => b.id === selected)?.name ?? "todos os barbeiros"}.</p>
              )}
            </div>
          )}

          {visao === "lista" && view && (
            <>
              <AutoRefresh />
              {view.day.current && <CurrentCard current={view.day.current} />}
              {view.day.sections.length === 0 && (
                <Notice tone="neutro" title={monday ? "A barbearia fecha às segundas" : "Nada na agenda deste dia"}>
                  {view.moment.kind === "past" ? "Nenhum atendimento registrado neste dia." : "Sem horário de trabalho cadastrado ou sem clientes marcados."}
                </Notice>
              )}
              <AgendaSections
                sections={view.day.sections}
                moment={view.moment}
                barberNames={selected === ALL_BARBERS ? view.barberNames : null}
                dayKey={dayKey}
                nextBookingId={view.day.current && view.day.current.row.type === "booking" && !view.day.current.row.comanda ? view.day.current.row.id : null}
              />
              <DayWaitlist items={waitlist} />
              {walkIn && walkIn.services.length > 0 && (
                <WalkInForm
                  key={`${dayKey}-${selected}`}
                  dayKey={dayKey}
                  isToday={dayKey === today}
                  barbers={barbers.filter((b) => barberIds.includes(b.id))}
                  defaultBarberId={defaultBarberId}
                  options={walkIn}
                />
              )}
            </>
          )}
        </div>

        {visao !== "mes" && (
          <aside aria-label="Calendário e barbeiros" className="hidden space-y-6 lg:block">
            <MonthCalendar monthKey={monthKey} selected={dayKey} today={today} loads={loads} href={dayHref} prevHref={monthHref(-1)} nextHref={monthHref(1)} />
            <LoadLegend />
            {barberOptions.length > 1 && <BarberList options={barberOptions} />}
            {(visao === "dia" || visao === "semana") && <DesktopActions />}
          </aside>
        )}
      </div>
    </div>
  );
}
