import Link from "next/link";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { formatDateTimeBR } from "@/lib/dates";
import { plural } from "@/lib/labels";
import { formatBRL } from "@/lib/money";
import type { CompletedImportView } from "@/server/import/queries";
import { PeriodText } from "./pending-preview";
import { Row, RowList, Section } from "@/components/parts";

export function ImportResult({ view }: { view: CompletedImportView }) {
  const { counts, created } = view;

  return (
    <div className="space-y-4">
      <ScreenTop compact title="Importação concluída" back={{ href: "/b/importar", label: "Importações" }}>
        <p className="truncate text-tinta-topo">
          {view.batch.fileName} · <PeriodText period={view.period} /> · em {formatDateTimeBR(view.batch.updatedAt, { withYear: true })}
        </p>
      </ScreenTop>

      <Alert>
        <AlertTitle>
          {plural(created.count, "visita importada", "visitas importadas")} · {formatBRL(created.totalCents)}
        </AlertTitle>
        <AlertDescription>
          {created.unclassifiedCount > 0
            ? `${plural(created.unclassifiedCount, "visita ficou", "visitas ficaram")} a classificar.`
            : "Todas entraram com itens pela regra de valor."}
        </AlertDescription>
      </Alert>

      <Section title="Resumo do arquivo" defaultOpen>
        <RowList>
          <Row title="Linhas no arquivo" value={counts.rowCount} />
          <Row title="Importadas" value={counts.importedCount} />
          <Row title="Já importadas antes" value={counts.duplicateCount} />
          <Row title="Pendentes no App Barber" value={counts.openPastCount} />
          <Row title="Agendadas" value={counts.openFutureCount} />
          <Row title="Canceladas" value={counts.cancelledCount} />
          <Row title="Ficaram para revisão" value={counts.reviewCount} />
          <Row title="A confirmar (barbeiro que não fecha comanda)" value={counts.toConfirmCount} />
          <Row title="Com erro" value={counts.errorCount} />
        </RowList>
      </Section>

      {view.errors.length > 0 && (
        <Section title="Com erro (não entraram)" count={view.errors.length} tone="danger">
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

      <div className="grid gap-2">
        {created.unclassifiedCount > 0 && (
          <Link href="/b/classificar" className={bigActionClass("primaria")}>
            Classificar {created.unclassifiedCount === 1 ? "a visita" : `as ${created.unclassifiedCount} visitas`}
          </Link>
        )}
        <Link href="/b/importar" className={bigActionClass("contorno")}>
          Importar outro arquivo
        </Link>
      </div>
    </div>
  );
}
