import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { chipClass } from "@/components/mais/form-parts";
import { bigActionClass, pillClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { StatusBadge } from "@/components/ui-barber/notice";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { lastVisitLabel, MISSING_DAYS, visitsLabel } from "@/domain/customers";
import { toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { plural } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { requireStaff } from "@/server/auth/session";
import { listCustomers, type CustomerFilter } from "@/server/customers";

export const metadata: Metadata = { title: "Clientes · Barbearia PH" };

const PAGE = 50;
const FILTERS: { key: CustomerFilter; label: string }[] = [
  { key: "todos", label: "Todos" },
  { key: "assinantes", label: "Assinantes" },
  { key: "sumidos", label: `Sumidos há ${MISSING_DAYS}+ dias` },
  { key: "novos", label: "Novos no mês" },
];

export default function ClientesPage({ searchParams }: PageProps<"/b/clientes">) {
  return (
    <Suspense fallback={<ScreenTop title="Clientes" stripe />}>
      <Customers searchParams={searchParams} />
    </Suspense>
  );
}

function href(params: { q?: string; filtro?: string; mais?: number }) {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.filtro && params.filtro !== "todos") sp.set("filtro", params.filtro);
  if (params.mais && params.mais > 1) sp.set("mais", String(params.mais));
  const s = sp.toString();
  return s ? `/b/clientes?${s}` : "/b/clientes";
}

async function Customers({ searchParams }: { searchParams: PageProps<"/b/clientes">["searchParams"] }) {
  await requireStaff();
  const sp = await searchParams;
  await connection();
  const q = typeof sp.q === "string" ? sp.q.slice(0, 60) : "";
  const filter = FILTERS.find((f) => f.key === sp.filtro)?.key ?? "todos";
  const pages = Math.min(Math.max(Number(sp.mais) || 1, 1), 20);
  const today = toDayKeyBR(new Date());
  const list = await listCustomers(getDb(), { query: q, filter, todayKey: today, limit: PAGE * pages });

  return (
    <div className="space-y-5">
      <ScreenTop title="Clientes" stripe>
        <p className="text-tinta-topo">{plural(list.total, "cliente")} no total</p>
        <form role="search" action="/b/clientes" className="flex gap-2">
          {filter !== "todos" && <input type="hidden" name="filtro" value={filter} />}
          <label htmlFor="busca" className="sr-only">
            Buscar cliente
          </label>
          <input id="busca" name="q" type="search" defaultValue={q} placeholder="Buscar por nome ou WhatsApp" className={cn(fieldClass, "flex-1")} />
          <button type="submit" className={pillClass("primaria")}>
            Buscar
          </button>
        </form>
      </ScreenTop>

      <nav aria-label="Filtrar clientes" className="flex flex-wrap gap-1.5">
        {FILTERS.map((f) => (
          <Link key={f.key} href={href({ q, filtro: f.key })} aria-current={f.key === filter ? "page" : undefined} className={chipClass(f.key === filter, "shrink-0 text-sm")}>
            {f.label}
          </Link>
        ))}
      </nav>

      {filter === "todos" && !q && list.missingCount > 0 && (
        <div className="space-y-2 rounded-md border border-linha bg-cartao p-4">
          <p className="font-semibold">
            {list.missingCount === 1 ? "1 cliente sumido" : `${list.missingCount} clientes sumidos`} há mais de {MISSING_DAYS} dias
          </p>
          <p className="text-sm text-tinta-2">Uma mensagem chamando de volta costuma trazer parte deles.</p>
          <Link href={href({ filtro: "sumidos" })} className={bigActionClass("contorno", "min-h-12 text-base")}>
            Ver quem sumiu
          </Link>
        </div>
      )}

      {(q || filter !== "todos") && (
        <p className="text-sm text-tinta-2">
          {list.count === 0 ? "Ninguém encontrado." : plural(list.count, "cliente encontrado", "clientes encontrados")}
        </p>
      )}

      <ul className="border-t border-linha lg:grid lg:grid-cols-2 lg:gap-x-8">
        {list.rows.map((c) => (
          <li key={c.id}>
            <Link href={`/b/clientes/${c.id}`} className="flex min-h-16 items-center gap-3 border-b border-linha py-2.5 hover:bg-cartao">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2 font-semibold">
                  {c.name}
                  {c.subscriber && <StatusBadge>Clube</StatusBadge>}
                  {c.missing && <StatusBadge tone="alerta">Sumido</StatusBadge>}
                </span>
                <span className="block text-sm text-tinta-2">
                  {lastVisitLabel(c.lastVisitKey, today)}
                  {c.visitCount > 0 && `, ${visitsLabel(c.visitCount)}`}
                </span>
              </span>
              {c.visitCount > 0 && <MoneyValue cents={c.totalCents} className="font-semibold" />}
              <ChevronRight aria-hidden className="size-5 shrink-0 text-tinta-2" />
            </Link>
          </li>
        ))}
      </ul>

      {list.hasMore && (
        <Link href={href({ q, filtro: filter, mais: pages + 1 })} scroll={false} className={bigActionClass("contorno", "min-h-12 text-base")}>
          Carregar mais
        </Link>
      )}
    </div>
  );
}
