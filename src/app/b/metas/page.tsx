import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Line, LineList, MonthNav, RecorteNav, hrefWith, reaisInt, signedReais } from "@/components/numeros/parts";
import { BigActionLink } from "@/components/ui-barber/buttons";
import { Notice } from "@/components/ui-barber/notice";
import { ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { SectionColumns } from "@/components/ui-barber/section-columns";
import type { GoalProgress } from "@/domain/goals";
import { monthName } from "@/domain/periods";
import { isValidMonthKey, shiftMonthKey, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { plural } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { hasOwnerAccess } from "@/domain/roles";
import { requireStaff } from "@/server/auth/session";
import { getGoalsView, type GoalScopeView } from "@/server/goals";

export const metadata: Metadata = { title: "Metas · Barbearia PH" };

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export default function MetasPage({ searchParams }: PageProps<"/b/metas">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop title="Metas do mês" back={{ href: "/b/numeros", label: "Números" }} />
          <p className="mt-6 text-tinta-2">Carregando as metas…</p>
        </>
      }
    >
      <Goals searchParams={searchParams} />
    </Suspense>
  );
}

async function Goals({ searchParams }: { searchParams: PageProps<"/b/metas">["searchParams"] }) {
  const session = await requireStaff();
  const params = await searchParams;
  await connection();
  const today = toDayKeyBR(new Date());
  const currentMonth = today.slice(0, 7);
  const monthKey = isValidMonthKey(params.mes) && params.mes <= currentMonth ? params.mes : currentMonth;
  const view = await getGoalsView(getDb(), { monthKey, today });

  // Recorte: o da URL; sem ele, o próprio barbeiro logado; senão a Unidade.
  const fromUrl = params.recorte === "unidade" ? null : view.scopes.find((s) => s.barberId === params.recorte);
  const mine = view.scopes.find((s) => s.barberId === session.barberId);
  const scope: GoalScopeView = params.recorte === "unidade" ? view.unit : (fromUrl ?? mine ?? view.unit);
  const p = scope.progress;
  const isOwner = hasOwnerAccess(session.role);
  const isCurrent = monthKey === currentMonth;
  const finished = monthKey < currentMonth;
  const name = monthName(monthKey, today);
  const subject = scope.barberId === null ? "a Unidade está" : scope.barberId === session.barberId ? "você está" : `${scope.name} está`;
  const editHref = hrefWith("/b/metas/editar", { mes: monthKey, recorte: scope.barberId ?? "unidade" });
  const elapsedShown = Math.min(scope.workDays.elapsed, p.totalWorkDays);

  return (
    <div className="space-y-7">
      <ScreenTop
        title="Metas do mês"
        back={{ href: "/b/numeros", label: "Números" }}
        aside={<span className="text-tinta-topo">{isCurrent ? `${capitalize(name)}, dia ${Number(today.slice(8, 10))}` : capitalize(name)}</span>}
      >
        <MonthNav
          basePath="/b/metas"
          monthKey={monthKey}
          label={capitalize(monthName(monthKey))}
          prevMonth={shiftMonthKey(monthKey, -1)}
          nextMonth={isCurrent ? null : shiftMonthKey(monthKey, 1)}
          maxMonth={currentMonth}
          params={{ recorte: scope.barberId ?? "unidade" }}
        />
        <RecorteNav basePath="/b/metas" params={{ mes: monthKey }} barbers={view.barbers} selected={scope.barberId} unitFirst={false} />
        {scope.hasGoal && (
          <>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="font-condensed text-[4rem] leading-[0.95] font-bold whitespace-nowrap">{reaisInt(p.doneCents)}</span>
              <span className="whitespace-nowrap text-tinta-topo">de {reaisInt(p.targetCents)}</span>
            </div>
            <div
              role="img"
              aria-label={`${p.percentDone}% da meta feito; o esperado até hoje era ${p.expectedPercent}%`}
              className="relative h-[18px] rounded-full bg-cartao-alto"
            >
              <div className="listra-poste h-[18px] rounded-full" style={{ width: `${Math.min(100, p.percentDone)}%` }} />
              <div className="absolute -top-1.5 h-[30px] w-0.5 bg-tinta" style={{ left: `${Math.min(100, p.expectedPercent)}%` }} />
            </div>
            <div className="flex justify-between gap-3 text-sm text-tinta-topo">
              <span>{p.percentDone}% feito</span>
              <span className="text-right">traço = esperado até hoje ({p.expectedPercent}%)</span>
            </div>
          </>
        )}
      </ScreenTop>

      {params.ok === "1" && <Notice>Metas salvas.</Notice>}

      {!scope.hasGoal ? (
        <Notice
          tone="neutro"
          title={`Sem meta para ${name}`}
          action={
            isOwner && view.barbers.length > 0 ? (
              <BigActionLink href={editHref} tone="escura" className="min-h-12 text-base">
                Definir metas
              </BigActionLink>
            ) : undefined
          }
        >
          {!isOwner
            ? "O dono ainda não definiu a meta deste mês."
            : scope.barberId === null
              ? "Defina a meta de faturamento da Unidade ou a de cada barbeiro (a da Unidade vira a soma delas)."
              : "Defina quanto quer faturar no mês. Dividir por tipo é opcional."}
        </Notice>
      ) : (
        <>
          <PaceCard progress={p} finished={finished} subject={subject} />

          <SectionColumns max={2}>
            {scope.hasTypeGoals ? (
              <>
                <section aria-labelledby="tipos" className="space-y-2.5">
                  <SectionTitle id="tipos">Por tipo</SectionTitle>
                  <TypeTable scope={scope} />
                  <p className="text-sm text-tinta-2">“Por dia” já é a meta diária atualizada: o que falta dividido pelos dias que restam.</p>
                </section>

                <section aria-labelledby="ritmo" className="space-y-2.5">
                  <SectionTitle id="ritmo">Ritmo por tipo</SectionTitle>
                  <PaceTable scope={scope} />
                </section>
              </>
            ) : (
              <section aria-labelledby="tipos" className="space-y-2.5">
                <SectionTitle id="tipos">Feito por tipo</SectionTitle>
                <LineList>
                  <Line label={scope.barberId === null ? "Serviço (avulso + clube)" : "Serviço"} value={reaisInt(scope.done.serviceCents)} />
                  <Line label="Extra" value={reaisInt(scope.done.extraCents)} />
                  <Line label="Produto" value={reaisInt(scope.done.productCents)} />
                </LineList>
                <p className="text-sm text-tinta-2">A meta é a do faturamento total. Meta por tipo é opcional, em “Editar metas”.</p>
              </section>
            )}

            <section aria-labelledby="esperado" className="space-y-2.5">
              <SectionTitle id="esperado">Esperado até hoje</SectionTitle>
              <LineList>
                <Line label="Meta diária no começo do mês" value={reaisInt(p.dailyTargetCents)} />
                <Line label="Dias trabalhados" value={`${elapsedShown} de ${p.totalWorkDays}`} />
                <Line label="Dias que faltam" value={p.remainingWorkDays} />
                <Line label="Esperado até hoje" value={reaisInt(p.expectedToDateCents)} />
                <Line label="Feito" value={reaisInt(p.doneCents)} />
                <Line label="Diferença" strong value={signedReais(p.differenceCents)} />
              </LineList>
              <p className="text-sm text-tinta-2">
                {scope.override !== null
                  ? `Dias de trabalho ajustados à mão: ${plural(scope.override, "dia")}.`
                  : scope.frozen
                    ? `Mês fechado: ${plural(scope.workDays.total, "dia")} de trabalho, congelados no fechamento. Mudar os Horários não muda mais este mês.`
                    : "Os dias trabalhados vêm da agenda (horários e folgas): nada de contar na mão."}
                {scope.barberId === null &&
                  (view.unitOwnGoal ? " Meta própria da Unidade; feito = avulso + extra + produto + recorrência do clube." : " Meta da Unidade = soma das metas dos barbeiros; feito inclui a recorrência do clube.")}
              </p>
            </section>
          </SectionColumns>
        </>
      )}

      {isOwner && scope.hasGoal && (
        <BigActionLink href={editHref} tone="contorno" className="min-h-[52px] text-base">
          Editar metas e dias de trabalho
        </BigActionLink>
      )}
    </div>
  );
}

