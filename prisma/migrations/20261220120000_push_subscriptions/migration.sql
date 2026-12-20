-- Avisos no celular (Web Push com VAPID): uma linha por aparelho inscrito. A equipe e o cliente com
-- conta ficam ligados ao profile; o cliente sem conta, ao hash da chave do aparelho (cookie bb_aparelho,
-- o banco guarda só o sha256). O endpoint identifica a inscrição: inscrever de novo no mesmo aparelho
-- atualiza a linha. Endpoint que o serviço de push recusa como inválido/expirado (404/410) é apagado.

CREATE TABLE "push_subscriptions" (
    "id" TEXT NOT NULL,
    "profile_id" UUID,
    "device_key_hash" TEXT,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "device" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,
    "last_error" TEXT,
    "last_error_at" TIMESTAMPTZ,

    CONSTRAINT "push_subscriptions_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "push_subscriptions_owner_check" CHECK ("profile_id" IS NOT NULL OR "device_key_hash" IS NOT NULL),
    CONSTRAINT "push_subscriptions_endpoint_check" CHECK ("endpoint" LIKE 'https://%')
);

CREATE UNIQUE INDEX "push_subscriptions_endpoint_key" ON "push_subscriptions"("endpoint");
CREATE INDEX "push_subscriptions_profile_id_idx" ON "push_subscriptions"("profile_id");
CREATE INDEX "push_subscriptions_device_key_hash_idx" ON "push_subscriptions"("device_key_hash");

ALTER TABLE "push_subscriptions" ADD CONSTRAINT "push_subscriptions_profile_id_fkey"
  FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS: cada um só lê as suas (as chaves são segredo do aparelho). Sem policy de escrita: inscrever,
-- desligar e apagar só pelo servidor.
ALTER TABLE "push_subscriptions" ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_read ON "push_subscriptions" FOR SELECT TO authenticated
  USING ("profile_id" = app.uid());
