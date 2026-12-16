-- Notificações da equipe: uma linha por destinatário (profile) quando o cliente agenda, remarca ou
-- cancela pelo app. Gravadas pelo servidor, na mesma transação do agendamento.

CREATE TYPE "NotificationKind" AS ENUM ('BOOKED', 'RESCHEDULED', 'CANCELLED');

CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "profile_id" UUID NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "booking_id" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "read_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "notifications_profile_id_created_at_idx" ON "notifications"("profile_id", "created_at");
CREATE INDEX "notifications_booking_id_idx" ON "notifications"("booking_id");

ALTER TABLE "notifications" ADD CONSTRAINT "notifications_profile_id_fkey"
  FOREIGN KEY ("profile_id") REFERENCES "profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_booking_id_fkey"
  FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RLS: cada um da equipe só lê as suas (nem o dono lê as dos outros). Sem policy de escrita: gravar e
-- marcar como lida só pelo servidor.
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
CREATE POLICY own_read ON "notifications" FOR SELECT TO authenticated
  USING ("profile_id" = app.uid() AND app.is_staff());
