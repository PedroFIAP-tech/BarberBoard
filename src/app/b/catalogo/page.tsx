import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { saveProductAction, saveServiceAction, toggleProductAction, toggleServiceAction } from "@/app/b/catalogo/actions";
import { ComboEditor } from "@/components/catalogo/combo-editor";
import { Field, FlashNotice } from "@/components/mais/form-parts";
import { pillClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { StatusBadge } from "@/components/ui-barber/notice";
import { ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { TabsNav } from "@/components/ui-barber/segmented";
import { SectionColumns } from "@/components/ui-barber/section-columns";
import { formatBps, formatCentsForInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { getDb } from "@/lib/db";
import { requireOwner } from "@/server/auth/session";
import { listCombos, listProducts, listServices, type ComboRow, type ProductRow, type ServiceRow } from "@/server/catalog";

export const metadata: Metadata = { title: "Catálogo e preços · Barbearia PH" };

const TABS = [
  { key: "servicos", label: "Serviços" },
  { key: "produtos", label: "Produtos" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

const GROUP_LABEL = { MAIN: "principal", EXTRA: "extra" } as const;

export default function CatalogoPage({ searchParams }: PageProps<"/b/catalogo">) {
  return (
    <Suspense fallback={<ScreenTop title="Catálogo e preços" back={{ href: "/b/mais", label: "Mais" }} />}>
      <Catalog searchParams={searchParams} />
    </Suspense>
  );
}

async function Catalog({ searchParams }: { searchParams: PageProps<"/b/catalogo">["searchParams"] }) {
  await requireOwner();
  const sp = await searchParams;
  // As taxas saíram do catálogo (endereço antigo ?aba=taxas).
  if (sp.aba === "taxas") redirect("/b/taxas");
  const tab: TabKey = TABS.some((t) => t.key === sp.aba) ? (sp.aba as TabKey) : "servicos";
  await connection();
  const db = getDb();

  return (
    <div className="space-y-5">
      <div>
        <ScreenTop title="Catálogo e preços" back={{ href: "/b/mais", label: "Mais" }}>
          <p className="text-tinta-2">O que aparece pro cliente e na comanda.</p>
        </ScreenTop>
        <TabsNav label="Catálogo" options={TABS.map((t) => ({ href: `/b/catalogo?aba=${t.key}`, label: t.label, active: t.key === tab }))} />
      </div>

      <FlashNotice ok={sp.ok} erro={sp.erro} aviso={sp.aviso} />

      {tab === "servicos" ? <ServicesTab services={await listServices(db)} combos={await listCombos(db)} /> : <ProductsTab products={await listProducts(db)} />}
    </div>
  );
}

/** Linha que abre o editor embaixo (details nativo: funciona sem JavaScript). */
function EditableRow({ summary, children, muted = false }: { summary: ReactNode; children: ReactNode; muted?: boolean }) {
  return (
    <li className="border-b border-linha">
      <details className="group">
        <summary className={cn("flex min-h-12 cursor-pointer list-none items-center gap-2.5 py-1.5 [&::-webkit-details-marker]:hidden", muted && "text-tinta-2")}>
          {summary}
          <span className="inline-flex min-h-11 items-center px-1 text-[0.9375rem] underline-offset-4 group-open:underline">Editar</span>
        </summary>
        <div className="mb-4 space-y-3 rounded-md border border-linha bg-cartao p-4">{children}</div>
      </details>
    </li>
  );
}

function NewItem({ label, tone = "contorno", children }: { label: string; tone?: "primaria" | "contorno"; children: ReactNode }) {
  return (
    <details className="group">
      <summary className={cn(pillClass(tone), "cursor-pointer list-none [&::-webkit-details-marker]:hidden")}>{label}</summary>
      <div className="mt-3 space-y-3 rounded-md border border-linha bg-cartao p-4">{children}</div>
    </details>
  );
}

function ServiceForm({ service }: { service?: ServiceRow }) {
  return (
    <form action={saveServiceAction} className="space-y-3">
      {service && <input type="hidden" name="id" value={service.id} />}
      <Field label="Nome">
        <input name="name" required maxLength={60} defaultValue={service?.name ?? ""} className={fieldClass} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Preço (R$)">
          <input name="price" required inputMode="decimal" defaultValue={service ? formatCentsForInput(service.defaultPriceCents) : ""} className={fieldClass} />
        </Field>
        <Field label="Duração (min)">
          <input name="duration" inputMode="numeric" defaultValue={service?.durationMin ?? ""} className={fieldClass} />
        </Field>
      </div>
      <Field label="Grupo" hint="Principal conta em Serviço; extra conta em Extra nos números.">
        <select name="category" defaultValue={service?.category ?? "MAIN"} className={fieldClass}>
          <option value="MAIN">Principal</option>
          <option value="EXTRA">Extra</option>
        </select>
      </Field>
      <button type="submit" className={pillClass("primaria", "w-full min-h-[52px]")}>
        Salvar
      </button>
    </form>
  );
}

function ToggleForm({ active, action, what }: { active: boolean; action: () => Promise<void>; what: string }) {
  return (
    <form action={action}>
      <button type="submit" className="min-h-11 w-full text-[0.9375rem] text-tinta-2 underline underline-offset-4">
        {active ? `Desativar ${what}` : `Reativar ${what}`}
      </button>
    </form>
  );
}

function ServicesTab({ services, combos }: { services: ServiceRow[]; combos: ComboRow[] }) {
  const comboOptions = services.filter((s) => s.active).map((s) => ({ id: s.id, name: s.name, category: s.category, defaultPriceCents: s.defaultPriceCents }));
  const groups = [
    { title: "Serviço", items: services.filter((s) => s.category === "MAIN") },
    { title: "Extra", items: services.filter((s) => s.category === "EXTRA") },
  ];
  return (
    <SectionColumns max={2}>
      <section aria-labelledby="servicos" className="space-y-2">
        <SectionTitle id="servicos" action={<NewItem label="+ Serviço"><ServiceForm /></NewItem>}>
          Serviços
        </SectionTitle>
        {groups.map((g) => (
          <div key={g.title}>
            <h3 className="pt-2 pb-1 text-sm font-semibold text-tinta-2">{g.title}</h3>
            <ul className="border-t border-linha">
              {g.items.map((s) => (
                <EditableRow
                  key={s.id}
                  muted={!s.active}
                  summary={
                    <>
                      <span className="min-w-0 flex-1 leading-tight">
                        {s.name} <span className="text-[0.8125rem] text-tinta-2">{GROUP_LABEL[s.category]}</span>
                        {s.durationMin && <span className="block text-[0.8125rem] text-tinta-2">{s.durationMin} min</span>}
                        {!s.active && <StatusBadge className="ml-1">desativado</StatusBadge>}
                      </span>
                      <MoneyValue cents={s.defaultPriceCents} className="font-semibold" />
                    </>
                  }
                >
                  <ServiceForm service={s} />
                  <ToggleForm active={s.active} action={toggleServiceAction.bind(null, s.id, !s.active)} what="serviço" />
                  <p className="text-sm text-tinta-2">Mudar o preço não muda comandas antigas.</p>
                </EditableRow>
              ))}
              {g.items.length === 0 && <li className="py-3 text-tinta-2">Nenhum.</li>}
            </ul>
          </div>
        ))}
      </section>

      <section aria-labelledby="combos" className="space-y-2">
        <SectionTitle id="combos" action={<NewItem label="+ Combo"><ComboEditor services={comboOptions} /></NewItem>}>
          Combos
        </SectionTitle>
        <ul className="border-t border-linha">
          {combos.map((c) => (
            <EditableRow
              key={c.id}
              muted={!c.active}
              summary={
                <>
                  <span className="min-w-0 flex-1 leading-tight">
                    {c.name} <span className="text-[0.8125rem] text-tinta-2">combo</span>
                    <span className="block text-[0.8125rem] text-tinta-2">
                      {c.components.map((p) => p.serviceName).join(" + ")}
                      {c.durationMin ? `, ${c.durationMin} min` : ""}
                    </span>
                    {!c.active && <StatusBadge className="ml-1">desativado</StatusBadge>}
                  </span>
                  <span className="flex flex-col items-end gap-0.5">
                    <MoneyValue cents={c.defaultPriceCents} className="font-semibold" />
                    <StatusBadge>a confirmar</StatusBadge>
                  </span>
                </>
              }
            >
              <ComboEditor combo={c} services={comboOptions} />
              <ToggleForm active={c.active} action={toggleServiceAction.bind(null, c.id, !c.active)} what="combo" />
            </EditableRow>
          ))}
          {combos.length === 0 && <li className="py-3 text-tinta-2">Nenhum combo.</li>}
        </ul>
        <p className="pt-1 text-sm text-tinta-2">
          Combo conta como principal + extra nos números: cada parte do combo entra no grupo dela. Preço dos combos a confirmar.
        </p>
      </section>
    </SectionColumns>
  );
}

function ProductForm({ product }: { product?: ProductRow }) {
  return (
    <form action={saveProductAction} className="space-y-3">
      {product && <input type="hidden" name="id" value={product.id} />}
      <Field label="Nome">
        <input name="name" required maxLength={60} defaultValue={product?.name ?? ""} className={fieldClass} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Preço de venda">
          <input name="price" required inputMode="decimal" defaultValue={product ? formatCentsForInput(product.priceCents) : ""} className={fieldClass} />
        </Field>
        <Field label="Preço de custo" optional>
          <input name="cost" inputMode="decimal" defaultValue={product?.costCents != null ? formatCentsForInput(product.costCents) : ""} className={fieldClass} />
        </Field>
      </div>
      {product && (
        <div className="flex items-baseline justify-between gap-2 border-y border-linha py-2.5">
          <span className="text-tinta-2">Você ganha por unidade</span>
          {product.margin ? (
            <span className="font-condensed text-[1.625rem] leading-none font-bold whitespace-nowrap">
              <MoneyValue cents={product.margin.marginCents} condensed className="text-[1.625rem]" />
              {product.margin.marginBps !== null && ` (${formatBps(product.margin.marginBps).replace(",00", "")})`}
            </span>
          ) : (
            <span className="text-tinta-2">sem custo, fica fora do lucro</span>
          )}
        </div>
      )}
      <button type="submit" className={pillClass("primaria", "w-full min-h-[52px]")}>
        Salvar
      </button>
    </form>
  );
}

const productGrid = "grid grid-cols-[minmax(0,1fr)_4rem_4rem_4.75rem] items-center gap-1.5";

function ProductsTab({ products }: { products: ProductRow[] }) {
  return (
    <section aria-labelledby="produtos" className="space-y-2">
      <SectionTitle id="produtos" action={<NewItem label="+ Produto" tone="primaria"><ProductForm /></NewItem>}>
        Produtos
      </SectionTitle>
      <div className={cn(productGrid, "pb-1 text-[0.8125rem] text-tinta-2")}>
        <span />
        <span className="text-right">Venda</span>
        <span className="text-right">Custo</span>
        <span className="text-right">Margem</span>
      </div>
      <ul className="border-t border-linha">
        {products.map((p) => (
          <li key={p.id} className="border-b border-linha">
            <details className="group">
              <summary className={cn(productGrid, "min-h-14 cursor-pointer list-none py-1.5 text-sm [&::-webkit-details-marker]:hidden", !p.active && "text-tinta-2")}>
                <span className="min-w-0 leading-tight">
                  <span className="block text-base font-semibold">{p.name}</span>
                  {!p.margin && <span className="block text-[0.8125rem] text-tinta-2">Sem custo: fica fora do lucro</span>}
                  {!p.active && <StatusBadge>desativado</StatusBadge>}
                </span>
                <MoneyValue cents={p.priceCents} className="text-right" />
                {p.costCents !== null ? <MoneyValue cents={p.costCents} className="text-right text-tinta-2" /> : <span className="text-right text-tinta-2">—</span>}
                {p.margin ? (
                  <span className="text-right leading-tight">
                    <MoneyValue cents={p.margin.marginCents} className="block font-semibold" />
                    {p.margin.marginBps !== null && <span className="block text-[0.8125rem] text-tinta-2">{formatBps(p.margin.marginBps).replace(",00", "")}</span>}
                  </span>
                ) : (
                  <span className="text-right text-tinta-2">—</span>
                )}
              </summary>
              <div className="mb-4 space-y-3 rounded-md border border-linha bg-cartao p-4">
                <h2 className="text-[1.375rem] leading-7 font-bold">Editar produto</h2>
                <ProductForm product={p} />
                <ToggleForm active={p.active} action={toggleProductAction.bind(null, p.id, !p.active)} what="produto" />
                <p className="text-sm text-tinta-2">Mudar o preço não muda comandas antigas.</p>
              </div>
            </details>
          </li>
        ))}
        {products.length === 0 && <li className="py-3 text-tinta-2">Nenhum produto cadastrado.</li>}
      </ul>
    </section>
  );
}
