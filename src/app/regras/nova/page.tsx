import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { RuleForm } from "@/components/items/rule-form";
import { getDb } from "@/lib/db";
import { formatCentsForInput } from "@/lib/money";
import { getEditorCatalog } from "@/server/classify";
import { ScreenTop } from "@/components/ui-barber/screen-top";

export const metadata: Metadata = { title: "Nova regra · BarberBoard" };

export default function NovaRegraPage({ searchParams }: PageProps<"/regras/nova">) {
  return (
    <Suspense fallback={<p className="text-sm text-navalha-texto">Carregando…</p>}>
      <NewRule searchParams={searchParams} />
    </Suspense>
  );
}

async function NewRule({ searchParams }: { searchParams: PageProps<"/regras/nova">["searchParams"] }) {
  const { valor } = await searchParams;
  await connection();
  const catalog = await getEditorCatalog(getDb());
  const amount = Number(valor);
  const amountText = Number.isInteger(amount) && amount >= 0 && valor !== undefined ? formatCentsForInput(amount) : "";

  return (
    <div className="space-y-4">
      <ScreenTop compact title="Nova regra" back={{ href: "/regras", label: "Regras de valor" }} />
      <RuleForm ruleId={null} catalog={catalog} initial={{ label: "", amountText, rows: [] }} />
    </div>
  );
}
