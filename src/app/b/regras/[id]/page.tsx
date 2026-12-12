import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { rowsFromItems } from "@/components/items/editor-rows";
import { RuleForm } from "@/components/items/rule-form";
import { getDb } from "@/lib/db";
import { formatCentsForInput } from "@/lib/money";
import { getEditorCatalog } from "@/server/classify";
import { getRule } from "@/server/rules";
import { ScreenTop } from "@/components/ui-barber/screen-top";

export const metadata: Metadata = { title: "Editar regra · BarberBoard" };

export default function EditarRegraPage({ params }: PageProps<"/b/regras/[id]">) {
  return (
    <Suspense fallback={<p className="text-sm text-tinta-2">Carregando…</p>}>
      <EditRule params={params} />
    </Suspense>
  );
}

async function EditRule({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await connection();
  const db = getDb();
  const rule = await getRule(db, id);
  if (!rule) notFound();
  const catalog = await getEditorCatalog(db, {
    serviceIds: rule.items.flatMap((i) => (i.serviceId ? [i.serviceId] : [])),
    productIds: rule.items.flatMap((i) => (i.productId ? [i.productId] : [])),
  });

  return (
    <div className="space-y-4">
      <ScreenTop compact title="Editar regra" back={{ href: "/b/regras", label: "Regras de valor" }}>
        <p className="text-tinta-topo">Mudar a regra não altera as visitas já classificadas por ela.</p>
      </ScreenTop>
      <RuleForm
        ruleId={rule.id}
        catalog={catalog}
        initial={{ label: rule.label, amountText: formatCentsForInput(rule.amountCents), rows: rowsFromItems(rule.items) }}
      />
    </div>
  );
}
