import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { Suspense } from "react";
import { LegalLinks } from "@/components/client/legal";
import { BrandMark } from "@/components/ui-barber/brand";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { Notice } from "@/components/ui-barber/notice";
import { PoleStripe } from "@/components/ui-barber/screen-top";
import { formatWhatsAppBR } from "@/domain/phone";
import { cn } from "@/lib/utils";
import { safeVolta } from "@/server/auth/link-profile";
import { OTP_PHONE_COOKIE } from "@/server/auth/login-cookies";
import { getSession, isStaff } from "@/server/auth/session";
import { supabaseConfigured } from "@/server/auth/supabase";
import { changePhoneAction, googleSignInAction, sendCodeAction, verifyCodeAction } from "./actions";
import { DevLogin } from "./dev-login";

export const metadata: Metadata = { title: "Entrar · Barbearia PH" };

const ERRORS: Record<string, string> = {
  config: "Login ainda não configurado.",
  telefone: "WhatsApp inválido. Use o DDD, ex.: (11) 98765-4321.",
  envio: "Não deu para mandar o código agora. Tente de novo em alguns minutos.",
  codigo: "Código errado ou vencido. Confira os 6 números ou peça outro.",
  expirou: "O tempo para digitar o código acabou. Peça um código novo.",
  google: "Não deu para entrar com o Google. Tente de novo.",
  perfil: "Você entrou, mas não deu para abrir o seu cadastro. Tente de novo.",
};

export default function EntrarPage({ searchParams }: PageProps<"/entrar">) {
  return (
    <Suspense fallback={<p className="pt-10 text-tinta-2">Carregando…</p>}>
      <Entrar searchParams={searchParams} />
    </Suspense>
  );
}

async function Entrar({ searchParams }: { searchParams: PageProps<"/entrar">["searchParams"] }) {
  const sp = await searchParams;
  await connection();
  const area = sp.area === "barbeiro" ? "barbeiro" : "cliente";
  const volta = safeVolta(typeof sp.volta === "string" ? sp.volta : null) ?? "";
  const erro = typeof sp.erro === "string" ? ERRORS[sp.erro] : undefined;
  const configured = supabaseConfigured();
  const [session, store] = await Promise.all([getSession(), cookies()]);
  const pendingPhone = sp.etapa === "codigo" ? store.get(OTP_PHONE_COOKIE)?.value : undefined;
  const hidden = (
    <>
      <input type="hidden" name="volta" value={volta} />
      <input type="hidden" name="area" value={area} />
    </>
  );

  return (
    <div className="space-y-5">
      <header data-surface="topo" className="-mx-4 flex flex-col gap-4 bg-topo px-6 pt-12 pb-6 sm:-mx-6">
        <BrandMark size={96} />
        <h1 className="mt-2 text-[3.25rem] leading-[0.95] font-bold">{area === "barbeiro" ? "Área da barbearia" : "Barbearia PH"}</h1>
        <p className="max-w-xs text-lg text-tinta-2">
          {area === "barbeiro"
            ? "Barbeiro e dono entram com o Google ou com o telefone cadastrado na barbearia para abrir a agenda e o caixa."
            : "Entre pra ver seus horários, remarcar e ganhar as vantagens de quem tem conta."}
        </p>
        <PoleStripe />
      </header>

      {session && (
        <Notice
          title={`Você já entrou${session.name ? ` como ${session.name}` : ""}`}
          action={
            <Link href={isStaff(session) ? "/b/agenda" : "/conta"} className="inline-flex min-h-11 items-center font-semibold underline">
              {isStaff(session) ? "Ir para a área do barbeiro" : "Ver minha conta"}
            </Link>
          }
        />
      )}

      {erro && <Notice tone="erro">{erro}</Notice>}
      {!configured && (
        <Notice title="Login ainda não configurado">
          O login com Google e com código pelo WhatsApp liga quando a barbearia configurar o Supabase. Enquanto isso, dá para agendar sem cadastro.
        </Notice>
      )}

      {pendingPhone && configured ? (
        <form action={verifyCodeAction} className="space-y-4">
          {hidden}
          <label className="block">
            <span className="mb-1.5 block font-semibold">Código</span>
            <input
              name="codigo"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="\d{6}"
              maxLength={6}
              placeholder="000000"
              className={cn(fieldClass, "h-14 text-center font-condensed text-[1.75rem] tracking-[0.3em]")}
            />
            <span className="mt-2 block text-sm text-tinta-2">Mandamos 6 números para {safeFormat(pendingPhone)}.</span>
          </label>
          <button type="submit" className={bigActionClass("primaria")}>
            Entrar
          </button>
          <button type="submit" formAction={changePhoneAction} formNoValidate className="mx-auto flex min-h-11 items-center underline">
            Trocar o número ou pedir outro código
          </button>
        </form>
      ) : (
        <form action={sendCodeAction} className="space-y-4">
          {hidden}
          <label className="block">
            <span className="mb-1.5 block font-semibold">Seu WhatsApp</span>
            <input
              name="whatsapp"
              required
              inputMode="tel"
              autoComplete="tel"
              placeholder="(11) 9 0000-0000"
              disabled={!configured}
              className={cn(fieldClass, "h-14 text-lg disabled:opacity-50")}
            />
            <span className="mt-2 block text-sm text-tinta-2">A gente manda um código de 6 números por lá. Sem senha.</span>
          </label>
          <button type="submit" disabled={!configured} className={bigActionClass("primaria")}>
            Receber código
          </button>
        </form>
      )}

      <form action={googleSignInAction}>
        {hidden}
        <button type="submit" disabled={!configured} className={bigActionClass("contorno")}>
          Entrar com Google
        </button>
      </form>

      <LegalLinks lead="Ao entrar, você concorda com os termos de uso e a política de privacidade." />

      <div className="flex flex-col items-center">
        <Link href="/agendar" className="inline-flex min-h-11 items-center underline">
          Agendar sem cadastro
        </Link>
        {area === "barbeiro" ? (
          <Link href="/entrar" className="inline-flex min-h-11 items-center text-sm text-tinta-2 underline">
            Sou cliente
          </Link>
        ) : (
          <Link href="/entrar?area=barbeiro" className="inline-flex min-h-11 items-center text-sm text-tinta-2 underline">
            Sou da barbearia
          </Link>
        )}
      </div>

      <DevLogin />
    </div>
  );
}

function safeFormat(e164: string): string {
  try {
    return formatWhatsAppBR(e164);
  } catch {
    return "o seu WhatsApp";
  }
}
