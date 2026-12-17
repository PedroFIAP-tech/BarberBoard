import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Download } from "lucide-react";
import { ChangeLine, CardLink, Line, LineList, PeriodNav, RankBars, RecorteNav, ShareBar, StatCard, WeekdayBars, hrefWith, pluralName, reaisInt } from "@/components/numeros/parts";
import { bigActionClass, PillLink } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { BigStat, ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { SectionColumns } from "@/components/ui-barber/section-columns";
import type { SourceKey } from "@/domain/indicators";
import { changeText, comparisonLabel, entrouLabel, monthName, periodFromParams } from "@/domain/periods";
import { toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { plural } from "@/lib/labels";
import { hasOwnerAccess } from "@/domain/roles";
import { requireStaff } from "@/server/auth/session";
import { ensureRecurringExpenses } from "@/server/expenses";
import { getMonthGoalsSummary } from "@/server/goals";
import { getNumbersView, listActiveBarbers } from "@/server/numbers";

export const metadata: Metadata = { title: "Números · Barbearia PH" };

const SOURCE_LABELS: Record<SourceKey, string> = {
  AVULSO: "Serviço avulso",
  RECURRENCE: "Recorrência (clube)",
  EXTRA: "Extra",
  PRODUCT: "Produto",
  UNCLASSIFIED: "A classificar",
};

export default function NumerosPage({ searchParams }: PageProps<"/b/numeros">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop title="Números" />
          <p className="mt-6 text-tinta-2">Carregando os números…</p>
        </>
      }
    >
      <Numbers searchParams={searchParams} />
    </Suspense>
  );
}

