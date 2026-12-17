// Cookie curto do login por código: guarda o telefone (E.164) entre "Receber código" e "Entrar",
// para ele não ir para a URL. httpOnly, só no caminho /entrar, 10 minutos.

export const OTP_PHONE_COOKIE = "bb_otp_telefone";
export const OTP_PHONE_COOKIE_PATH = "/entrar";
export const OTP_PHONE_MAX_AGE = 10 * 60;

/** Cookies do @supabase/ssr: "sb-<projeto>-auth-token" (e os pedaços .0, .1...) e o code verifier do Google. */
export const isSupabaseCookie = (name: string) => name.startsWith("sb-");
