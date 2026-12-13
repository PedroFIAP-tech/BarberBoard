// Sair: apaga o cookie do DevAuth, encerra a sessão do Supabase (se configurado) e volta para "/".
// A tela Mais do barbeiro e a Conta usam <form action="/sair" method="post">; GET também funciona
// (link direto). Os horários do aparelho (cookie bb_horarios) continuam: são do aparelho, não da conta.

import { cookies } from "next/headers";
import { NextResponse, type NextRequest } from "next/server";
import { logActionError } from "@/lib/log";
import { DEV_SESSION_COOKIE } from "@/server/auth/dev-auth";
import { requestOrigin } from "@/server/auth/request-origin";
import { createSupabaseServer, supabaseConfigured } from "@/server/auth/supabase";

async function signOut(request: NextRequest) {
  (await cookies()).delete(DEV_SESSION_COOKIE);
  if (supabaseConfigured()) {
    try {
      await (await createSupabaseServer()).auth.signOut();
    } catch (error) {
      logActionError("sair", "signOut", error);
    }
  }
  return NextResponse.redirect(new URL("/", requestOrigin(request.headers, request.nextUrl.origin)!), 303);
}

export const GET = signOut;
export const POST = signOut;
