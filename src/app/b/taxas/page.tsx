import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { saveFeesAction } from "@/app/b/taxas/actions";
import { FlashNotice, SwitchRow } from "@/components/mais/form-parts";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PaymentBadge } from "@/components/ui-barber/payment";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { calcFee } from "@/domain/pricing";
import { getDb } from "@/lib/db";
import { formatBps, formatBpsForInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { requireOwner } from "@/server/auth/session";
import { getFeeTable } from "@/server/fees";
import { FORM_COLUMN } from "@/components/ui-barber/section-columns";

export const metadata: Metadata = { title: "Taxas da maquininha · Barbearia PH" };

const percentBox = "flex h-12 w-28 shrink-0 items-center gap-1 rounded-md border border-campo bg-cartao px-3 has-[:focus-visible]:outline-3 has-[:focus-visible]:outline-tinta";
const percentInput = "h-full w-full min-w-0 bg-transparent text-right text-lg text-tinta tabular-nums outline-none";
const row = "flex min-h-[68px] items-center gap-3 border-b border-linha py-2.5";

export default function TaxasPage({ searchParams }: PageProps<"/b/taxas">) {
  return (
    <div className={cn("space-y-5", FORM_COLUMN)}>
      <ScreenTop title="Taxas da maquininha" back={{ href: "/b/mais", label: "Mais" }}>
        <p className="text-tinta-2">Quanto a maquininha fica de cada pagamento.</p>
      </ScreenTop>
      <Suspense fallback={<p className="text-tinta-2">Carregando as taxas…</p>}>
        <Fees searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function PercentField({ id, name, label, bps }: { id: string; name: string; label: string; bps: number | null }) {
  return (
    <span className={percentBox}>
      <input id={id} name={name} aria-label={label} inputMode="decimal" autoComplete="off" defaultValue={bps === null ? "" : formatBpsForInput(bps)} className={percentInput} />
      <span aria-hidden className="text-tinta-2">
        %
      </span>
    </span>
  );
}

async function Fees({ searchParams }: { searchParams: PageProps<"/b/taxas">["searchParams"] }) {
  await requireOwner();
  const sp = await searchParams;
  await connection();
  const db = getDb();
  const [table, corte] = await Promise.all([
    getFeeTable(db),
    db.service.findFirst({ where: { active: true, category: "MAIN" }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { name: true, defaultPriceCents: true } }),
  ]);
  const fee = (m: "PIX" | "CASH" | "DEBIT" | "CREDIT") => table.base.find((f) => f.method === m)?.feeBps ?? 0;
  const example = corte ? calcFee(corte.defaultPriceCents, fee("CREDIT")) : null;

  return (
    <form action={saveFeesAction} className="group/taxas space-y-5">
      <FlashNotice ok={sp.ok} erro={sp.erro} />

      <ul className="border-t border-linha">
        <li className={row}>
          <PaymentBadge method="PIX" />
          <label htmlFor="tx-pix" className="flex-1">
            Pix
          </label>
          <PercentField id="tx-pix" name="pix" label="Taxa do Pix" bps={fee("PIX")} />
        </li>
        <li className={row}>
          <PaymentBadge method="CASH" />
          <span className="flex-1 text-tinta-2">Sem taxa</span>
          <span className="w-28 text-right text-tinta-2">{formatBps(fee("CASH"))}</span>
        </li>
        <li className={row}>
          <PaymentBadge method="DEBIT" />
          <label htmlFor="tx-deb" className="flex-1">
            Débito
          </label>
          <PercentField id="tx-deb" name="debit" label="Taxa do débito" bps={fee("DEBIT")} />
        </li>
        <li className={row}>
          <PaymentBadge method="CREDIT" />
          <label htmlFor="tx-cred" className="flex-1">
            À vista
          </label>
          <PercentField id="tx-cred" name="credit" label="Taxa do crédito à vista" bps={fee("CREDIT")} />
        </li>
      </ul>

      <SwitchRow
        id="parcelado"
        name="acceptsInstallments"
        defaultChecked={table.acceptsInstallments}
        title="Aceita crédito parcelado"
        hint="De 2x a 12x, cada um com a sua taxa"
      />

      {/* Aparece só com a chave ligada (CSS, sem JavaScript). Parcela vazia = não oferecida na comanda. */}
      <section aria-label="Taxa de cada parcela" className="hidden space-y-2 group-has-[#parcelado:checked]/taxas:block">
        <p className="text-sm text-tinta-2">Deixe vazio a parcela que você não aceita.</p>
        <ul className="grid grid-cols-1 gap-x-4 border-t border-linha min-[400px]:grid-cols-2">
          {table.installments.map((i) => (
            <li key={i.installments} className={cn(row, "min-h-16")}>
              <PaymentBadge method="CREDIT" />
              <label htmlFor={`tx-${i.installments}x`} className="flex-1 font-semibold">
                {i.installments}x
              </label>
              <PercentField id={`tx-${i.installments}x`} name={`x${i.installments}`} label={`Taxa do crédito em ${i.installments}x`} bps={i.feeBps} />
            </li>
          ))}
        </ul>
      </section>

      {example && corte && (
        <section className="space-y-1 rounded-md border border-tinta p-4">
          <span className="text-tinta-2">Exemplo</span>
          <p>
            Num {corte.name.toLowerCase()} de <MoneyValue cents={corte.defaultPriceCents} className="font-semibold" /> no crédito, a maquininha fica
            com <MoneyValue cents={example.feeCents} className="font-semibold" /> e entram <MoneyValue cents={example.netCents} className="font-semibold" />.
          </p>
        </section>
      )}
      <p className="text-sm text-tinta-2">Mudar a taxa vale só para comandas novas. As antigas continuam com a taxa do dia em que foram pagas.</p>

      <button type="submit" className={bigActionClass("primaria")}>
        Salvar taxas
      </button>
    </form>
  );
}
