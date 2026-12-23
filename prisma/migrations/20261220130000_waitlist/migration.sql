-- Lista de espera: o cliente entra na lista de um dia sem horário livre (para um serviço, com um barbeiro
-- ou "qualquer um"). Quando um horário vaga, o primeiro da fila que cabe fica "com a vez" por 30 min
-- (offer_*); recusou ou expirou, a vez passa. Aceitar cria o agendamento (booking_id).
-- Quem recebe os avisos: o profile (cliente com conta) ou a chave do aparelho (sem conta), os mesmos
-- donos de push_subscriptions.

CREATE TYPE "WaitlistStatus" AS ENUM ('WAITING', 'OFFERED', 'ACCEPTED', 'DECLINED', 'EXPIRED', 'LEFT');
CREATE TYPE "WaitlistOfferMode" AS ENUM ('QUEUE', 'FIRST');

CREATE TABLE "waitlist_entries" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "profile_id" UUID,
    "device_key_hash" TEXT,
    "day" DATE NOT NULL,
    "service_id" TEXT NOT NULL,
    "barber_id" TEXT,
    "duration_min" INTEGER NOT NULL,
    "status" "WaitlistStatus" NOT NULL DEFAULT 'WAITING',
    "joined_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "offer_barber_id" TEXT,
    "offer_starts_at" TIMESTAMPTZ,
    "offer_expires_at" TIMESTAMPTZ,
    "offer_mode" "WaitlistOfferMode",
    "booking_id" TEXT,
    "resolved_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "waitlist_entries_owner_check" CHECK ("profile_id" IS NOT NULL OR "device_key_hash" IS NOT NULL),
    CONSTRAINT "waitlist_entries_duration_check" CHECK ("duration_min" > 0),
    CONSTRAINT "waitlist_entries_offer_check" CHECK (
      "status" <> 'OFFERED'
      OR ("offer_barber_id" IS NOT NULL AND "offer_starts_at" IS NOT NULL AND "offer_expires_at" IS NOT NULL AND "offer_mode" IS NOT NULL)
    ),
    CONSTRAINT "waitlist_entries_accepted_check" CHECK ("status" <> 'ACCEPTED' OR "booking_id" IS NOT NULL)
);

-- Um cliente fica uma vez só na lista ativa de cada dia.
CREATE UNIQUE INDEX "waitlist_entries_one_active_per_day" ON "waitlist_entries"("customer_id", "day")
  WHERE "status" IN ('WAITING', 'OFFERED');
CREATE UNIQUE INDEX "waitlist_entries_booking_id_key" ON "waitlist_entries"("booking_id");
CREATE INDEX "waitlist_entries_day_status_joined_at_idx" ON "waitlist_entries"("day", "status", "joined_at");
CREATE INDEX "waitlist_entries_status_offer_expires_at_idx" ON "waitlist_entries"("status", "offer_expires_at");
CREATE INDEX "waitlist_entries_profile_id_idx" ON "waitlist_entries"("profile_id");
CREATE INDEX "waitlist_entries_device_key_hash_idx" ON "waitlist_entries"("device_key_hash");

ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_customer_id_fkey"
  FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_profile_id_fkey"
  FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_service_id_fkey"
  FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_barber_id_fkey"
  FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_offer_barber_id_fkey"
  FOREIGN KEY ("offer_barber_id") REFERENCES "barbers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "waitlist_entries" ADD CONSTRAINT "waitlist_entries_booking_id_fkey"
  FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS: a equipe lê a lista (Agenda); o cliente com conta lê as suas. Sem policy de escrita: entrar,
-- sair, aceitar e recusar só pelo servidor.
ALTER TABLE "waitlist_entries" ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_read ON "waitlist_entries" FOR SELECT TO authenticated USING (app.is_staff());
CREATE POLICY client_own ON "waitlist_entries" FOR SELECT TO authenticated USING ("customer_id" = app.customer_id());
