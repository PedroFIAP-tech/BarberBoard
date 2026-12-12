// Origem pública da requisição ("https://app.exemplo.com"), para montar o redirectTo do login com
// Google e os redirecionamentos dos Route Handlers atrás de proxy (Vercel, Codespaces).

type HeaderSource = { get(name: string): string | null };

const HOST = /^[a-z0-9.-]+(:\d{1,5})?$/i;

export function requestOrigin(headers: HeaderSource, fallback?: string): string | null {
  const origin = headers.get("origin");
  if (origin) {
    try {
      const url = new URL(origin);
      if (url.protocol === "http:" || url.protocol === "https:") return url.origin;
    } catch {
      // segue para o host
    }
  }
  const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "").split(",")[0].trim();
  if (host && HOST.test(host)) {
    const proto = (headers.get("x-forwarded-proto") ?? "").split(",")[0].trim();
    const scheme = proto === "http" || proto === "https" ? proto : host.startsWith("localhost") || host.startsWith("127.0.0.1") ? "http" : "https";
    return `${scheme}://${host}`;
  }
  return fallback ?? null;
}