function PaceCard({ progress: p, finished, subject }: { progress: GoalProgress; finished: boolean; subject: string }) {
  let title: string;
  let body: string;
  if (p.remainingCents === 0) {
    title = "Meta batida";
    body = p.doneCents > p.targetCents ? `${reaisInt(p.doneCents - p.targetCents)} acima da meta.` : "Bateu a meta certinho.";
  } else if (finished || p.updatedDailyCents === null) {
    title = `Faltaram ${reaisInt(p.remainingCents)}`;
    body = `O mês fechou com ${p.percentDone}% da meta.`;
  } else {
    title = `${reaisInt(p.updatedDailyCents)} por dia`;
    const diff = p.differenceCents;
    const state = Math.round(diff / 100) === 0 ? "em dia com o esperado" : `${reaisInt(Math.abs(diff))} ${diff < 0 ? "abaixo" : "acima"} do esperado`;
    body = `nos ${plural(p.remainingWorkDays, "dia de trabalho", "dias de trabalho")} que ${p.remainingWorkDays === 1 ? "falta" : "faltam"}. Hoje ${subject} ${state}.`;
  }
  return (
    <section className="flex flex-col gap-1.5 rounded-md border border-tinta bg-cartao p-4">
      <span className="text-tinta-2">{p.remainingCents === 0 || finished ? "Resultado" : "Pra bater a meta"}</span>
      <span className="font-condensed text-[2.125rem] leading-tight font-bold">{title}</span>
      <span>{body}</span>
    </section>
  );
}

