#!/usr/bin/env bash
# App de teste local (pnpm demo): Postgres em Docker com o seed fictício, build de produção e
# `next start` na porta 3000, com o login de teste (DevAuth) ligado. No GitHub Codespaces, ainda deixa a
# porta 3000 pública e mostra o endereço.
#
# Nunca usa o Supabase: DATABASE_URL/DIRECT_URL apontam para o Postgres local e as variáveis do
# Supabase ficam vazias (elas têm precedência sobre o .env). O banco fica no container
# "barberboard-demo-db" e sobrevive entre rodadas; DEMO_RESET=1 apaga e refaz o seed.
#
# Logins de teste (em /entrar): Cliente (assinante do clube), Paulo (dono) e Luiz (barbeiro).
# Atenção: com a porta pública, qualquer pessoa com o link entra com esses logins. Só há dados
# fictícios aqui; feche a porta (ou pare o comando) quando terminar.
set -euo pipefail

NAME="barberboard-demo-db"
DB_PORT="${DEMO_DB_PORT:-54330}"
APP_PORT="${PORT:-3000}"
URL="postgresql://postgres:demo@localhost:${DB_PORT}/postgres"

if ! docker info >/dev/null 2>&1; then
  echo "O Docker não está rodando. No Codespace ele já vem ligado; fora dele, inicie o Docker." >&2
  exit 1
fi

fresh=0
if [ "${DEMO_RESET:-}" = "1" ]; then docker rm -f "$NAME" >/dev/null 2>&1 || true; fi
if ! docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
  docker run -d --name "$NAME" -e POSTGRES_PASSWORD=demo -p "${DB_PORT}:5432" postgres:17-alpine >/dev/null
  fresh=1
else
  docker start "$NAME" >/dev/null
fi
for _ in $(seq 1 60); do
  docker exec "$NAME" psql -U postgres -h 127.0.0.1 -c "select 1" >/dev/null 2>&1 && break
  sleep 0.5
done

export DATABASE_URL="$URL" DIRECT_URL="$URL"
export NEXT_PUBLIC_SUPABASE_URL="" NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="" SUPABASE_SECRET_KEY=""
export BARBERBOARD_DEV_AUTH=1 PORT="$APP_PORT"

pnpm exec prisma migrate deploy
if [ "$fresh" = "1" ]; then
  SEED_ALLOW_RESET=true pnpm exec tsx prisma/seed.ts
fi

pnpm build

if [ "${CODESPACES:-}" = "true" ] && [ -n "${CODESPACE_NAME:-}" ]; then
  ADDRESS="https://${CODESPACE_NAME}-${APP_PORT}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
  # Porta pública (precisa do gh logado no Codespace; se falhar, mude na aba Portas).
  (sleep 8 && gh codespace ports visibility "${APP_PORT}:public" -c "$CODESPACE_NAME" >/dev/null 2>&1 \
    && echo "Porta ${APP_PORT} pública." \
    || echo "Não deu para deixar a porta pública daqui: na aba Portas, clique com o botão direito na ${APP_PORT} → Port Visibility → Public.") &
else
  ADDRESS="http://localhost:${APP_PORT}"
fi

cat <<EOF

BarberBoard de teste: ${ADDRESS}
Logins (em ${ADDRESS}/entrar): Cliente, Paulo (dono) e Luiz (barbeiro).
Ctrl+C para parar. O banco fica no container ${NAME}: DEMO_RESET=1 pnpm demo refaz o seed.

EOF
exec pnpm exec next start -p "$APP_PORT"
