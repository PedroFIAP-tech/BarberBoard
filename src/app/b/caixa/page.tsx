import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { BarberCashCards, CashTop, FeesLine, OpenComandasNotice } from "@/components/caixa/cash-day";
import { CashCheckForm } from "@/components/closing/cash-check-form";
import { RevenueSources } from "@/components/closing/day-summary";
import { DayVisits } from "@/components/closing/day-visits";
import { DayStepper } from "@/components/ui-barber/day-stepper";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { poleSegments } from "@/domain/pole";
import { isValidDayKey, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { plural } from "@/lib/labels";
import { requireStaff } from "@/server/auth/session";
import { getDayClosingView } from "@/server/closing";
import { ensureRecurringExpenses } from "@/server/expenses";

export const metadata: Metadata = { title: "Caixa · Barbearia PH" };

// Caixa do dia: só comandas FECHADAS do dia (Brasília). Entrou = soma dos pagamentos; ticket = de
// quem pagou (clube fora); gaveta = troco + dinheiro recebido − despesas em dinheiro.
export default function CaixaPage({ searchParams }: PageProps<"/b/caixa">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop eyebrow="Barbearia PH" title="Caixa do dia" />
          <p className="mt-6 text-tinta-2">Carregando o dia…</p>
        </>
      }
    >
      <CashDay searchParams={searchParams} />
    </Suspense>
  );
}

async function CashDay({ searchParams }: { searchParams: PageProps<"/b/caixa">["searchParams"] }) {
  await requireStaff();
  const { dia, lancada, excluida } = await searchParams;
  await connection(); // "hoje" depende do relógio da requisição
  const today = toDayKeyBR(new Date());
  const dayKey = isValidDayKey(dia) ? dia : today;
  await ensureRecurringExpenses(getDb(), today); // despesa fixa em dinheiro abate a gaveta
  const view = await getDayClosingView(getDb(), { dayKey });
  const { summary, cash } = view;
  const empty = cash.clients === 0;
  const segments = poleSegments(cash.byMethod.map((p) => ({ method: p.method, cents: p.grossCents })));
  const monday = weekdayOfDayKey(dayKey) === 1;

  return (
    <div className="space-y-7">
      <ScreenTop eyebrow="Barbearia PH" title="Caixa do dia">
        <DayStepper basePath="/b/caixa" dayKey={dayKey} today={today} max={today} />
        <CashTop cash={cash} segments={segments} isToday={dayKey === today} />
      </ScreenTop>

      {(lancada === "1" || excluida === "1") && <Notice>{lancada === "1" ? "Visita lançada." : "Visita excluída."}</Notice>}

      {view.openComandas.count > 0 && <OpenComandasNotice count={view.openComandas.count} totalCents={view.openComandas.totalCents} dayKey={dayKey} />}

      {empty && (
        <Notice tone="neutro" title={monday ? "A barbearia fecha às segundas" : "Nenhuma comanda fechada neste dia"}>
          {monday ? "Segunda não tem movimento. Escolha outro dia nas setas acima." : "As comandas entram aqui quando são finalizadas na Agenda."}
        </Notice>
      )}

      {/* Desktop: o que entrou à esquerda; a gaveta, as taxas e o histórico a confirmar à direita. */}
      <div className="space-y-7 lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-8 lg:space-y-0">
        <div className="space-y-7">
          {!empty && (
            <>
              <RevenueSources summary={summary} />
              <BarberCashCards cash={cash} barbers={view.barbers} />
              {cash.clubClients > 0 && (
                <p className="rounded-md border border-linha bg-cartao px-4 py-3">
                  <span className="font-semibold">{plural(cash.clubClients, "visita de clube", "visitas de clube")}</span>
                  <span className="block text-sm text-tinta-2">Assinantes: contam em clientes, ficam fora do ticket de quem pagou. A mensalidade é Recorrência, fora do caixa.</span>
                </p>
              )}
            </>
          )}
        </div>

        <div className="space-y-7">
          {(!empty || view.closing || view.cashExpensesCents > 0) && (
            <CashCheckForm
              key={`${dayKey}-${view.closing?.closedAt.toISOString() ?? "novo"}`}
              dayKey={dayKey}
              cashSalesCents={cash.cashCents}
              cashExpensesCents={view.cashExpensesCents}
              suggestedOpeningCashCents={view.suggestedOpeningCashCents}
              closing={view.closing}
              stale={view.stale}
            />
          )}

          {!empty && <FeesLine cash={cash} />}

          {view.toConfirm.map((t) => (
            <p key={t.barberName} className="rounded-md border border-linha px-4 py-3 text-sm text-tinta-2">
              Histórico do App Barber: {t.barberName} tem {plural(t.count, "comanda", "comandas")} a confirmar (<MoneyValue cents={t.totalCents} />
              ), fora do caixa.{" "}
              <Link href={`/b/lancar?dia=${dayKey}`} className="inline-flex min-h-11 items-center font-semibold text-tinta underline underline-offset-4">
                Confirmar
              </Link>
            </p>
          ))}
        </div>
      </div>

      <DayVisits visits={view.visits} dayKey={dayKey} historyLaunch={dayKey < today} />
    </div>
  );
}
