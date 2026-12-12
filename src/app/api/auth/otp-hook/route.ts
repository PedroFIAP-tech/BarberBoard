// Send SMS Hook do Supabase Auth: o Supabase chama esta rota com o código do login por telefone.
// Verifica a assinatura Standard Webhooks (SUPABASE_SMS_HOOK_SECRET = "v1,whsec_<base64>") e entrega
// o código ao OtpSender (console só em desenvolvimento; em produção, "não configurado" até a
// barbearia escolher o canal). Nunca loga o telefone inteiro nem o corpo.

import { logActionError } from "@/lib/log";
import { verifiedPhoneE164 } from "@/server/auth/link-profile";
import { OtpNotConfiguredError, chooseOtpSender } from "@/server/auth/otp-sender";
import { WebhookVerificationError, verifyWebhook } from "@/server/auth/webhook-signature";

const hookError = (status: number, message: string) => Response.json({ error: { http_code: status, message } }, { status });

export async function POST(request: Request) {
  const body = await request.text();
  try {
    verifyWebhook({ secret: process.env.SUPABASE_SMS_HOOK_SECRET, headers: request.headers, body });
  } catch (error) {
    if (error instanceof WebhookVerificationError) return hookError(401, "assinatura inválida");
    throw error;
  }

  let phone: string | null = null;
  let otp: string | null = null;
  try {
    const payload = JSON.parse(body) as { user?: { phone?: unknown }; sms?: { otp?: unknown } };
    phone = typeof payload.user?.phone === "string" ? verifiedPhoneE164(payload.user.phone) : null;
    otp = typeof payload.sms?.otp === "string" && /^\d{4,10}$/.test(payload.sms.otp) ? payload.sms.otp : null;
  } catch {
    // corpo inválido: cai no 400 abaixo
  }
  if (!phone || !otp) return hookError(400, "telefone ou código inválido");

  try {
    await chooseOtpSender().send(phone, otp);
    return Response.json({});
  } catch (error) {
    if (error instanceof OtpNotConfiguredError) return hookError(503, error.message);
    logActionError("otp-hook", "send", error);
    return hookError(500, "falha ao enviar o código");
  }
}
