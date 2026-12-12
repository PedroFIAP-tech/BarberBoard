import type { Metadata } from "next";
import { Suspense } from "react";
import { ImportHistory } from "@/components/import/import-history";
import { UploadForm } from "@/components/import/upload-form";
import { ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";

export const metadata: Metadata = { title: "Importar · BarberBoard" };

export default function ImportarPage() {
  return (
    <div className="space-y-6">
      <ScreenTop compact title="Importar do App Barber" />
      <section aria-labelledby="como" className="space-y-4">
        <SectionTitle id="como">Como exportar</SectionTitle>
        <ol className="list-decimal space-y-1 pl-5 text-navalha-texto">
          <li>No App Barber, abra Comandas e depois Histórico de Comandas.</li>
          <li>Use o filtro &quot;Clientes&quot;, escolha o período e toque em Excel.</li>
          <li>Envie o arquivo aqui. Nada é gravado antes de você confirmar a prévia.</li>
        </ol>
        <UploadForm />
      </section>

      <section aria-labelledby="recentes" className="space-y-1">
        <SectionTitle id="recentes">Importações recentes</SectionTitle>
        <Suspense fallback={<p className="text-navalha-texto">Carregando…</p>}>
          <ImportHistory />
        </Suspense>
      </section>
    </div>
  );
}
