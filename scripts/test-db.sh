#!/usr/bin/env bash
# Roda os testes de banco (*.db.test.ts) num Postgres de TESTE.
#
# Local (pnpm test:db): sobe um Postgres TEMPORÁRIO em Docker e descarta no fim, mesmo se os testes
# falharem. No CI (GitHub Actions): TEST_DB_URL aponta para o Postgres de serviço do job, e nada de
# Docker. Nunca usa o Supabase: as URLs abaixo têm precedência sobre o .env (o dotenv não sobrescreve
# variáveis já definidas) e os testes recusam host que não seja localhost/127.0.0.1.
set -euo pipefail

if [ -n "${TEST_DB_URL:-}" ]; then
  URL="$TEST_DB_URL"
  psql "$URL" -q -v ON_ERROR_STOP=1 -f scripts/supabase-mimic.sql >/dev/null
else
  NAME="barberboard-test-db-$$"
  PORT="${TEST_DB_PORT:-54330}"
  URL="postgresql://postgres:test@localhost:${PORT}/postgres"

  docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD=test -p "${PORT}:5432" postgres:17-alpine >/dev/null
  trap 'docker stop "$NAME" >/dev/null 2>&1 || true' EXIT

  # Espera aceitar conexões TCP (durante a inicialização o Postgres só escuta no socket local).
  for _ in $(seq 1 60); do
    docker exec "$NAME" psql -U postgres -h 127.0.0.1 -c "select 1" >/dev/null 2>&1 && break
    sleep 0.5
  done
  docker exec -i "$NAME" psql -q -v ON_ERROR_STOP=1 -U postgres -h 127.0.0.1 >/dev/null < scripts/supabase-mimic.sql
fi

DIRECT_URL="$URL" DATABASE_URL="$URL" pnpm exec prisma migrate deploy
# Um arquivo por vez: os testes de banco limpam as mesmas tabelas.
TEST_DATABASE_URL="$URL" pnpm exec tsx --test --test-concurrency=1 "src/**/*.db.test.ts"
