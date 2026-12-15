import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { LegalLinks } from "@/components/client/legal";
import { BarberAvatar, ServiceRow } from "@/components/client/parts";
import { BrandMark } from "@/components/ui-barber/brand";
import { PillLink, pillClass } from "@/components/ui-barber/buttons";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { PoleStripe, SectionTitle } from "@/components/ui-barber/screen-top";
import { TabsNav } from "@/components/ui-barber/segmented";
import { getDb } from "@/lib/db";
import { cn } from "@/lib/utils";
import { formatWhatsAppBR, waMeLink } from "@/domain/phone";
import { MessageCircle } from "lucide-react";
import { getShopHome, type ShopHome } from "@/server/shop";

export const metadata: Metadata = { title: "Barbearia PH" };

const TABS = [
  { key: "servicos", label: "Serviços" },
  { key: "detalhes", label: "Detalhes" },
  { key: "barbeiros", label: "Barbeiros" },
  { key: "clube", label: "Clube" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export default function BarbeariaPage({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<p className="pt-10 text-tinta-2">Carregando…</p>}>
      <Barbearia searchParams={searchParams} />
    </Suspense>
  );
}

const mapsLink = (address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

async function Barbearia({ searchParams }: { searchParams: PageProps<"/">["searchParams"] }) {
  const { aba } = await searchParams;
  await connection(); // "aberto agora" depende do relógio
  const shop = await getShopHome(getDb(), new Date());
  const tab: TabKey = TABS.some((t) => t.key === aba) ? (aba as TabKey) : "servicos";

  return (
    <div className="space-y-6">
      <div>
        <header data-surface="topo" className="-mx-4 flex flex-col gap-4 bg-topo px-4 pt-6 pb-5 sm:-mx-6 sm:px-6">
          <div className="flex items-center gap-4">
            <BrandMark />
            <div className="min-w-0">
              <h1 className="text-[2.5rem] leading-none font-bold">{shop.name}</h1>
              {shop.address && <p className="mt-1.5 text-[0.9375rem] text-tinta-2">{shop.address}</p>}
            </div>
          </div>
          <p className="flex items-center gap-2.5">
            <span aria-hidden className={cn("size-2.5 rounded-full", shop.status.open ? "bg-ok" : "bg-alerta")} />
            <span className="font-semibold">{shop.status.title}</span>
            {shop.status.detail && <span className="text-tinta-2">{shop.status.detail}</span>}
          </p>
          {shop.whatsapp && <WhatsAppButton whatsapp={shop.whatsapp} />}
          <PoleStripe />
        </header>
        <TabsNav
          label="Seções"
          options={TABS.map((t) => ({ href: t.key === "servicos" ? "/" : `/?aba=${t.key}`, label: t.label, active: t.key === tab }))}
        />
      </div>

      {tab === "servicos" && <Services shop={shop} />}
      {tab === "detalhes" && <Details shop={shop} />}
      {tab === "barbeiros" && <Barbers shop={shop} />}
      {tab === "clube" && <ClubSummary shop={shop} />}

      {tab === "servicos" && shop.plan && <ClubBanner plan={shop.plan} />}
    </div>
  );
}

function Services({ shop }: { shop: ShopHome }) {
  return (
    <section aria-labelledby="servicos" className="space-y-3">
      <SectionTitle id="servicos">O que vai ser hoje?</SectionTitle>
      {shop.services.length === 0 ? (
        <p className="text-tinta-2">Nenhum serviço disponível para agendar agora.</p>
      ) : (
        <ul className="border-t border-linha">
          {shop.services.map((s) => (
            <ServiceRow key={s.id} name={s.name} durationMin={s.durationMin} priceCents={s.priceCents} href={`/agendar?servico=${s.id}`} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ClubBanner({ plan }: { plan: NonNullable<ShopHome["plan"]> }) {
  return (
    <Link href="/clube" data-surface="topo" className="flex items-center justify-between gap-3 rounded-md bg-topo p-4 hover:bg-cartao">
      <span>
        <span className="block font-condensed text-2xl font-bold">Clube PH</span>
        <span className="text-tinta-2">
          {plan.cutsPerCycle} cortes por <MoneyValue cents={plan.priceCents} /> por mês
        </span>
      </span>
      <span className="font-semibold underline">Conhecer</span>
    </Link>
  );
}

function WhatsAppButton({ whatsapp }: { whatsapp: string }) {
  return (
    <a
      href={waMeLink(whatsapp, "Olá! Vim pelo app da Barbearia PH.")}
      target="_blank"
      rel="noreferrer"
      className={cn(pillClass("primaria"), "min-h-12 w-full sm:w-auto sm:self-start")}
    >
      <MessageCircle aria-hidden className="size-5" strokeWidth={2.2} />
      Chamar no WhatsApp
    </a>
  );
}

function Details({ shop }: { shop: ShopHome }) {
  return (
    <>
      {(shop.whatsapp || shop.instagram) && (
        <section aria-labelledby="contato" className="space-y-2">
          <SectionTitle id="contato">Contato</SectionTitle>
          <ul className="border-t border-linha">
            {shop.whatsapp && (
              <li className="flex items-center justify-between gap-3 border-b border-linha py-3">
                <span className="text-tinta-2">WhatsApp</span>
                <a href={waMeLink(shop.whatsapp)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold underline">
                  {formatWhatsAppBR(shop.whatsapp)}
                </a>
              </li>
            )}
            {shop.instagram && (
              <li className="flex items-center justify-between gap-3 border-b border-linha py-3">
                <span className="text-tinta-2">Instagram</span>
                <a
                  href={`https://instagram.com/${shop.instagram}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-11 items-center font-semibold underline"
                >
                  @{shop.instagram}
                </a>
              </li>
            )}
          </ul>
        </section>
      )}
      <section aria-labelledby="endereco" className="space-y-2">
        <SectionTitle id="endereco">Endereço</SectionTitle>
        {shop.address ? (
          <>
            <p>{shop.address}</p>
            <a href={mapsLink(shop.address)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold underline">
              Como chegar
            </a>
          </>
        ) : (
          <p className="text-tinta-2">Endereço ainda não cadastrado.</p>
        )}
      </section>
      <section aria-labelledby="horarios" className="space-y-2">
        <SectionTitle id="horarios">Horários</SectionTitle>
        <ul className="border-t border-linha">
          {shop.week.map((d) => (
            <li key={d.weekday} className={cn("flex items-center justify-between gap-3 border-b border-linha py-3", d.isToday && "font-semibold")}>
              <span>
                {d.label}
                {d.isToday && <span className="text-tinta-2"> (hoje)</span>}
              </span>
              <span className={cn("text-right", d.hours === "Fechado" && "text-tinta-2")}>{d.hours}</span>
            </li>
          ))}
        </ul>
      </section>
      <LegalLinks />
    </>
  );
}

function Barbers({ shop }: { shop: ShopHome }) {
  return (
    <section aria-labelledby="barbeiros" className="space-y-3">
      <SectionTitle id="barbeiros">Barbeiros</SectionTitle>
      <ul className="border-t border-linha">
        {shop.barbers.map((b) => (
          <li key={b.id} className="flex items-center gap-3 border-b border-linha py-3">
            <BarberAvatar initial={b.initial} />
            <div className="min-w-0 flex-1">
              <div className="text-[1.0625rem] font-semibold">{b.name}</div>
              <div className="text-sm text-tinta-2">Atende {b.works}</div>
            </div>
            <PillLink href={`/agendar?barbeiro=${b.id}`} aria-label={`Agendar com ${b.name}`}>
              Agendar
            </PillLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

function ClubSummary({ shop }: { shop: ShopHome }) {
  return (
    <section aria-labelledby="clube" className="space-y-3">
      <SectionTitle id="clube">Clube PH</SectionTitle>
      {shop.plan ? (
        <div className="space-y-3 rounded-md border border-linha bg-cartao p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-condensed text-2xl font-bold">{shop.plan.name}</h3>
            <span>
              <MoneyValue cents={shop.plan.priceCents} size="lg" className="font-bold" />
              <span className="text-tinta-2">/mês</span>
            </span>
          </div>
          <p className="text-tinta-2">Paga uma vez por mês e vem cortar sem passar no caixa.</p>
          <PillLink href="/clube">Ver o clube</PillLink>
        </div>
      ) : (
        <p className="text-tinta-2">O clube ainda não está aberto.</p>
      )}
    </section>
  );
}
