import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { ApplyAllOptions, OneTapOptions } from "@/components/classify/option-buttons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { PaymentBadge } from "@/components/ui-barber/payment";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTimeBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { plural } from "@/lib/labels";
import { formatBRL } from "@/lib/money";
import { getClassifyView } from "@/server/classify";

export const metadata: Metadata = { title: "Classificar · BarberBoard" };

export default function ClassificarPage({ searchParams }: PageProps<"/b/classificar">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop compact title="Classificar visitas" />
          <p className="mt-6 text-tinta-2">Carregando…</p>
        </>
      }
    >
      <Classify searchParams={searchParams} />
    </Suspense>
  );
}

async function Classify({ searchParams }: { searchParams: PageProps<"/b/classificar">["searchParams"] }) {
  const { feito, erro } = await searchParams;
  await connection();
  const view = await getClassifyView(getDb());
  const done = Number(feito);

  return (
    <div className="space-y-4">
      <ScreenTop compact title="Classificar visitas">
        <div className="flex items-center justify-between gap-3">
          <p className="text-tinta-topo">
            {view.totalPending === 0 ? "Nenhuma visita a classificar." : `${plural(view.totalPending, "visita")} sem itens`}
          </p>
          <Link href="/b/regras" className="inline-flex min-h-11 shrink-0 items-center rounded-full border border-campo px-4 font-semibold text-tinta hover:bg-tinta/10">
            Regras de valor
          </Link>
        </div>
      </ScreenTop>

      {Number.isInteger(done) && done > 0 && (
        <Alert>
          <AlertDescription>{plural(done, "visita classificada", "visitas classificadas")}.</AlertDescription>
        </Alert>
      )}
      {typeof erro === "string" && erro && (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      {view.totalPending === 0 && (
        <Notice title="Tudo classificado">
          O faturamento já está separado em Serviço, Extra e Produto. Quando importar comandas novas, as que não tiverem regra de
          valor aparecem aqui.
        </Notice>
      )}
      {view.shown < view.totalPending && (
        <p className="text-sm text-tinta-2">Mostrando as {view.shown} mais recentes.</p>
      )}

      <div className="space-y-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-6 lg:space-y-0">
        {view.groups.map((group) => (
          <section key={group.amountCents} className="rounded-md border border-linha bg-cartao">
            <header className="flex items-baseline justify-between gap-3 px-4 pt-3">
              <h2>
                <MoneyValue cents={group.amountCents} size="lg" />
              </h2>
              <span className="text-sm text-muted-foreground">{plural(group.visits.length, "visita")}</span>
            </header>

            <div className="space-y-2 px-4 pt-2">
              {group.options.length > 0 ? (
                group.visits.length > 1 && <ApplyAllOptions amountCents={group.amountCents} count={group.visits.length} options={group.options} />
              ) : (
                <p className="text-tinta-2">
                  Nenhuma regra nem serviço de {formatBRL(group.amountCents)}.{" "}
                  <Link href={`/b/regras/nova?valor=${group.amountCents}`} className="font-semibold text-tinta underline underline-offset-4">
                    Criar regra de {formatBRL(group.amountCents)}
                  </Link>{" "}
                  ou abra a visita para escolher os itens.
                </p>
              )}
            </div>

            <ul className="mt-2 divide-y divide-linha border-t border-linha">
              {group.visits.map((v) => (
                <li key={v.id} className="space-y-2 px-4 py-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="min-w-0 truncate">
                      {formatDateTimeBR(v.performedAt)} · {v.barberName}
                    </span>
                    <PaymentBadge method={v.paymentMethod} className="shrink-0" />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <OneTapOptions appointmentId={v.id} options={group.options} returnTo="/b/classificar" />
                    <Link href={`/b/visitas/${v.id}`} className={buttonVariants({ variant: "ghost", className: "h-11" })}>
                      {group.options.length > 0 ? "Outro…" : "Escolher itens…"}
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
