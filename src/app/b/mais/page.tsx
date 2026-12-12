import type { Metadata } from "next";
import { FileUp, ListChecks, Scale, SquarePen, Tags, Wallet } from "lucide-react";
import { MenuSection, type MenuEntry } from "@/components/ui-barber/menu-list";
import { ScreenTop } from "@/components/ui-barber/screen-top";

export const metadata: Metadata = { title: "Mais · Barbearia PH" };

const MONEY: MenuEntry[] = [
  { href: "/b/despesas", title: "Despesas", hint: "Aluguel, luz, produtos e o que mais sair", icon: Wallet },
  { href: "/b/catalogo", title: "Catálogo e preços", hint: "Serviços, produtos, custo e margem", icon: Tags },
];

const SHOP: MenuEntry[] = [
  { href: "/b/lancar", title: "Lançar visita", hint: "Comandas a confirmar e cliente sem agendamento", icon: SquarePen },
];

const HISTORY: MenuEntry[] = [
  { href: "/b/importar", title: "Importar histórico", hint: "Histórico de Comandas do App Barber", icon: FileUp },
  { href: "/b/classificar", title: "Classificar visitas", hint: "Visitas importadas sem itens", icon: ListChecks },
  { href: "/b/regras", title: "Regras de valor", hint: "Comanda de R$ X = estes itens", icon: Scale },
];

export default function MaisPage() {
  return (
    <div className="space-y-6">
      <ScreenTop title="Mais" eyebrow="Barbearia PH" stripe />
      <MenuSection title="Dinheiro" entries={MONEY} />
      <MenuSection title="Barbearia" entries={SHOP} />
      <MenuSection title="Histórico do App Barber" entries={HISTORY} />
    </div>
  );
}
