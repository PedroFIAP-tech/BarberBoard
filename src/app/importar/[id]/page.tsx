import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ImportResult } from "@/components/import/import-result";
import { PendingPreview } from "@/components/import/pending-preview";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { getDb } from "@/lib/db";
import { getImportView } from "@/server/import/queries";

export const metadata: Metadata = { title: "Prévia da importação · BarberBoard" };

export default function ImportDetailPage({ params }: PageProps<"/importar/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop compact title="Prévia da importação" back={{ href: "/importar", label: "Importações" }} />
          <p className="mt-6 text-navalha-texto">Montando a prévia…</p>
        </>
      }
    >
      <ImportDetail params={params} />
    </Suspense>
  );
}

async function ImportDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await connection(); // a prévia depende de "agora" (aberta passada x futura) e do banco atual
  const view = await getImportView(getDb(), { batchId: id, now: new Date() });
  if (!view) notFound();
  return view.kind === "PENDING" ? <PendingPreview view={view} /> : <ImportResult view={view} />;
}
