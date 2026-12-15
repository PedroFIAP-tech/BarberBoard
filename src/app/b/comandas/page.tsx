import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ALL_BARBERS, calendarLoadUrl } from "@/components/agenda/agenda-url";
import { BarberAvatarRow, type BarberOption } from "@/components/agenda/barber-filter";
import { NewComandaButton } from "@/components/comandas/new-comanda";
import { chipClass } from "@/components/mais/form-parts";
import { pillClass } from "@/components/ui-barber/buttons";
import { DayStepper } from "@/components/ui-barber/day-stepper";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice, StatusBadge } from "@/components/ui-barber/notice";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { COMANDA_FILTERS, comandaTotals, filterComandas, itemsSummary, ORIGIN_LABELS, parseComandaFilter, STATUS_LABELS, type ComandaFilter, type ComandaListRow } from "@/domain/comandas-list";
import { hasOwnerAccess } from "@/domain/roles";
import { formatTimeBR, isValidDayKey, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { listAgendaServices } from "@/server/agenda";
import { requireStaff } from "@/server/auth/session";
import { listComandas } from "@/server/comandas";

export const metadata: Metadata = { title: "Comandas · Barbearia PH" };

export default function ComandasPage({ searchParams }: PageProps<"/b/comandas">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop title="Comandas" />
          <p className="mt-6 text-tinta-2">Carregando as comandas…</p>
        </>
      }
    >
      <ComandasScreen searchParams={searchParams} />
    </Suspense>
  );
}

