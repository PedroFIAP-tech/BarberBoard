// Sair: apaga o cookie do DevAuth, encerra a sessão do Supabase (se configurado), apaga os cookies do
// Supabase do app (sb-*: a sessão, em pedaços .0/.1, e o code verifier do Google) e volta para /entrar.
// A tela Mais do barbeiro e a Conta usam <form action="/sair" method="post">; GET também funciona
// (link direto). Os horários do aparelho (cookie bb_horarios) continuam: são do aparelho, não da conta.
// Do lado do Google, o próximo "Entrar com Google" pede a conta (prompt=select_account).

import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { logActionError } from "@/lib/log";
import { DEV_SESSION_COOKIE } from "@/server/auth/dev-auth";
import { isSupabaseCookie, OTP_PHONE_COOKIE, OTP_PHONE_COOKIE_PATH } from "@/server/auth/login-cookies";
import { requestOrigin } from "@/server/auth/request-origin";
import { createSupabaseServer, supabaseConfigured } from "@/server/auth/supabase";

async function signOut(request: NextRequest) {
  const store = await cookies();
  if (supabaseConfigured()) {
    try {
      // scope "local": encerra só este aparelho (os outros aparelhos da pessoa continuam logados).
      await (await createSupabaseServer()).auth.signOut({ scope: "local" });
    } catch (error) {
      logActionError("sair", "signOut", error);
    }
  }
  const response = NextResponse.redirect(new URL("/entrar", requestOrigin(request.headers, request.nextUrl.origin)!), 303);
  // Apaga na resposta, mesmo se o signOut falhou (ex.: sessão já vencida): o app fica sem sessão.
  for (const { name } of store.getAll()) {
    if (isSupabaseCookie(name)) response.cookies.set(name, "", { path: "/", maxAge: 0 });
  }
  response.cookies.set(DEV_SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  response.cookies.set(OTP_PHONE_COOKIE, "", { path: OTP_PHONE_COOKIE_PATH, maxAge: 0 });
  return response;
}

export const GET = signOut;
export const POST = signOut;
