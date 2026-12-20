#!/usr/bin/env bash
# Prints das telas principais (pnpm screenshots) em 390 e 1280 px, para revisão visual e para o PR.
#
# Roda tudo LOCAL: Postgres temporário em Docker com o seed fictício (nunca o Supabase, nunca o
# arquivo real do App Barber), build de produção do Next e Playwright (Chromium). As imagens vão
# para /screenshots/ (no .gitignore). O container e o servidor são descartados no fim.
#
# Primeira vez numa máquina nova: pnpm exec playwright install --with-deps chromium
set -euo pipefail

NAME="barberboard-shots-db-$$"
DB_PORT="${SHOTS_DB_PORT:-54331}"
APP_PORT="${SHOTS_APP_PORT:-3100}"
URL="postgresql://postgres:shots@localhost:${DB_PORT}/postgres"
OUT="${SHOTS_OUT:-screenshots}"
SERVER_PID=""

cleanup() {
  # O pnpm exec deixa o next-server como filho: encerra o grupo inteiro do servidor.
  [ -n "$SERVER_PID" ] && kill -- -"$SERVER_PID" >/dev/null 2>&1 || true
  docker stop "$NAME" >/dev/null 2>&1 || true
}
trap cleanup EXIT

docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=shots -p "${DB_PORT}:5432" postgres:17-alpine >/dev/null
for _ in $(seq 1 60); do
  docker exec "$NAME" psql -U postgres -h 127.0.0.1 -c "select 1" >/dev/null 2>&1 && break
  sleep 0.5
done

# As variáveis daqui têm precedência sobre o .env (dotenv e Next não sobrescrevem o que já existe).
export DATABASE_URL="$URL" DIRECT_URL="$URL"
# DevAuth: sessão fictícia por cookie (só liga com banco local; ver src/server/auth/dev-auth.ts).
export BARBERBOARD_DEV_AUTH=1
# Avisos no celular: chaves VAPID descartáveis desta rodada (o botão aparece; nada sai para a internet,
# os endpoints do e2e são falsos). Nunca as de produção.
eval "$(pnpm exec tsx -e 'import w from "web-push"; const k = w.generateVAPIDKeys(); console.log(`export VAPID_PUBLIC_KEY=${k.publicKey} VAPID_PRIVATE_KEY=${k.privateKey} VAPID_SUBJECT=mailto:teste@exemplo.com`)')"
pnpm exec prisma migrate deploy
SEED_ALLOW_RESET=true pnpm exec tsx prisma/seed.ts >/dev/null
if [ "${E2E:-}" = "1" ]; then
  # O e2e agenda e atende HOJE e remarca AMANHÃ: abre hoje e amanhã (Brasília) de 00:00 até 23:59 para
  # os barbeiros, só neste banco descartável, para o teste não depender da hora nem do dia em que roda.
  docker exec "$NAME" psql -q -U postgres -h 127.0.0.1 -c "
    DELETE FROM working_hours WHERE weekday IN (extract(dow FROM now() AT TIME ZONE 'America/Sao_Paulo'), extract(dow FROM (now() AT TIME ZONE 'America/Sao_Paulo') + interval '1 day'));
    INSERT INTO working_hours (id, barber_id, weekday, start_min, end_min, updated_at)
      SELECT 'e2e-' || d || '-' || id, id, d, 0, 1439, now() FROM barbers,
        (VALUES (extract(dow FROM now() AT TIME ZONE 'America/Sao_Paulo')::int), (extract(dow FROM (now() AT TIME ZONE 'America/Sao_Paulo') + interval '1 day')::int)) AS days(d)
      WHERE active;"
fi

pnpm build
# Porta ocupada (servidor esquecido de outra rodada) daria prints de um build antigo.
if curl -s -o /dev/null "http://localhost:${APP_PORT}/"; then echo "A porta ${APP_PORT} já está em uso." >&2; exit 1; fi
setsid pnpm exec next start -p "$APP_PORT" >"${SHOTS_SERVER_LOG:-/dev/null}" 2>&1 &
SERVER_PID=$!
for _ in $(seq 1 60); do
  curl -sf -o /dev/null "http://localhost:${APP_PORT}/" && break
  sleep 1
done

if [ "${E2E:-}" = "1" ]; then
  # pnpm e2e: o mesmo ambiente local, rodando o teste de ponta a ponta em vez dos prints.
  node scripts/e2e.mjs "http://localhost:${APP_PORT}"
else
  node scripts/screenshots.mjs "http://localhost:${APP_PORT}" "$OUT"
fi
