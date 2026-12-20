import type { Metadata } from "next";
import { Clock, CreditCard, Crown, FileUp, HandCoins, ListChecks, LogOut, Scale, Tags, Target, Wallet } from "lucide-react";
import { connection } from "next/server";
import { Suspense } from "react";
import { PushToggle } from "@/components/push/push-toggle";
import { MenuSection, type MenuEntry } from "@/components/ui-barber/menu-list";
import { Notice, StatusBadge } from "@/components/ui-barber/notice";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { SectionColumns } from "@/components/ui-barber/section-columns";
import { getDb } from "@/lib/db";
import { hasOwnerAccess } from "@/domain/roles";
import { requireStaff } from "@/server/auth/session";
import { pendingBadgeCount } from "@/server/classify";
import { hasCommission } from "@/server/commissions";

export const metadata: Metadata = { title: "Mais · Barbearia PH" };

type Entry = MenuEntry & { ownerOnly?: boolean };

const MONEY: Entry[] = [
  { href: "/b/despesas", title: "Despesas", hint: "Aluguel, luz, produtos e o que mais sair", icon: Wallet, ownerOnly: true },
  { href: "/b/comissoes", title: "Comissões", hint: "Por barbeiro e mês, % e pagamento", icon: HandCoins, ownerOnly: true },
  { href: "/b/catalogo", title: "Catálogo e preços", hint: "Serviços, produtos, custo e margem", icon: Tags, ownerOnly: true },
  { href: "/b/metas/editar", title: "Metas", hint: "Meta do mês e dias de trabalho", icon: Target, ownerOnly: true },
  { href: "/b/taxas", title: "Taxas da maquininha", hint: "Débito, crédito e Pix", icon: CreditCard, ownerOnly: true },
];

const SHOP: Entry[] = [
  { href: "/b/clube", title: "Clube e assinantes", hint: "Planos, quem assina e mensalidades", icon: Crown, ownerOnly: true },
  { href: "/b/horarios", title: "Horários de atendimento", hint: "Dias e horas que a agenda abre", icon: Clock, ownerOnly: true },
  { href: "/b/importar", title: "Importar histórico do App Barber", hint: "Só pra trazer o histórico antigo", icon: FileUp },
];

const HISTORY: Entry[] = [
  { href: "/b/classificar", title: "Classificar visitas", hint: "Visitas importadas sem itens", icon: ListChecks },
  { href: "/b/regras", title: "Regras de valor", hint: "Comanda de R$ X = estes itens (só na importação)", icon: Scale, ownerOnly: true },
];

export default function MaisPage({ searchParams }: PageProps<"/b/mais">) {
  return (
    <Suspense fallback={<ScreenTop title="Mais" eyebrow="Barbearia PH" stripe />}>
      <Menu searchParams={searchParams} />
    </Suspense>
  );
}

async function Menu({ searchParams }: { searchParams: PageProps<"/b/mais">["searchParams"] }) {
  const session = await requireStaff();
  const sp = await searchParams;
  await connection();
  const owner = hasOwnerAccess(session.role);
  const visible = (entries: Entry[]): MenuEntry[] => entries.filter((e) => owner || !e.ownerOnly);
  const [pending, earns] = await Promise.all([pendingBadgeCount(getDb()), owner ? false : hasCommission(getDb(), session.barberId, session.role)]);
  // "Minha comissão" só para barbeiro com regra (o dono nunca tem comissão).
  const money: MenuEntry[] = [
    ...(earns ? [{ href: "/b/comissoes", title: "Minha comissão", hint: "Do mês: serviços, produtos e clube", icon: HandCoins }] : []),
    ...visible(MONEY),
  ];
  const history = visible(HISTORY).map((e) =>
    e.href === "/b/classificar" && pending ? { ...e, badge: <StatusBadge tone="alerta">{pending}</StatusBadge> } : e,
  );

  return (
    <div className="space-y-6">
      <ScreenTop title="Mais" stripe>
        <p className="text-tinta-topo">Barbearia PH, {session.name ? `logado como ${session.name}` : "equipe"}</p>
      </ScreenTop>
      {sp["sem-permissao"] !== undefined && <Notice tone="aviso">Essa tela é só do dono da barbearia.</Notice>}
      <SectionColumns className="space-y-6">
        {money.length > 0 && <MenuSection title="Dinheiro" entries={money} />}
        <MenuSection title="Barbearia" entries={visible(SHOP)} />
        <MenuSection title="Histórico do App Barber" entries={history} />
        <section aria-labelledby="menu-avisos" className="space-y-2">
          <h2 id="menu-avisos" className="text-[1.375rem] leading-7 font-bold text-tinta-2">
            Avisos no celular
          </h2>
          <PushToggle audience="equipe" title="Receber avisos no celular" className="border-t border-linha pt-3" />
        </section>
        <section aria-labelledby="menu-conta" className="space-y-1.5">
          <h2 id="menu-conta" className="text-[1.375rem] leading-7 font-bold text-tinta-2">
            Conta
          </h2>
          <form action="/sair" method="post" className="border-t border-linha">
            <button type="submit" className="flex min-h-14 w-full items-center gap-3.5 border-b border-linha py-2 text-left font-semibold hover:bg-cartao">
              <LogOut aria-hidden strokeWidth={2} className="size-[22px] shrink-0 text-tinta-2" />
              Sair
            </button>
          </form>
        </section>
      </SectionColumns>
    </div>
  );
}
