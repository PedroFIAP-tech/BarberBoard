import type { Metadata } from "next";
import { CalendarDays, Crown, Scissors } from "lucide-react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { AccountForm } from "@/components/client/account-form";
import { PushToggle } from "@/components/push/push-toggle";
import { ClientTop } from "@/components/client/parts";
import { BigActionLink, bigActionClass } from "@/components/ui-barber/buttons";
import { MenuSection } from "@/components/ui-barber/menu-list";
import { SectionTitle } from "@/components/ui-barber/screen-top";
import { getDb } from "@/lib/db";
import { roleLabel } from "@/domain/roles";
import { getSession, isStaff } from "@/server/auth/session";
import { getOwnCustomer } from "@/server/customers-public";

export const metadata: Metadata = { title: "Conta · Barbearia PH" };

export default function ContaPage() {
  return (
    <div className="space-y-6">
      <ClientTop title="Conta" />
      <Suspense fallback={<p className="text-tinta-2">Carregando…</p>}>
        <Conta />
      </Suspense>
    </div>
  );
}

async function Conta() {
  await connection();
  const session = await getSession();
  if (!session) redirect("/entrar?volta=/conta");
  const customer = session.role === "CLIENT" ? await getOwnCustomer(getDb(), session.customerId) : null;

  return (
    <>
      {isStaff(session) && (
        <section aria-labelledby="barbearia" className="space-y-3">
          <SectionTitle id="barbearia">{session.name ?? "Barbearia"}</SectionTitle>
          <p className="text-tinta-2">Você entrou com a conta da barbearia ({roleLabel(session.role)}).</p>
          <BigActionLink href="/b/agenda">Ir para a área do barbeiro</BigActionLink>
        </section>
      )}

      {session.role === "CLIENT" && (
        <section aria-labelledby="dados" className="space-y-3">
          <SectionTitle id="dados">Seus dados</SectionTitle>
          {!customer?.whatsapp && <p className="text-tinta-2">Falta o seu WhatsApp: com ele a barbearia acha os seus horários e o clube.</p>}
          <AccountForm name={customer?.name ?? session.name ?? ""} whatsapp={customer?.whatsappDisplay ?? ""} />
        </section>
      )}

      {session.role === "CLIENT" && (
        <section aria-labelledby="avisos" className="space-y-3">
          <SectionTitle id="avisos">Avisos no celular</SectionTitle>
          <PushToggle audience="cliente" title="Receber avisos no celular" />
        </section>
      )}

      <MenuSection
        title="Atalhos"
        entries={[
          { href: "/meus-horarios", title: "Meus horários", hint: "Próximos e anteriores", icon: CalendarDays },
          { href: "/clube", title: "Clube PH", hint: "Plano, cortes do mês e vencimento", icon: Crown },
          { href: "/agendar", title: "Agendar", hint: "Escolha serviço, barbeiro e horário", icon: Scissors },
        ]}
      />

      <form action="/sair" method="post">
        <button type="submit" className={bigActionClass("contorno")}>
          Sair
        </button>
      </form>
    </>
  );
}
