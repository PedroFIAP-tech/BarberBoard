// Volta do login com Google (PKCE): troca o code pela sessão (cookies do @supabase/ssr), garante o
// Profile/Customer (linkProfile) e manda para a área certa (staff → /b/agenda; cliente →
// /meus-horarios ou o ?volta= seguro).

import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { afterLoginPath, linkProfile } from "@/server/auth/link-profile";
import { requestOrigin } from "@/server/auth/request-origin";
import { createSupabaseServer, supabaseConfigured } from "@/server/auth/supabase";

export async function GET(request: NextRequest) {
  const origin = requestOrigin(request.headers, request.nextUrl.origin)!;
  const code = request.nextUrl.searchParams.get("code");
  const volta = request.nextUrl.searchParams.get("volta");
  const fail = (erro: string) => NextResponse.redirect(new URL(`/entrar?erro=${erro}`, origin), 303);
  if (!supabaseConfigured()) return fail("config");
  if (!code) return fail("google");

  const supabase = await createSupabaseServer();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error || !data.user) {
    if (error) logActionError("auth-callback", "exchangeCodeForSession", error);
    return fail("google");
  }
  try {
    const meta = data.user.user_metadata ?? {};
    const linked = await linkProfile(getDb(), {
      userId: data.user.id,
      phone: data.user.phone || null,
      name: (meta.full_name ?? meta.name ?? null) as string | null,
      email: data.user.email ?? null,
    });
    return NextResponse.redirect(new URL(afterLoginPath(linked.role, volta), origin), 303);
  } catch (e) {
    logActionError("auth-callback", "linkProfile", e);
    return fail("perfil");
  }
}
