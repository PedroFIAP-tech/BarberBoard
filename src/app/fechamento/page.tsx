import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { CashCheckForm } from "@/components/closing/cash-check-form";
import { BarberCards, DayTotals, FeesSection, RevenueSources } from "@/components/closing/day-summary";
import { DayVisits } from "@/components/closing/day-visits";
import { PRIMARY_NAV } from "@/components/nav/nav-items";
import { BigActionLink } from "@/components/ui-barber/buttons";
import { DayStepper } from "@/components/ui-barber/day-stepper";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { poleSegments } from "@/domain/pole";
import { isValidDayKey, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { plural } from "@/lib/labels";
import { getDayClosingView } from "@/server/closing";

// O botão "Confirmar agora" só aparece quando a tela /lancar estiver na navegação.
const lancarReady = PRIMARY_NAV.some((i) => i.href === "/lancar" && i.ready);

export const metadata: Metadata = { title: "Fechamento · BarberBoard" };

export default function FechamentoPage({ searchParams }: PageProps<"/fechamento">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop eyebrow="Fechamento do dia" title="Barbearia PH" />
          <p className="mt-6 text-navalha-texto">Carregando o dia…</p>
        </>
      }
    >
      <DayClosing searchParams={searchParams} />
    </Suspense>
  );
}

async function DayClosing({ searchParams }: { searchParams: PageProps<"/fechamento">["searchParams"] }) {
  const { dia, lancada, excluida } = await searchParams;
  await connection(); // "hoje" depende do relógio da requisição
  const today = toDayKeyBR(new Date());
  const dayKey = isValidDayKey(dia) ? dia : today;
  const view = await getDayClosingView(getDb(), { dayKey });
  const { summary } = view;
  const empty = summary.visitCount === 0;
  const segments = poleSegments(summary.byPayment.map((p) => ({ method: p.method, cents: p.grossCents })));
  const monday = weekdayOfDayKey(dayKey) === 1;

  return (
    <div className="space-y-6">
      <ScreenTop eyebrow="Fechamento do dia" title="Barbearia PH">
        <DayStepper basePath="/fechamento" dayKey={dayKey} today={today} />
      </ScreenTop>

      {(lancada === "1" || excluida === "1") && <Notice>{lancada === "1" ? "Visita lançada." : "Visita excluída."}</Notice>}

      <DayTotals summary={summary} segments={segments} isToday={dayKey === today} />

      {view.toConfirm.map((t) => (
        <Notice
          key={t.barberName}
          tone="latao"
          action={
            lancarReady && (
              <BigActionLink href={`/lancar?dia=${dayKey}`} tone="carvao" className="min-h-12 text-base">
                Confirmar agora
              </BigActionLink>
            )
          }
        >
          {t.barberName} tem {plural(t.count, "comanda", "comandas")} do App Barber para confirmar (<MoneyValue cents={t.totalCents} className="font-semibold" />
          ). {t.count === 1 ? "Ela só entra" : "Elas só entram"} no total depois de {t.count === 1 ? "confirmada" : "confirmadas"}.
        </Notice>
      ))}

      {empty && (
        <Notice tone="neutro" title={monday ? "A barbearia fecha às segundas" : "Nenhuma visita neste dia"}>
          {monday
            ? "Segunda não tem movimento. Escolha outro dia nas setas acima."
            : "Importe o Histórico de Comandas do App Barber ou lance as visitas do dia."}
        </Notice>
      )}

      {!empty && (
        <>
          <RevenueSources summary={summary} />
          <BarberCards summary={summary} barbers={view.barbers} />
          {summary.clubVisitCount > 0 && (
            <p className="rounded-md border border-linha bg-toalha px-4 py-3">
              <span className="font-semibold">Visitas de clube: {summary.clubVisitCount}</span>
              <span className="block text-sm text-navalha-texto">Assinantes: contam em clientes, ficam fora do ticket médio.</span>
            </p>
          )}
        </>
      )}

      {(!empty || view.closing) && (
        <CashCheckForm
          key={`${dayKey}-${view.closing?.closedAt.toISOString() ?? "novo"}`}
          dayKey={dayKey}
          cashSalesCents={summary.cashSalesCents}
          suggestedOpeningCashCents={view.suggestedOpeningCashCents}
          closing={view.closing}
          stale={view.stale}
        />
      )}

      <div className="space-y-3">
        <DayVisits visits={view.visits} dayKey={dayKey} />
        {!empty && <FeesSection summary={summary} />}
      </div>
    </div>
  );
}
