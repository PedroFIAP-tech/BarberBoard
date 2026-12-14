import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";
import { Bullets, LEGAL_UPDATED_AT, LegalContactList, LegalLinks, LegalSection } from "@/components/client/legal";
import { ClientTop } from "@/components/client/parts";
import { getDb } from "@/lib/db";
import { getShopView } from "@/server/shop";

// Política de privacidade (LGPD). Pública: o Google pede o link dela para publicar o login.
export const metadata: Metadata = { title: "Privacidade · Barbearia PH" };

export default function PrivacidadePage() {
  return (
    <div className="space-y-6">
      <ClientTop back="/" title="Privacidade" stripe>
        <p className="text-tinta-2">Que dados a barbearia guarda, para quê e como pedir para apagar.</p>
      </ClientTop>
      <Suspense fallback={<p className="text-tinta-2">Carregando…</p>}>
        <Privacidade />
      </Suspense>
    </div>
  );
}

async function Privacidade() {
  await connection(); // contato vem do banco
  const shop = await getShopView(getDb());

  return (
    <div className="space-y-7 pb-4">
      <LegalSection id="quem" title="Quem cuida dos seus dados">
        <p>
          A {shop.name}
          {shop.address ? `, ${shop.address}` : ""}, usa este app para agendar horários e controlar o caixa. Ela é a responsável
          pelos seus dados (a &ldquo;controladora&rdquo;, na Lei Geral de Proteção de Dados, Lei 13.709/2018).
        </p>
      </LegalSection>

      <LegalSection id="o-que" title="O que guardamos">
        <Bullets>
          <li>
            <strong>Nome e WhatsApp</strong>, quando você agenda (com ou sem conta).
          </li>
          <li>
            <strong>E-mail</strong> (e o nome da conta Google), se você entrar com o Google.
          </li>
          <li>
            <strong>Seus horários</strong>: serviço, barbeiro, dia, hora e se pediu para ser lembrado.
          </li>
          <li>
            <strong>Seus atendimentos</strong>: serviços feitos, valor e forma de pagamento, e a assinatura do clube, se tiver.
          </li>
        </Bullets>
        <p>Não pedimos CPF, endereço nem dados de cartão. O pagamento é feito na barbearia, nunca no app.</p>
      </LegalSection>

      <LegalSection id="para-que" title="Para que usamos">
        <Bullets>
          <li>Marcar, remarcar e cancelar o seu horário e falar com você sobre ele.</li>
          <li>Controlar o clube de assinatura (cortes usados e mensalidade).</li>
          <li>Fechar o caixa e fazer as contas da barbearia.</li>
        </Bullets>
        <p>Não vendemos nem passamos seus dados para propaganda, e o app não tem anúncios.</p>
      </LegalSection>

      <LegalSection id="com-quem" title="Com quem os dados ficam">
        <p>Só a barbearia (o dono e os barbeiros) vê seus dados no app. Para funcionar, o app usa estes serviços, que guardam os dados em nome da barbearia:</p>
        <Bullets>
          <li>Supabase: banco de dados e login.</li>
          <li>Vercel: hospedagem do app.</li>
          <li>Google: só se você escolher entrar com o Google.</li>
        </Bullets>
        <p>Esses serviços podem guardar os dados em servidores fora do Brasil, com as proteções que a LGPD exige.</p>
      </LegalSection>

      <LegalSection id="cookies" title="Cookies">
        <p>Usamos só os cookies necessários para o app funcionar, sem rastreamento nem anúncio:</p>
        <Bullets>
          <li>o da sua sessão, quando você entra;</li>
          <li>um temporário, enquanto você digita o código do login por telefone;</li>
          <li>
            o dos horários deste aparelho, quando você agenda sem conta (no banco fica só uma versão embaralhada dele, que não
            identifica você).
          </li>
        </Bullets>
      </LegalSection>

      <LegalSection id="quanto-tempo" title="Por quanto tempo">
        <p>
          Enquanto você for cliente. Se pedir para apagar, removemos nome, WhatsApp, e-mail e a conta. Os atendimentos já pagos
          continuam no caixa da barbearia, sem nada que identifique você, porque fazem parte das contas dela.
        </p>
      </LegalSection>

      <LegalSection id="direitos" title="Seus direitos e como pedir">
        <p>
          Você pode, a qualquer momento, saber quais dados seus estão guardados, pedir uma cópia, corrigir o que estiver errado
          ou pedir para apagar (artigo 18 da LGPD). Seus dados de contato você mesmo corrige em{" "}
          <Link href="/conta" className="underline">
            Conta
          </Link>
          . Para o resto, fale com a barbearia por um destes canais:
        </p>
        <LegalContactList shop={shop} />
        <p>Respondemos em até 15 dias. Se não ficar satisfeito, você também pode procurar a ANPD (Autoridade Nacional de Proteção de Dados).</p>
      </LegalSection>

      <p className="text-sm text-tinta-2">Última atualização: {LEGAL_UPDATED_AT}. Se este texto mudar, a data acima muda junto.</p>
      <LegalLinks />
    </div>
  );
}
