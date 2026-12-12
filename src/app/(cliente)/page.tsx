import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { BrandMark } from "@/components/ui-barber/brand";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PoleStripe, SectionTitle } from "@/components/ui-barber/screen-top";
import { getDb } from "@/lib/db";
import { getShopView } from "@/server/shop";

export const metadata: Metadata = { title: "Barbearia PH" };

export default function BarbeariaPage() {
  return (
    <Suspense fallback={<p className="pt-10 text-tinta-2">Carregando…</p>}>
      <Barbearia />
    </Suspense>
  );
}

async function Barbearia() {
  await connection();
  const shop = await getShopView(getDb());
  return (
    <div className="space-y-6">
      <header data-surface="topo" className="-mx-4 flex flex-col gap-4 bg-topo px-4 pt-6 pb-5 sm:-mx-6 sm:px-6">
        <div className="flex items-center gap-4">
          <BrandMark />
          <div>
            <h1 className="text-[40px] leading-none font-bold">{shop.name}</h1>
            {shop.address && <p className="mt-1.5 text-[15px] text-tinta-2">{shop.address}</p>}
          </div>
        </div>
        <PoleStripe />
      </header>
      <section className="space-y-3">
        <SectionTitle>O que vai ser hoje?</SectionTitle>
        <ul className="border-t border-linha">
          {shop.services.map((s) => (
            <li key={s.id} className="flex items-start gap-3 border-b border-linha py-3.5">
              <div className="min-w-0 flex-1">
                <div className="text-[17px] font-semibold">{s.name}</div>
                <div className="text-sm text-tinta-2">{s.durationMin} min</div>
              </div>
              <MoneyValue cents={s.priceCents} size="md" className="font-bold" />
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
