import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ManualVisitForm } from "@/components/items/manual-visit-form";
import { formatTimeBR, isValidDayKey, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { listFees } from "@/server/catalog";
import { getEditorCatalog } from "@/server/classify";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { FORM_COLUMN } from "@/components/ui-barber/section-columns";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Lançar visita · BarberBoard" };

export default function NovaVisitaPage({ searchParams }: PageProps<"/b/visitas/nova">) {
  return (
    <Suspense fallback={<p className="text-sm text-tinta-2">Carregando…</p>}>
      <NewVisit searchParams={searchParams} />
    </Suspense>
  );
}

async function NewVisit({ searchParams }: { searchParams: PageProps<"/b/visitas/nova">["searchParams"] }) {
  const { dia, barbeiro } = await searchParams;
  await connection();
  const now = new Date();
  const today = toDayKeyBR(now);
  const date = isValidDayKey(dia) ? dia : today;
  const db = getDb();
  const [catalog, barbers, fees] = await Promise.all([
    getEditorCatalog(db),
    db.barber.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    listFees(db),
  ]);

  return (
    <div className={cn("space-y-4", FORM_COLUMN)}>
      <ScreenTop compact title="Lançar visita" back={{ href: `/b/caixa?dia=${date}`, label: "Fechamento do dia" }}>
        <p className="text-tinta-topo">
          Para atendimento que não passou pelo App Barber. Se a comanda existe lá, prefira importar: assim ela não entra duas vezes.
        </p>
      </ScreenTop>
      {barbers.length === 0 ? (
        <p className="text-sm text-tinta-2">Nenhum barbeiro ativo cadastrado.</p>
      ) : (
        <ManualVisitForm
          visitId={null}
          catalog={catalog}
          barbers={barbers}
          feeBpsByMethod={Object.fromEntries(fees.map((f) => [f.method, f.feeBps])) as Record<(typeof fees)[number]["method"], number>}
          initial={{
            date,
            time: date === today ? formatTimeBR(now) : "12:00",
            barberId: barbers.find((b) => b.id === barbeiro)?.id ?? barbers[0].id,
            paymentMethod: "PIX",
            rows: [],
            notes: "",
          }}
        />
      )}
    </div>
  );
}
