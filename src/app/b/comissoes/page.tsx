import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { payoutAction } from "@/app/b/comissoes/actions";
import { PaymentSubmitButtons } from "@/components/clube/payment-submit";
import { CommissionMonth } from "@/components/comissoes/commission-month";
import { FlashNotice } from "@/components/mais/form-parts";
import { hrefWith, MonthNav, RecorteNav } from "@/components/numeros/parts";
import { PillLink } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { monthName } from "@/domain/periods";
import { hasOwnerAccess } from "@/domain/roles";
import { isValidMonthKey, shiftMonthKey, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { formatBps } from "@/lib/money";
import { requireStaff } from "@/server/auth/session";
import { getCommissionMonthView, getCommissionsOverview, hasCommission } from "@/server/commissions";

export const metadata: Metadata = { title: "Comissão · Barbearia PH" };

const capitalize = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export default function ComissoesPage({ searchParams }: PageProps<"/b/comissoes">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop title="Comissão" back={{ href: "/b/mais", label: "Mais" }} />
          <p className="mt-6 text-tinta-2">Carregando…</p>
        </>
      }
    >
      <Commissions searchParams={searchParams} />
    </Suspense>
  );
}

async function Commissions({ searchParams }: { searchParams: PageProps<"/b/comissoes">["searchParams"] }) {
  const session = await requireStaff();
  const sp = await searchParams;
  await connection();
  const db = getDb();
  const today = toDayKeyBR(new Date());
  const currentMonth = today.slice(0, 7);
  const monthKey = isValidMonthKey(sp.mes) && sp.mes <= currentMonth ? sp.mes : currentMonth;
  const owner = hasOwnerAccess(session.role);
  const monthNav = (barberId: string | null) => (
    <MonthNav
      basePath="/b/comissoes"
      monthKey={monthKey}
      label={capitalize(monthName(monthKey))}
      prevMonth={shiftMonthKey(monthKey, -1)}
      nextMonth={monthKey < currentMonth ? shiftMonthKey(monthKey, 1) : null}
      maxMonth={currentMonth}
      params={{ recorte: barberId }}
    />
  );

  // Barbeiro: só a própria, e só se tiver regra (o Paulo é dono e nunca tem comissão).
  if (!owner) {
    if (!session.barberId || !(await hasCommission(db, session.barberId, session.role))) redirect("/b/mais?sem-permissao=1");
    const view = await getCommissionMonthView(db, { barberId: session.barberId, monthKey, today });
    if (!view) redirect("/b/mais");
    return (
      <div className="space-y-6">
        <ScreenTop title="Minha comissão do mês" back={{ href: "/b/mais", label: "Mais" }}>
          {monthNav(null)}
        </ScreenTop>
        <CommissionMonth view={view} today={today} self />
      </div>
    );
  }

  const overview = await getCommissionsOverview(db, { monthKey });
  const earners = overview.filter((o) => !o.neverEarns && (o.rule !== null || o.totalCents > 0));
  const requested = typeof sp.recorte === "string" ? overview.find((o) => o.barberId === sp.recorte) : undefined;
  const selected = requested ?? earners[0] ?? null;
  const view = selected ? await getCommissionMonthView(db, { barberId: selected.barberId, monthKey, today }) : null;

  return (
    <div className="space-y-6">
      <ScreenTop title="Comissões" back={{ href: "/b/mais", label: "Mais" }}>
        {monthNav(selected?.barberId ?? null)}
        {overview.length > 1 && (
          <RecorteNav basePath="/b/comissoes" params={{ mes: monthKey }} barbers={overview.map((o) => ({ id: o.barberId, name: o.name }))} selected={selected?.barberId ?? null} withUnit={false} />
        )}
      </ScreenTop>
      <FlashNotice ok={sp.ok} erro={sp.erro} />

      <section aria-labelledby="por-barbeiro" className="space-y-2">
        <SectionTitle id="por-barbeiro">Por barbeiro em {monthName(monthKey, today)}</SectionTitle>
        <ul className="border-t border-linha">
          {overview.map((o) => (
            <li key={o.barberId} className="border-b border-linha">
              <Link href={hrefWith("/b/comissoes", { mes: monthKey, recorte: o.barberId })} className="flex min-h-14 items-center justify-between gap-3 py-2.5">
                <span className="min-w-0">
                  <span className="block font-semibold">{o.name}</span>
                  <span className="block text-sm text-tinta-2">
                    {o.neverEarns
                      ? "Dono: sem comissão"
                      : o.rule
                        ? `${formatBps(o.rule.serviceBps)} serviços · ${formatBps(o.rule.productBps)} produtos`
                        : "Sem regra: sem comissão"}
                  </span>
                </span>
                {o.totalCents > 0 && (
                  <span className="shrink-0 text-right">
                    <MoneyValue cents={o.totalCents} className="block font-semibold" />
                    <span className="block text-[0.8125rem] text-tinta-2">
                      pendente <MoneyValue cents={o.pendingCents} />
                    </span>
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {selected && view && (
        <section aria-labelledby="barbeiro" className="space-y-4">
          <SectionTitle
            id="barbeiro"
            action={
              selected.neverEarns ? undefined : (
                <PillLink href={hrefWith("/b/comissoes/regra", { recorte: selected.barberId })} tone="contorno" className="min-h-11 text-sm font-medium">
                  Editar %
                </PillLink>
              )
            }
          >
            {view.barberName}
          </SectionTitle>
          {selected.neverEarns ? (
            <Notice tone="neutro" title={`${view.barberName} é dono da barbearia`}>
              Dono não tem comissão.
            </Notice>
          ) : (
            <>
              {!view.rule && view.details.length === 0 && (
                <Notice tone="neutro" title="Sem comissão neste mês">
                  Para ter comissão, cadastre a % em &quot;Editar %&quot;, valendo a partir de um mês.
                </Notice>
              )}
              <CommissionMonth view={view} today={today} self={false} />
              {view.summary.pendingCents > 0 && (
                <form action={payoutAction} className="space-y-2 rounded-md border border-linha bg-cartao p-3.5">
                  <input type="hidden" name="requestId" value={randomUUID()} />
                  <input type="hidden" name="barberId" value={view.barberId} />
                  <input type="hidden" name="month" value={monthKey} />
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold">Registrar pagamento</span>
                    <MoneyValue cents={view.summary.pendingCents} className="font-semibold" />
                  </div>
                  <p className="text-sm text-tinta-2">
                    Paga as {view.summary.pendingCount} pendentes de {monthName(monthKey, today)} e cria a despesa Comissão de hoje. Ela não conta duas vezes no lucro. Toque na forma:
                  </p>
                  <PaymentSubmitButtons />
                </form>
              )}
              {view.payouts.length > 0 && (
                <p className="text-sm text-tinta-2">
                  {view.payouts.length === 1 ? "Pagamento registrado" : "Pagamentos registrados"}:{" "}
                  {view.payouts.map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && ", "}
                      <MoneyValue cents={p.amountCents} /> em {toDayKeyBR(p.paidAt).split("-").reverse().slice(0, 2).join("/")}
                    </span>
                  ))}
                  . A despesa está em Despesas.
                </p>
              )}
            </>
          )}
        </section>
      )}
      {!selected && <Notice tone="neutro">Nenhum barbeiro ativo.</Notice>}
    </div>
  );
}