const TYPES = [
  { key: "service", label: "Serviço" },
  { key: "extra", label: "Extra" },
  { key: "product", label: "Produto" },
] as const;

const grid = "grid grid-cols-[minmax(0,1.25fr)_repeat(3,minmax(0,1fr))] gap-1.5 px-3";

function TypeTable({ scope }: { scope: GoalScopeView }) {
  const rows = [
    ...TYPES.map((t) => ({ label: t.label, p: scope.byType[t.key] })),
    { label: "Total", p: scope.progress },
  ];
  return (
    <div className="overflow-hidden rounded-md border border-linha" role="table" aria-label="Meta por tipo">
      <div role="row" className={cn(grid, "bg-cartao py-2.5 text-[0.8125rem] text-tinta-2")}>
        <span role="columnheader" />
        <span role="columnheader" className="text-right">Feito</span>
        <span role="columnheader" className="text-right">Falta</span>
        <span role="columnheader" className="text-right">Por dia</span>
      </div>
      {rows.map(({ label, p }) => (
        <div key={label} role="row" className={cn(grid, "border-t border-linha py-3", label === "Total" && "border-campo font-semibold")}>
          <span role="rowheader" className="min-w-0">
            <span className="font-semibold">{label}</span>
            <br />
            <span className="text-[0.8125rem] font-normal text-tinta-2">
              meta {reaisInt(p.targetCents)} · {p.percentDone}%
            </span>
          </span>
          <span role="cell" className="text-right whitespace-nowrap">{reaisInt(p.doneCents)}</span>
          <span role="cell" className="text-right whitespace-nowrap">{reaisInt(p.remainingCents)}</span>
          <span role="cell" className="text-right font-semibold whitespace-nowrap">{p.updatedDailyCents === null ? "—" : reaisInt(p.updatedDailyCents)}</span>
        </div>
      ))}
    </div>
  );
}

function PaceTable({ scope }: { scope: GoalScopeView }) {
  const rows = [
    ...TYPES.map((t) => ({ label: t.label, p: scope.byType[t.key] })),
    { label: "Total", p: scope.progress },
  ];
  return (
    <div className="overflow-hidden rounded-md border border-linha" role="table" aria-label="Ritmo da meta por tipo">
      <div role="row" className={cn(grid, "bg-cartao py-2.5 text-[0.8125rem] text-tinta-2")}>
        <span role="columnheader" />
        <span role="columnheader" className="text-right">Meta/dia</span>
        <span role="columnheader" className="text-right">Esperado</span>
        <span role="columnheader" className="text-right">Diferença</span>
      </div>
      {rows.map(({ label, p }) => (
        <div key={label} role="row" className={cn(grid, "border-t border-linha py-3", label === "Total" && "border-campo font-semibold")}>
          <span role="rowheader" className="font-semibold">{label}</span>
          <span role="cell" className="text-right whitespace-nowrap">{reaisInt(p.dailyTargetCents)}</span>
          <span role="cell" className="text-right whitespace-nowrap">{reaisInt(p.expectedToDateCents)}</span>
          <span role="cell" className="text-right whitespace-nowrap">{signedReais(p.differenceCents)}</span>
        </div>
      ))}
    </div>
  );
}