async function ComandasScreen({ searchParams }: { searchParams: PageProps<"/b/comandas">["searchParams"] }) {
  const session = await requireStaff();
  const { dia, barbeiro, filtro: rawFiltro } = await searchParams;
  await connection(); // "hoje" depende do relógio da requisição
  const today = toDayKeyBR(new Date());
  const dayKey = typeof dia === "string" && isValidDayKey(dia) ? dia : today;
  const filtro = parseComandaFilter(typeof rawFiltro === "string" ? rawFiltro : undefined);
  const db = getDb();

  const barbers = await db.barber.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  // Padrão: o barbeiro vê as dele; o dono e o administrador veem todas.
  const own = !hasOwnerAccess(session.role) && barbers.some((b) => b.id === session.barberId);
  const fallback = own ? session.barberId! : ALL_BARBERS;
  const selected = barbeiro === ALL_BARBERS || barbers.some((b) => b.id === barbeiro) ? (barbeiro as string) : fallback;
  const barberIds = selected === ALL_BARBERS ? barbers.map((b) => b.id) : [selected];

  const params = (p: { dia?: string; barbeiro?: string; filtro?: ComandaFilter } = {}) => ({ dia: dayKey, barbeiro: selected, filtro, ...p });
  const href = (p: Parameters<typeof params>[0] = {}) => `/b/comandas?${new URLSearchParams(params(p)).toString()}`;

  const isToday = dayKey === today;
  const [{ rows, openBefore }, services] = await Promise.all([listComandas(db, { dayKey, barberIds }), isToday ? listAgendaServices(db) : Promise.resolve([])]);
  const totals = comandaTotals(rows);
  const shown = filterComandas(rows, filtro);

  const barberOptions: BarberOption[] = [
    ...(barbers.length > 1 ? [{ key: ALL_BARBERS, name: "Todos", href: href({ barbeiro: ALL_BARBERS }), active: selected === ALL_BARBERS, all: true }] : []),
    ...barbers.map((b) => ({ key: b.id, name: b.name, href: href({ barbeiro: b.id }), active: selected === b.id })),
  ];
  const defaultBarberId = selected !== ALL_BARBERS ? selected : session.barberId && barberIds.includes(session.barberId) ? session.barberId : (barberIds[0] ?? "");

  const actions = (
    <div className="space-y-3">
      {isToday ? (
        <NewComandaButton dayKey={dayKey} barbers={barbers} barberId={defaultBarberId} services={services} />
      ) : (
        <Link href={href({ dia: today })} className={pillClass("contorno", "w-full")}>
          Ir para hoje (nova comanda)
        </Link>
      )}
      {openBefore > 0 && (
        <Notice tone="aviso" title={`${openBefore} ${openBefore === 1 ? "comanda aberta" : "comandas abertas"} de dias anteriores`}>
          Finalize ou descarte na comanda. Volte os dias nas setas acima para achar.
        </Notice>
      )}
    </div>
  );

  return (
    <div className="space-y-5">
      <ScreenTop title="Comandas">
        <div className="space-y-4">
          <DayStepper basePath="/b/comandas" dayKey={dayKey} today={today} params={{ barbeiro: selected, filtro }} loadUrl={calendarLoadUrl(selected)} />
          {barberOptions.length > 1 && <BarberAvatarRow options={barberOptions} />}
          <dl className="grid grid-cols-2 gap-4">
            <div>
              <dt className="text-tinta-topo">Abertas</dt>
              <dd className="font-condensed text-[1.75rem] leading-none font-bold">{totals.open.count}</dd>
              <dd className="text-tinta-topo">
                <MoneyValue cents={totals.open.cents} /> em aberto
              </dd>
            </div>
            <div>
              <dt className="text-tinta-topo">Finalizadas</dt>
              <dd className="font-condensed text-[1.75rem] leading-none font-bold">{totals.closed.count}</dd>
              <dd className="text-tinta-topo">
                <MoneyValue cents={totals.closed.cents} /> {isToday ? "hoje" : "no dia"}
              </dd>
            </div>
          </dl>
        </div>
      </ScreenTop>

      {/* Desktop: filtros e "Nova comanda" na mesma linha; a lista ocupa a largura toda. */}
      <div className="space-y-4 lg:flex lg:items-start lg:justify-between lg:gap-8 lg:space-y-0">
        <div className="lg:order-2 lg:w-80 lg:shrink-0">{actions}</div>
        <nav aria-label="Situação" className="flex flex-wrap gap-1 lg:order-1 lg:gap-1.5">
          {COMANDA_FILTERS.map((f) => (
            <Link key={f.key} href={href({ filtro: f.key })} aria-current={filtro === f.key ? "page" : undefined} className={chipClass(filtro === f.key, "shrink-0 px-3 text-sm lg:px-4")}>
              {f.label}
            </Link>
          ))}
        </nav>
      </div>
      {shown.length === 0 ? (
        <p className="py-6 text-center text-tinta-2">{EMPTY[filtro]}</p>
      ) : (
        <ul className="divide-y divide-linha border-y border-linha">
          {shown.map((r) => (
            <li key={r.id}>
              <ComandaRow row={r} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const EMPTY: Record<ComandaFilter, string> = {
  abertas: "Nenhuma comanda aberta neste dia.",
  finalizadas: "Nenhuma comanda finalizada neste dia.",
  "nao-veio": "Ninguém faltou neste dia.",
  todas: "Nenhuma comanda neste dia.",
};

function statusText(r: ComandaListRow): string {
  if (r.status !== "finalizada") return STATUS_LABELS[r.status];
  if (r.club) return "Finalizada no clube";
  const methods = r.payments.map((m) => PAYMENT_METHOD_LABELS[m]).join(" + ");
  return methods ? `Finalizada · ${methods}` : STATUS_LABELS.finalizada;
}

/** Uma linha: hora, cliente, barbeiro, itens, origem, situação e total. A comanda abre na tela dela;
 * o "não veio" abre a Agenda em lista naquele dia (onde fica o Desfazer). */
function ComandaRow({ row: r }: { row: ComandaListRow }) {
  const dayKey = toDayKeyBR(r.startsAt);
  const href = r.status === "nao-veio" ? `/b/agenda?dia=${dayKey}&barbeiro=${r.barberId}&visao=lista` : `/b/comanda/${r.id}?de=comandas`;
  return (
    <Link
      href={href}
      className="grid min-h-16 grid-cols-[3.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-3 hover:bg-cartao lg:grid-cols-[4.5rem_minmax(0,2fr)_minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1.3fr)_8rem] lg:gap-x-4"
    >
      <span className="self-start font-condensed text-xl font-bold lg:self-center">{formatTimeBR(r.startsAt)}</span>
      <span className="min-w-0">
        <span className="block truncate font-semibold">{r.customerName ?? "Cliente sem nome"}</span>
        <span className="block truncate text-sm text-tinta-2 lg:hidden">
          {r.barberName} · {itemsSummary(r.items)}
        </span>
        <span className="block truncate text-sm text-tinta-2">{ORIGIN_LABELS[r.origin]}</span>
      </span>
      <span className="hidden truncate text-tinta-2 lg:block">{r.barberName}</span>
      <span className="hidden truncate lg:block">{itemsSummary(r.items)}</span>
      <span className="col-start-2 row-start-2 lg:col-start-auto lg:row-start-auto">
        <StatusBadge tone={r.status === "aberta" ? "ok" : r.status === "nao-veio" ? "alerta" : "neutro"}>{statusText(r)}</StatusBadge>
      </span>
      <span className={cn("col-start-3 row-span-2 row-start-1 text-right lg:col-start-auto lg:row-span-1 lg:row-start-auto", r.status === "nao-veio" && "text-tinta-2 line-through")}>
        <MoneyValue cents={r.club ? 0 : r.totalCents} />
      </span>
    </Link>
  );
}
