// DevAuth: sessão fictícia por cookie, só para desenvolvimento, prints e testes de ponta a ponta.
//
// Liga somente com BARBERBOARD_DEV_AUTH=1 E banco local (mesma lista de hosts do seed) E fora da
// Vercel. Assim um deploy (preview ou produção) nunca aceita o cookie, mesmo que alguém copie a
// variável. O `next start` dos prints roda com NODE_ENV=production; por isso a trava é o banco
// local, não o NODE_ENV.

export const DEV_SESSION_COOKIE = "bb_dev_session";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "host.docker.internal", "postgres", "db"]);

export function devAuthEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (env.BARBERBOARD_DEV_AUTH !== "1") return false;
  if (env.VERCEL || env.VERCEL_ENV) return false;
  const url = env.DATABASE_URL;
  if (!url) return false;
  try {
    return LOCAL_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
