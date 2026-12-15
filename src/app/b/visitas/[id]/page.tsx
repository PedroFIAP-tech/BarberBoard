import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { deleteManualVisitAction, unclassifyVisitAction } from "@/app/b/visitas/actions";
import { OneTapOptions } from "@/components/classify/option-buttons";
import { rowsFromItems } from "@/components/items/editor-rows";
import { ManualVisitForm } from "@/components/items/manual-visit-form";
import { VisitItemsForm } from "@/components/items/visit-items-form";
import { Row, RowList } from "@/components/parts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateTimeBR, formatTimeBR, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { formatBps, formatBRL } from "@/lib/money";
import { listFees } from "@/server/catalog";
import { getEditorCatalog, getOptionsForAmount, hasActiveRuleFor } from "@/server/classify";
import { getVisitDetail } from "@/server/visits";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { FORM_COLUMN } from "@/components/ui-barber/section-columns";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Visita · BarberBoard" };

const KIND_LABEL = { MAIN: "Serviço", EXTRA: "Extra", PRODUCT: "Produto" } as const;

export default function VisitPage({ params, searchParams }: PageProps<"/b/visitas/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-tinta-2">Carregando a visita…</p>}>
      <VisitDetail params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function VisitDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: PageProps<"/b/visitas/[id]">["searchParams"];
}) {
  const [{ id }, { salvo, erro }] = await Promise.all([params, searchParams]);
  await connection();
  const db = getDb();
  const visit = await getVisitDetail(db, id);
  if (!visit) notFound();

  const pending = visit.classification === "PENDING";
  const manual = visit.source === "MANUAL";
  const [catalog, options, ruleExists, barbers, fees] = await Promise.all([
    getEditorCatalog(db, {
      serviceIds: visit.items.flatMap((i) => (i.serviceId ? [i.serviceId] : [])),
      productIds: visit.items.flatMap((i) => (i.productId ? [i.productId] : [])),
    }),
    getOptionsForAmount(db, visit.totalCents),
    hasActiveRuleFor(db, visit.totalCents),
    manual ? db.barber.findMany({ where: { OR: [{ active: true }, { id: visit.barberId }] }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
    manual ? listFees(db) : [],
  ]);
  const dayKey = toDayKeyBR(visit.performedAt);
  const returnTo = `/b/visitas/${visit.id}`;

  const editor = (
    <VisitItemsForm
      appointmentId={visit.id}
      totalCents={visit.totalCents}
      catalog={catalog}
      initialRows={rowsFromItems(visit.items)}
      canSaveAsRule={!ruleExists}
    />
  );

  return (
    <div className={cn("space-y-4", FORM_COLUMN)}>
      <ScreenTop compact title={<MoneyValue cents={visit.totalCents} size="xl" />} back={{ href: `/b/caixa?dia=${dayKey}`, label: "Fechamento do dia" }}>
        <p className="text-tinta-topo">
          {formatDateTimeBR(visit.performedAt, { withYear: true })} · {visit.barberName}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {pending ? <Badge variant="warning">a classificar</Badge> : visit.ruleLabel && <Badge variant="secondary">{visit.ruleLabel}</Badge>}
          <Badge variant="secondary">
            {visit.source === "APP_BARBER" ? `App Barber · comanda ${visit.externalId}` : "Lançada manualmente"}
          </Badge>
        </div>
      </ScreenTop>

      {salvo === "1" && (
        <Alert>
          <AlertDescription>Itens salvos.</AlertDescription>
        </Alert>
      )}
      {typeof erro === "string" && erro && (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      )}

      <section className="rounded-md border border-linha bg-cartao px-4 py-2">
        <RowList>
          <Row title="Pagamento" value={PAYMENT_METHOD_LABELS[visit.paymentMethod]} />
          <Row title={`Taxa da maquininha (${formatBps(visit.feeBps)})`} value={formatBRL(visit.feeCents)} />
          <Row title="Líquido" value={formatBRL(visit.netCents)} />
        </RowList>
      </section>

      {pending ? (
        <section className="space-y-3 rounded-md border border-linha bg-cartao p-4">
          <h2 className="text-sm font-medium">Classificar esta visita</h2>
          <p className="text-sm text-tinta-2">
            Veio do App Barber só com o total. Escolha o que foi feito para separar em Serviço, Extra e Produto.
          </p>
          {options.length > 0 && (
            <div className="flex flex-wrap gap-2">
              <OneTapOptions appointmentId={visit.id} options={options} returnTo={returnTo} />
            </div>
          )}
          <details open={options.length === 0}>
            <summary className="cursor-pointer py-2 text-sm text-tinta-2">Escolher os itens…</summary>
            <div className="pt-2">{editor}</div>
          </details>
        </section>
      ) : (
        <section className="rounded-md border border-linha bg-cartao px-4 py-2">
          <h2 className="pt-1 text-sm font-medium">Itens</h2>
          <RowList>
            {visit.items.map((item) => (
              <Row
                key={item.id}
                title={item.quantity > 1 ? `${item.quantity}× ${item.name}` : item.name}
                value={formatBRL(item.totalCents)}
                detail={`${KIND_LABEL[item.kind]}${item.quantity > 1 ? ` · ${formatBRL(item.unitPriceCents)} cada` : ""}`}
              />
            ))}
          </RowList>
          {manual ? (
            <details className="border-t py-2">
              <summary className="cursor-pointer py-2 text-sm font-medium">Editar visita</summary>
              <div className="space-y-3 pt-2">
                <ManualVisitForm
                  visitId={visit.id}
                  catalog={catalog}
                  barbers={barbers}
                  feeBpsByMethod={Object.fromEntries(fees.map((f) => [f.method, f.feeBps])) as Record<typeof visit.paymentMethod, number>}
                  initial={{
                    date: dayKey,
                    time: formatTimeBR(visit.performedAt),
                    barberId: visit.barberId,
                    paymentMethod: visit.paymentMethod,
                    rows: rowsFromItems(visit.items),
                    notes: visit.notes ?? "",
                  }}
                />
                <details>
                  <summary className="flex h-11 cursor-pointer list-none items-center justify-center text-sm text-destructive [&::-webkit-details-marker]:hidden">
                    Excluir visita…
                  </summary>
                  <form action={deleteManualVisitAction.bind(null, visit.id, dayKey)}>
                    <Button type="submit" variant="destructive" className="h-11 w-full">
                      Confirmar exclusão de {formatBRL(visit.totalCents)}
                    </Button>
                  </form>
                </details>
              </div>
            </details>
          ) : (
          <details className="border-t py-2">
            <summary className="cursor-pointer py-2 text-sm font-medium">Corrigir itens</summary>
            <div className="space-y-3 pt-2">
              {options.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  <OneTapOptions appointmentId={visit.id} options={options} returnTo={returnTo} />
                </div>
              )}
              {editor}
              {visit.source === "APP_BARBER" && (
                <form action={unclassifyVisitAction.bind(null, visit.id)}>
                  <Button type="submit" variant="ghost" className="h-11 w-full text-tinta-2">
                    Voltar para &quot;a classificar&quot;
                  </Button>
                </form>
              )}
            </div>
          </details>
          )}
        </section>
      )}

      {visit.notes && (
        <section className="rounded-md border border-linha bg-cartao p-4">
          <h2 className="text-sm font-medium">Observação</h2>
          <p className="mt-1 text-sm whitespace-pre-line text-tinta-2">{visit.notes}</p>
        </section>
      )}
    </div>
  );
}
