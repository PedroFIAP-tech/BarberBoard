import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Bullets, LEGAL_UPDATED_AT, LegalContactList, LegalLinks, LegalSection } from "@/components/client/legal";
import { ClientTop } from "@/components/client/parts";
import { getDb } from "@/lib/db";
import { getShopView } from "@/server/shop";

// Termos de uso do app (agendamento, conta, clube). Pública: o Google pede o link para publicar o login.
export const metadata: Metadata = { title: "Termos de uso · Barbearia PH" };

export default function TermosPage() {
  return (
    <div className="space-y-6">
      <ClientTop back="/" title="Termos de uso" stripe>
        <p className="text-tinta-2">As regras do app de agendamento da barbearia.</p>
      </ClientTop>
      <Suspense fallback={<p className="text-tinta-2">Carregando…</p>}>
        <Termos />
      </Suspense>
    </div>
  );
}

async function Termos() {
  await connection(); // contato vem do banco
  const shop = await getShopView(getDb());

  return (
    <div className="space-y-7 pb-4">
      <LegalSection id="o-app" title="O app">
        <p>
          Este app é da {shop.name} e serve para ver os serviços, agendar, remarcar e cancelar horários e acompanhar o clube de
          assinatura. Usar o app é gratuito. Ao agendar ou entrar, você concorda com estes termos e com a{" "}
          <Link href="/privacidade" className="underline">
            política de privacidade
          </Link>
          .
        </p>
      </LegalSection>

      <LegalSection id="agendamento" title="Agendamento">
        <Bullets>
          <li>Dá para agendar sem cadastro, só com nome e WhatsApp. Informe um WhatsApp seu: é por ele que a barbearia fala com você.</li>
          <li>
            Sem conta, você vê, remarca e cancela os horários só no aparelho em que agendou. Com conta, vê tudo em qualquer aparelho.
          </li>
          <li>
            Se não puder vir, cancele ou remarque em{" "}
            <Link href="/meus-horarios" className="underline">
              Meus horários
            </Link>{" "}
            o quanto antes, para o horário ficar livre para outro cliente.
          </li>
          <li>A barbearia pode remarcar ou cancelar um horário quando precisar, e avisa você pelo WhatsApp.</li>
        </Bullets>
      </LegalSection>

      <LegalSection id="precos" title="Preços e pagamento">
        <p>
          Os preços que aparecem no app são os da barbearia no momento do agendamento e podem mudar. O pagamento é feito na
          barbearia, depois do atendimento; o app não cobra nada.
        </p>
      </LegalSection>

      <LegalSection id="clube" title="Clube">
        <p>
          O clube é uma assinatura mensal com um número de cortes por mês, mostrado na tela{" "}
          <Link href="/clube" className="underline">
            Clube
          </Link>
          . A adesão, o pagamento da mensalidade e o cancelamento são combinados direto com a barbearia.
        </p>
      </LegalSection>

      <LegalSection id="conta" title="Sua conta">
        <p>
          Você entra com o Google ou com um código enviado ao seu telefone, sem senha. A conta é pessoal: não compartilhe o código
          com ninguém. Você pode pedir para apagar a conta quando quiser, como explicado na política de privacidade.
        </p>
      </LegalSection>

      <LegalSection id="mudancas" title="Mudanças e contato">
        <p>Se estes termos mudarem, a data abaixo muda junto. Dúvidas, fale com a barbearia:</p>
        <LegalContactList shop={shop} />
      </LegalSection>

      <p className="text-sm text-tinta-2">Última atualização: {LEGAL_UPDATED_AT}.</p>
      <LegalLinks />
    </div>
  );
}
