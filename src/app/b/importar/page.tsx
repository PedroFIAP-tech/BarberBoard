import type { Metadata } from "next";
import { Suspense } from "react";
import { ImportHistory } from "@/components/import/import-history";
import { UploadForm } from "@/components/import/upload-form";
import { PillLink } from "@/components/ui-barber/buttons";
import { ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { SectionColumns } from "@/components/ui-barber/section-columns";

export const metadata: Metadata = { title: "Importar · BarberBoard" };

export default function ImportarPage() {
  return (
    <div className="space-y-6">
      <ScreenTop compact title="Importar do App Barber" back={{ href: "/b/mais", label: "Mais" }} />
      <SectionColumns>
        <section aria-labelledby="como" className="space-y-4">
          <SectionTitle id="como">Como exportar</SectionTitle>
          <ol className="list-decimal space-y-1 pl-5 text-tinta-2">
            <li>No App Barber, abra Comandas e depois Histórico de Comandas.</li>
            <li>Use o filtro &quot;Clientes&quot;, escolha o período e toque em Excel.</li>
            <li>Envie o arquivo aqui. Nada é gravado antes de você confirmar a prévia.</li>
          </ol>
          <UploadForm />
        </section>

        <section aria-labelledby="confirmar" className="space-y-2">
          <SectionTitle id="confirmar">Comandas a confirmar do histórico</SectionTitle>
          <p className="text-tinta-2">As comandas do Paulo que vieram do App Barber esperam a forma de pagamento, Clube ou &quot;não veio&quot;.</p>
          <PillLink href="/b/lancar" tone="contorno">
            Comandas a confirmar do histórico
          </PillLink>
        </section>

        <section aria-labelledby="recentes" className="space-y-1">
          <SectionTitle id="recentes">Importações recentes</SectionTitle>
          <Suspense fallback={<p className="text-tinta-2">Carregando…</p>}>
            <ImportHistory />
          </Suspense>
        </section>
      </SectionColumns>
    </div>
  );
}
