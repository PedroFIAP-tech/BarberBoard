import { discardImportAction } from "@/app/importar/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatDateBR, formatDateTimeBR } from "@/lib/dates";
import { plural } from "@/lib/labels";
import { formatBRL } from "@/lib/money";
import type { PendingImportView, Period } from "@/server/import/queries";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PaymentBadge } from "@/components/ui-barber/payment";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { ConfirmForm } from "./confirm-form";
import { Row, RowList, Section, Stat } from "@/components/parts";

export function PeriodText({ period }: { period: Period }) {
  if (!period.from || !period.to) return null;
  const from = formatDateBR(period.from);
  const to = formatDateBR(period.to);
  return <>{from === to ? from : `${from} a ${to}`}</>;
}

export function PendingPreview({ view }: { view: PendingImportView }) {
  const { summary } = view;

  return (
    <div className="space-y-4">
      <ScreenTop compact title="Prévia da importação" back={{ href: "/importar", label: "Importações" }}>
        <p className="truncate text-talco">
          {view.batch.fileName} · <PeriodText period={view.period} />
        </p>
      </ScreenTop>

      <div className="grid grid-cols-2 gap-2">
        <Stat label="Visitas novas" value={summary.total.count} hint={formatBRL(summary.total.totalCents)} />
        <Stat
          label="A classificar"
          value={summary.unclassified.count}
          hint={summary.unclassified.count > 0 ? formatBRL(summary.unclassified.totalCents) : "nenhuma"}
        />
      </div>

      {summary.total.count > 0 && (
        <Section title="Vão entrar" count={summary.total.count}>
          <p className="mb-2 text-sm text-navalha-texto">
            {plural(summary.classified.count, "visita")} com itens pela regra de valor (
            {formatBRL(summary.classified.totalCents)}) · {summary.unclassified.count} a classificar depois (
            {formatBRL(summary.unclassified.totalCents)})
          </p>
          <RowList>
            {view.toImport.map((v) => (
              <Row
                key={v.comanda}
                title={`${formatDateTimeBR(v.performedAt)} · ${v.barberName}`}
                value={<MoneyValue cents={v.valueCents} />}
                detail={
                  <span className="flex flex-wrap items-center gap-1.5">
                    <PaymentBadge method={v.paymentMethod} />
                    {v.ruleLabel ?? <Badge variant="warning">a classificar</Badge>}
                  </span>
                }
              />
            ))}
          </RowList>
        </Section>
      )}

      {view.openTodayByBarber.length > 0 && (
        <p className="px-1 text-navalha-texto">
          Em andamento hoje (ainda abertas, fecham no fim do dia):{" "}
          {view.openTodayByBarber.map((b) => `${b.name}: ${b.count}`).join(" · ")}
        </p>
      )}

      {view.openPast.length > 0 && (
        <Section title="Pendentes de dias anteriores" count={view.openPast.length} defaultOpen tone="warning">
          <p className="font-medium">
            {view.openPastByBarber.map((b) => `${b.name}: ${b.count}`).join(" · ")}
          </p>
          <p className="mt-1 mb-2 text-sm text-navalha-texto">
            Comandas de dias anteriores ainda abertas. Finalize estas comandas no App Barber e importe de novo.
          </p>
          <details>
            <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-latao-texto underline underline-offset-4">Ver comandas</summary>
            <RowList>
              {view.openPast.map((r) => (
                <Row
                  key={r.comanda}
                  title={`${formatDateTimeBR(r.scheduledAt)} · ${r.professionals}`}
                  value={formatBRL(r.valueCents)}
                />
              ))}
            </RowList>
          </details>
        </Section>
      )}

      {view.errors.length > 0 && (
        <Section title="Com erro (não entram)" count={view.errors.length} defaultOpen tone="danger">
          <RowList>
            {view.errors.map((e) => (
              <Row
                key={`${e.rowNumber}-${e.field}`}
                title={`Linha ${e.rowNumber}${e.comanda ? ` · comanda ${e.comanda}` : ""}`}
                detail={`${e.field}: ${e.message}`}
              />
            ))}
          </RowList>
        </Section>
      )}

      {view.warnings.length > 0 && (
        <Section title="Avisos" count={view.warnings.length} tone="warning">
          <RowList>
            {view.warnings.map((w) => (
              <Row key={w.comanda} title={`Comanda ${w.comanda}`} detail={w.message} />
            ))}
          </RowList>
        </Section>
      )}

      {view.toConfirmByBarber.map((b) => (
        <p key={b.name} className="rounded-md border border-linha bg-toalha px-4 py-3">
          <span className="font-semibold">
            {plural(b.count, `comanda do ${b.name}`, `comandas do ${b.name}`)} a confirmar ({formatBRL(b.totalCents)})
          </span>
          <span className="mt-0.5 block text-sm text-navalha-texto">
            Não entram no faturamento agora: o {b.name} confirma cada uma (pagamento, clube ou &quot;não veio&quot;) no
            lançamento do dia.
          </span>
        </p>
      ))}
      {(view.confirmUpdatedCount > 0 || view.confirmCancelledCount > 0) && (
        <p className="px-1 text-sm text-navalha-texto">
          Comandas a confirmar que mudaram no App Barber: {plural(view.confirmUpdatedCount, "atualizada", "atualizadas")} ·{" "}
          {plural(view.confirmCancelledCount, "cancelada", "canceladas")}
        </p>
      )}

      <Section title="Fora da importação" count={view.duplicateCount + view.openFutureCount + view.cancelledCount} tone="muted">
        <RowList>
          <Row title="Já importadas antes" value={view.duplicateCount} />
          <Row title="Agendadas (datas futuras)" value={view.openFutureCount} />
          <Row title="Canceladas" value={view.cancelledCount} />
        </RowList>
      </Section>

      <ConfirmForm
        batchId={view.batch.id}
        baseCount={summary.total.count}
        toConfirmCount={view.toConfirmByBarber.reduce((sum, b) => sum + b.count, 0)}
        confirmChanges={view.confirmUpdatedCount + view.confirmCancelledCount}
        review={view.review}
        barbers={view.barbers}
      />

      <form action={discardImportAction.bind(null, view.batch.id)} className="pb-2 text-center">
        <Button type="submit" variant="ghost" className="text-navalha-texto underline underline-offset-4">
          Descartar prévia
        </Button>
      </form>
    </div>
  );
}