async function Numbers({ searchParams }: { searchParams: PageProps<"/b/numeros">["searchParams"] }) {
  const session = await requireStaff();
  const params = await searchParams;
  await connection(); // "hoje" depende do relógio da requisição
  const today = toDayKeyBR(new Date());
  const period = periodFromParams(params, today);
  const db = getDb();
  const barbers = await listActiveBarbers(db);
  const barberId = barbers.find((b) => b.id === params.recorte)?.id ?? null;
  const monthKey = (period.kind === "ano" ? today : period.end < today ? period.end : today).slice(0, 7);
  await ensureRecurringExpenses(db, today); // despesas fixas do mês antes de somar
  const [view, goals] = await Promise.all([getNumbersView(db, { period, barberId, today }), getMonthGoalsSummary(db, { monthKey, today })]);
  const c = view.current;
  const isUnit = barberId === null;
  const isOwner = hasOwnerAccess(session.role);
  const comparison = comparisonLabel(period, today);
  const keep = { periodo: period.kind, data: period.end < today ? period.end : today, recorte: barberId ?? undefined };
  const empty = c.clients === 0 && c.totalCents === 0;

  return (
    <div className="space-y-7">
      <ScreenTop title="Números" aside={<span className="text-tinta-topo">{monthName(monthKey, today).replace(/^./, (l) => l.toUpperCase())}</span>}>
        <RecorteNav basePath="/b/numeros" params={{ periodo: keep.periodo, data: keep.data }} barbers={barbers} selected={barberId} />
        <PeriodNav period={period} today={today} params={{ recorte: barberId ?? undefined }} />
        <div className="pt-1">
          <p className="text-tinta-topo">{entrouLabel(period, today)}</p>
          <MoneyValue cents={c.totalCents} size="total" className="block font-bold" />
          <ChangeLine percent={view.change.total} text={changeText(view.change.total, comparison)} className="mt-1.5" />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <BigStat value={c.clients} label={c.clients === 1 ? "cliente" : "clientes"} />
          <BigStat value={c.occupancyPercent === null ? "—" : `${c.occupancyPercent}%`} label="agenda ocupada" />
          {c.profitCents !== null ? (
            <BigStat value={<span className="whitespace-nowrap">{reaisInt(c.profitCents)}</span>} label="lucro" />
          ) : (
            <BigStat value={reaisInt(c.tm.generalCents)} label="ticket médio" />
          )}
        </div>
      </ScreenTop>

      <div className="grid grid-cols-2 gap-2">
        <CardLink
          href={hrefWith("/b/metas", { mes: monthKey, recorte: barberId ?? undefined })}
          title="Metas do mês"
          hint={goals.length > 0 ? goals.map((g) => `${g.name} ${g.percentDone}%`).join(", ") : "Sem meta"}
          strong
        />
        <CardLink href={hrefWith("/b/mes-a-mes", { recorte: barberId ?? undefined })} title="Mês a mês" hint="e médias" />
      </div>

      {empty && (
        <Notice tone="neutro" title="Nenhuma comanda fechada neste período">
          Os números aparecem quando as comandas forem finalizadas. Use as setas para ver outro período.
        </Notice>
      )}

      {!isUnit && (
        <p className="text-sm text-tinta-2">Recorrência do clube e despesas são da Unidade: aqui só entram as comandas de {barbers.find((b) => b.id === barberId)?.name}.</p>
      )}

      <SectionColumns>
        <section aria-labelledby="origem" className="space-y-3">
          <SectionTitle id="origem">De onde veio</SectionTitle>
          <div className="space-y-3">
            {c.sources
              .filter((s) => isUnit || s.key !== "RECURRENCE")
              .map((s) => (
                <ShareBar key={s.key} label={SOURCE_LABELS[s.key]} value={reaisInt(s.cents)} percent={s.percent} />
              ))}
          </div>
        </section>

        <section aria-labelledby="ticket" className="space-y-3">
          <div>
            <SectionTitle id="ticket">Ticket</SectionTitle>
            <p className="text-tinta-2">Como na planilha: tudo que entrou dividido {c.clients === 1 ? "pelo cliente" : `pelos ${c.clients} clientes`}.</p>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <StatCard label="Ticket médio geral">
              <MoneyValue cents={c.tm.generalCents} size="lg" condensed className="font-bold" />
            </StatCard>
            <StatCard label={isUnit ? "Serviços (avulso + clube)" : "Serviços"}>
              <MoneyValue cents={c.tm.servicesCents} size="lg" condensed className="font-bold" />
            </StatCard>
            <StatCard label="Extra">
              <MoneyValue cents={c.tm.extraCents} size="lg" condensed className="font-bold" />
            </StatCard>
            <StatCard label="Produto">
              <MoneyValue cents={c.tm.productCents} size="lg" condensed className="font-bold" />
            </StatCard>
          </div>
          <ChangeLine percent={view.change.tmGeneral} text={changeText(view.change.tmGeneral, comparison)?.replace(/^/, "Ticket geral: ") ?? null} className="text-sm" />
          {c.paid.count > 0 && (
            <>
              <p className="text-tinta-2">Nas {plural(c.paid.count, "comanda paga", "comandas pagas")}:</p>
              <div className="grid grid-cols-3 gap-2">
                <StatCard label="Mediana" size="sm">
                  {reaisInt(c.paid.medianCents)}
                </StatCard>
                <StatCard label="Menor" size="sm">
                  {reaisInt(c.paid.minCents)}
                </StatCard>
                <StatCard label="Maior" size="sm">
                  {reaisInt(c.paid.maxCents)}
                </StatCard>
              </div>
              <p className="text-tinta-2">Metade das comandas ficou em até {reaisInt(c.paid.medianCents)}.</p>
            </>
          )}
        </section>

        {isUnit && c.profitCents !== null && c.expensesCents !== null && (
          <section aria-labelledby="saidas" className="space-y-3">
            <SectionTitle id="saidas">Entradas e saídas</SectionTitle>
            <LineList>
              <Line label="Entrou" value={<MoneyValue cents={c.totalCents} className="font-semibold" />} />
              <Line label="Taxas da maquininha" muted value={<>− <MoneyValue cents={c.feesCents} /></>} />
              <Line label="Custo dos produtos vendidos" muted value={<>− <MoneyValue cents={c.productCostCents} /></>} />
              {(c.commissionsCents ?? 0) > 0 && <Line label="Comissões do período (pendentes e pagas)" muted value={<>− <MoneyValue cents={c.commissionsCents ?? 0} /></>} />}
              <Line label="Despesas (aluguel, luz, produtos...)" muted value={<>− <MoneyValue cents={c.expensesCents} /></>} />
              <Line label="Lucro" strong value={<MoneyValue cents={c.profitCents} size="md" condensed className="font-bold" />} />
            </LineList>
            <ChangeLine percent={view.change.profit} text={changeText(view.change.profit, comparison)?.replace(/^/, "Lucro: ") ?? null} className="text-sm" />
            {isOwner && (
              <div className="grid grid-cols-2 gap-2">
                <PillLink href="/b/despesas/nova" className="min-h-12">
                  Nova despesa
                </PillLink>
                <PillLink href={hrefWith("/b/despesas", { mes: monthKey })} tone="contorno" className="min-h-12">
                  Ver despesas
                </PillLink>
              </div>
            )}
          </section>
        )}

        {c.extrasByType.length > 0 && (
          <section aria-labelledby="extras" className="space-y-3">
            <SectionTitle id="extras">Extras feitos</SectionTitle>
            <div className="grid grid-cols-3 gap-2">
              {c.extrasByType.map((e) => (
                <div key={e.refId} className="min-w-0 rounded-md border border-linha bg-cartao p-3">
                  <div className="font-condensed text-[1.75rem] leading-none font-bold">{e.count}</div>
                  <div className="text-sm break-words text-tinta-2">{pluralName(e.name, e.count)}</div>
                </div>
              ))}
            </div>
          </section>
        )}

        <section aria-labelledby="clube" className="space-y-3">
          <SectionTitle id="clube">Clube</SectionTitle>
          <div className="grid grid-cols-2 gap-2">
            {isUnit && <StatCard label="Assinantes ativos">{view.activeSubscribers}</StatCard>}
            <StatCard label="Visitas de assinante">{c.clubVisits}</StatCard>
          </div>
        </section>

        {isUnit && view.perBarber.length > 0 && (
          <section aria-labelledby="barbeiros" className="space-y-2">
            <SectionTitle id="barbeiros">Por barbeiro</SectionTitle>
            <LineList>
              {view.perBarber.map((b) => (
                <Line
                  key={b.id}
                  label={
                    <span>
                      <span className="font-semibold">{b.name}</span>
                      <span className="text-tinta-2">
                        {" "}
                        {plural(b.clients, "cliente")}
                        {b.occupancyPercent !== null && `, ${b.occupancyPercent}% ocupado`}
                      </span>
                    </span>
                  }
                  value={<MoneyValue cents={b.totalCents} className="font-semibold" />}
                />
              ))}
            </LineList>
          </section>
        )}

        {c.topMenuItems.length > 0 && (
          <section aria-labelledby="pedidos" className="space-y-3">
            <SectionTitle id="pedidos">Mais pedidos</SectionTitle>
            <RankBars items={c.topMenuItems.slice(0, 5)} />
          </section>
        )}

        {period.kind !== "dia" && c.clients > 0 && (
          <section aria-labelledby="dias" className="space-y-3">
            <SectionTitle id="dias">Dias mais fortes</SectionTitle>
            <WeekdayBars weekdays={c.weekdays} openWeekdays={view.openWeekdays} />
          </section>
        )}
      </SectionColumns>

      {isOwner && (
        <a href={hrefWith("/b/numeros/exportar", { periodo: period.kind, data: keep.data, recorte: barberId ?? undefined })} download className={bigActionClass("contorno", "min-h-[52px] text-base")}>
          <Download aria-hidden className="size-5" />
          Exportar .xlsx
        </a>
      )}
    </div>
  );
}
