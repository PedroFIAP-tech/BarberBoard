"use server";

// Login do Supabase: código por telefone (sem senha) e Google. O telefone digitado fica num cookie
// httpOnly curto entre "Receber código" e "Entrar" (não vai para a URL). Depois do login,
// linkProfile garante o Profile/Customer e o usuário segue para a área certa.

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { normalizeWhatsApp } from "@/domain/phone";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { formText } from "@/server/action-helpers";
import { afterLoginPath, linkProfile, safeVolta } from "@/server/auth/link-profile";
import { OTP_PHONE_COOKIE, OTP_PHONE_COOKIE_PATH, OTP_PHONE_MAX_AGE } from "@/server/auth/login-cookies";
import { requestOrigin } from "@/server/auth/request-origin";
import { createSupabaseServer, supabaseConfigured } from "@/server/auth/supabase";
import { otpCodeSchema } from "@/schemas/booking";


function entrarHref(params: { erro?: string; etapa?: string; volta?: string | null; area?: string }): string {
  const q = new URLSearchParams();
  if (params.etapa) q.set("etapa", params.etapa);
  if (params.erro) q.set("erro", params.erro);
  const volta = safeVolta(params.volta);
  if (volta) q.set("volta", volta);
  if (params.area === "barbeiro") q.set("area", "barbeiro");
  const s = q.toString();
  return s ? `/entrar?${s}` : "/entrar";
}

export async function sendCodeAction(formData: FormData) {
  const volta = formText(formData, "volta");
  const area = formText(formData, "area");
  if (!supabaseConfigured()) redirect(entrarHref({ erro: "config", volta, area }));
  const phone = normalizeWhatsApp(formText(formData, "whatsapp"));
  if (!phone) redirect(entrarHref({ erro: "telefone", volta, area }));

  const { error } = await (await createSupabaseServer()).auth.signInWithOtp({ phone });
  if (error) {
    logActionError("entrar", "signInWithOtp", error);
    redirect(entrarHref({ erro: "envio", volta, area }));
  }
  (await cookies()).set(OTP_PHONE_COOKIE, phone, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: OTP_PHONE_COOKIE_PATH, maxAge: OTP_PHONE_MAX_AGE });
  redirect(entrarHref({ etapa: "codigo", volta, area }));
}

export async function verifyCodeAction(formData: FormData) {
  const volta = formText(formData, "volta");
  const area = formText(formData, "area");
  if (!supabaseConfigured()) redirect(entrarHref({ erro: "config", volta, area }));
  const store = await cookies();
  const phone = store.get(OTP_PHONE_COOKIE)?.value;
  if (!phone || !normalizeWhatsApp(phone)) redirect(entrarHref({ erro: "expirou", volta, area }));
  const code = otpCodeSchema.safeParse(formText(formData, "codigo"));
  if (!code.success) redirect(entrarHref({ etapa: "codigo", erro: "codigo", volta, area }));

  const { data, error } = await (await createSupabaseServer()).auth.verifyOtp({ phone, token: code.data, type: "sms" });
  if (error || !data.user) redirect(entrarHref({ etapa: "codigo", erro: "codigo", volta, area }));

  let target: string;
  try {
    const linked = await linkProfile(getDb(), {
      userId: data.user.id,
      phone: data.user.phone ?? phone,
      name: (data.user.user_metadata?.full_name ?? data.user.user_metadata?.name) as string | undefined,
      email: data.user.email,
    });
    target = afterLoginPath(linked.role, volta);
  } catch (e) {
    logActionError("entrar", "linkProfile", e);
    target = entrarHref({ erro: "perfil", volta, area });
  }
  store.delete({ name: OTP_PHONE_COOKIE, path: OTP_PHONE_COOKIE_PATH });
  redirect(target);
}

export async function changePhoneAction(formData: FormData) {
  (await cookies()).delete({ name: OTP_PHONE_COOKIE, path: OTP_PHONE_COOKIE_PATH });
  redirect(entrarHref({ volta: formText(formData, "volta"), area: formText(formData, "area") }));
}

export async function googleSignInAction(formData: FormData) {
  const volta = formText(formData, "volta");
  const area = formText(formData, "area");
  if (!supabaseConfigured()) redirect(entrarHref({ erro: "config", volta, area }));
  const origin = requestOrigin(await headers());
  if (!origin) redirect(entrarHref({ erro: "google", volta, area }));
  const callback = new URL("/auth/callback", origin);
  const safe = safeVolta(volta);
  if (safe) callback.searchParams.set("volta", safe);

  const { data, error } = await (await createSupabaseServer()).auth.signInWithOAuth({
    provider: "google",
    // select_account: depois de Sair, o Google pergunta a conta em vez de entrar direto na mesma.
    options: { redirectTo: callback.toString(), queryParams: { prompt: "select_account" } },
  });
  if (error || !data.url) {
    if (error) logActionError("entrar", "signInWithOAuth", error);
    redirect(entrarHref({ erro: "google", volta, area }));
  }
  redirect(data.url);
}
