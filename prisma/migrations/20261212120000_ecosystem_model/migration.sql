-- Fase ecossistema: o BarberBoard vira o app da barbearia (agenda, comanda, clube, metas).
-- Parte gerada pelo Prisma (migrate diff) + parte escrita à mão no fim (CHECK, EXCLUDE, trigger,
-- backfill e RLS das tabelas novas).

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('CLIENT', 'BARBER', 'OWNER');

-- CreateEnum
CREATE TYPE "CustomerOrigin" AS ENUM ('BOOKING', 'ACCOUNT', 'BARBER');

-- CreateEnum
CREATE TYPE "ScheduleBlockKind" AS ENUM ('TIME_OFF', 'BLOCK');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('SCHEDULED', 'IN_PROGRESS', 'DONE', 'NO_SHOW', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BookingOrigin" AS ENUM ('CLIENT_APP', 'BARBER');

-- CreateEnum
CREATE TYPE "ComandaStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('ACTIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ExpenseCategoryKind" AS ENUM ('GENERAL', 'COMMISSION');

-- AlterEnum
ALTER TYPE "ServiceCategory" ADD VALUE 'COMBO';

-- DropIndex
DROP INDEX "payment_fees_method_key";

-- AlterTable
ALTER TABLE "appointments" ADD COLUMN     "booking_id" TEXT,
ADD COLUMN     "closed_at" TIMESTAMPTZ,
ADD COLUMN     "customer_id" TEXT,
ADD COLUMN     "discount_cents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "menu_service_id" TEXT,
ADD COLUMN     "opened_at" TIMESTAMPTZ,
ADD COLUMN     "status" "ComandaStatus" NOT NULL DEFAULT 'CLOSED',
ADD COLUMN     "subscription_id" TEXT;

-- AlterTable
ALTER TABLE "cash_closings" ADD COLUMN     "cash_expenses_cents" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "expense_categories" ADD COLUMN     "kind" "ExpenseCategoryKind" NOT NULL DEFAULT 'GENERAL';

-- AlterTable
ALTER TABLE "expenses" ADD COLUMN     "payment_method" "PaymentMethod",
ADD COLUMN     "receipt_path" TEXT,
ADD COLUMN     "recurring_expense_id" TEXT;

-- AlterTable
ALTER TABLE "payment_fees" ADD COLUMN     "installments" INTEGER NOT NULL DEFAULT 1;

-- CreateTable
CREATE TABLE "appointment_payments" (
    "id" TEXT NOT NULL,
    "appointment_id" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "installments" INTEGER NOT NULL DEFAULT 1,
    "amount_cents" INTEGER NOT NULL,
    "fee_bps" INTEGER NOT NULL,
    "fee_cents" INTEGER NOT NULL,
    "net_cents" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "appointment_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "profiles" (
    "id" UUID NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'CLIENT',
    "barber_id" TEXT,
    "customer_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "whatsapp" TEXT,
    "email" TEXT,
    "origin" "CustomerOrigin" NOT NULL DEFAULT 'BOOKING',
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shop_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL DEFAULT 'Barbearia PH',
    "address" TEXT,
    "slot_interval_min" INTEGER NOT NULL DEFAULT 15,
    "booking_horizon_days" INTEGER NOT NULL DEFAULT 30,
    "accepts_installments" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "shop_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "working_hours" (
    "id" TEXT NOT NULL,
    "barber_id" TEXT NOT NULL,
    "weekday" INTEGER NOT NULL,
    "start_min" INTEGER NOT NULL,
    "end_min" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "working_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedule_blocks" (
    "id" TEXT NOT NULL,
    "barber_id" TEXT,
    "kind" "ScheduleBlockKind" NOT NULL,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "ends_at" TIMESTAMPTZ NOT NULL,
    "reason" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "schedule_blocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "barber_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "starts_at" TIMESTAMPTZ NOT NULL,
    "ends_at" TIMESTAMPTZ NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'SCHEDULED',
    "origin" "BookingOrigin" NOT NULL,
    "remind_me" BOOLEAN NOT NULL DEFAULT false,
    "access_token_hash" TEXT,
    "request_id" TEXT,
    "cancelled_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_components" (
    "id" TEXT NOT NULL,
    "combo_id" TEXT NOT NULL,
    "service_id" TEXT NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "service_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "plans" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "price_cents" INTEGER NOT NULL,
    "cuts_per_cycle" INTEGER NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" TEXT NOT NULL,
    "customer_id" TEXT NOT NULL,
    "plan_id" TEXT NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "cycle_start" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "cancelled_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription_payments" (
    "id" TEXT NOT NULL,
    "subscription_id" TEXT NOT NULL,
    "paid_at" TIMESTAMPTZ NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "installments" INTEGER NOT NULL DEFAULT 1,
    "amount_cents" INTEGER NOT NULL,
    "fee_bps" INTEGER NOT NULL,
    "fee_cents" INTEGER NOT NULL,
    "net_cents" INTEGER NOT NULL,
    "cycle_start" DATE NOT NULL,
    "cycle_end" DATE NOT NULL,
    "request_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "goals" (
    "id" TEXT NOT NULL,
    "barber_id" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "service_cents" INTEGER NOT NULL,
    "extra_cents" INTEGER NOT NULL,
    "product_cents" INTEGER NOT NULL,
    "work_days_override" INTEGER,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "goals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "recurring_expenses" (
    "id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "day_of_month" INTEGER NOT NULL,
    "payment_method" "PaymentMethod",
    "description" TEXT,
    "barber_id" TEXT,
    "starts_on" DATE NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "recurring_expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "appointment_payments_appointment_id_idx" ON "appointment_payments"("appointment_id");

-- CreateIndex
CREATE UNIQUE INDEX "profiles_barber_id_key" ON "profiles"("barber_id");

-- CreateIndex
CREATE UNIQUE INDEX "profiles_customer_id_key" ON "profiles"("customer_id");

-- CreateIndex
CREATE UNIQUE INDEX "customers_whatsapp_key" ON "customers"("whatsapp");

-- CreateIndex
CREATE INDEX "customers_name_idx" ON "customers"("name");

-- CreateIndex
CREATE INDEX "working_hours_barber_id_weekday_idx" ON "working_hours"("barber_id", "weekday");

-- CreateIndex
CREATE INDEX "schedule_blocks_starts_at_idx" ON "schedule_blocks"("starts_at");

-- CreateIndex
CREATE INDEX "schedule_blocks_barber_id_starts_at_idx" ON "schedule_blocks"("barber_id", "starts_at");

-- CreateIndex
CREATE UNIQUE INDEX "bookings_request_id_key" ON "bookings"("request_id");

-- CreateIndex
CREATE INDEX "bookings_barber_id_starts_at_idx" ON "bookings"("barber_id", "starts_at");

-- CreateIndex
CREATE INDEX "bookings_customer_id_starts_at_idx" ON "bookings"("customer_id", "starts_at");

-- CreateIndex
CREATE INDEX "bookings_status_starts_at_idx" ON "bookings"("status", "starts_at");

-- CreateIndex
CREATE INDEX "bookings_access_token_hash_idx" ON "bookings"("access_token_hash");

-- CreateIndex
CREATE UNIQUE INDEX "service_components_combo_id_service_id_key" ON "service_components"("combo_id", "service_id");

-- CreateIndex
CREATE INDEX "subscriptions_customer_id_idx" ON "subscriptions"("customer_id");

-- CreateIndex
CREATE INDEX "subscriptions_status_due_date_idx" ON "subscriptions"("status", "due_date");

-- CreateIndex
CREATE UNIQUE INDEX "subscription_payments_request_id_key" ON "subscription_payments"("request_id");

-- CreateIndex
CREATE INDEX "subscription_payments_paid_at_idx" ON "subscription_payments"("paid_at");

-- CreateIndex
CREATE INDEX "subscription_payments_subscription_id_idx" ON "subscription_payments"("subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "goals_barber_id_month_key" ON "goals"("barber_id", "month");

-- CreateIndex
CREATE UNIQUE INDEX "appointments_booking_id_key" ON "appointments"("booking_id");

-- CreateIndex
CREATE INDEX "appointments_customer_id_performed_at_idx" ON "appointments"("customer_id", "performed_at");

-- CreateIndex
CREATE INDEX "appointments_subscription_id_idx" ON "appointments"("subscription_id");

-- CreateIndex
CREATE INDEX "appointments_status_performed_at_idx" ON "appointments"("status", "performed_at");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_recurring_expense_id_date_key" ON "expenses"("recurring_expense_id", "date");

-- CreateIndex
CREATE UNIQUE INDEX "payment_fees_method_installments_key" ON "payment_fees"("method", "installments");

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "bookings"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_menu_service_id_fkey" FOREIGN KEY ("menu_service_id") REFERENCES "services"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointment_payments" ADD CONSTRAINT "appointment_payments_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recurring_expense_id_fkey" FOREIGN KEY ("recurring_expense_id") REFERENCES "recurring_expenses"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "working_hours" ADD CONSTRAINT "working_hours_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "schedule_blocks" ADD CONSTRAINT "schedule_blocks_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_components" ADD CONSTRAINT "service_components_combo_id_fkey" FOREIGN KEY ("combo_id") REFERENCES "services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_components" ADD CONSTRAINT "service_components_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "goals" ADD CONSTRAINT "goals_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- ─── Adicionado manualmente (o Prisma não gera CHECK, EXCLUDE, índice parcial nem trigger) ───────

-- btree_gist: permite "barber_id WITH =" junto do intervalo numa EXCLUDE constraint.
-- No Supabase as extensões ficam no schema "extensions"; num Postgres comum, no padrão.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'extensions') THEN
    CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
  ELSE
    CREATE EXTENSION IF NOT EXISTS btree_gist;
  END IF;
END $$;

-- Agenda: dois agendamentos ativos do mesmo barbeiro nunca se sobrepõem.
ALTER TABLE "bookings"
  ADD CONSTRAINT "bookings_valid" CHECK ("ends_at" > "starts_at" AND "duration_min" > 0 AND "price_cents" >= 0),
  ADD CONSTRAINT "bookings_no_overlap" EXCLUDE USING gist (
    "barber_id" WITH =,
    tstzrange("starts_at", "ends_at") WITH &&
  ) WHERE ("status" IN ('SCHEDULED', 'IN_PROGRESS', 'DONE'));

ALTER TABLE "working_hours"
  ADD CONSTRAINT "working_hours_valid" CHECK (
    "weekday" BETWEEN 0 AND 6 AND "start_min" >= 0 AND "end_min" <= 1440 AND "start_min" < "end_min"
  ),
  ADD CONSTRAINT "working_hours_no_overlap" EXCLUDE USING gist (
    "barber_id" WITH =,
    "weekday" WITH =,
    int4range("start_min", "end_min") WITH &&
  );

ALTER TABLE "schedule_blocks" ADD CONSTRAINT "schedule_blocks_valid" CHECK ("ends_at" > "starts_at");

-- Comanda e pagamentos
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_discount_valid" CHECK ("discount_cents" >= 0);

ALTER TABLE "appointment_payments" ADD CONSTRAINT "appointment_payments_valid" CHECK (
  "amount_cents" > 0 AND "fee_bps" >= 0 AND "fee_cents" >= 0
  AND "installments" BETWEEN 1 AND 12 AND ("installments" = 1 OR "method" = 'CREDIT')
);

ALTER TABLE "payment_fees" ADD CONSTRAINT "payment_fees_valid" CHECK (
  "fee_bps" >= 0 AND "installments" BETWEEN 1 AND 12 AND ("installments" = 1 OR "method" = 'CREDIT')
);

ALTER TABLE "service_components" ADD CONSTRAINT "service_components_valid" CHECK (
  "combo_id" <> "service_id" AND "price_cents" >= 0
);

-- Clientes: WhatsApp sempre normalizado em E.164 (+5511987654321).
ALTER TABLE "customers" ADD CONSTRAINT "customers_whatsapp_e164" CHECK (
  "whatsapp" IS NULL OR "whatsapp" ~ '^\+[1-9][0-9]{7,14}$'
);

-- Clube
ALTER TABLE "plans" ADD CONSTRAINT "plans_valid" CHECK ("price_cents" >= 0 AND "cuts_per_cycle" > 0);
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_valid" CHECK ("due_date" > "cycle_start");
CREATE UNIQUE INDEX "subscriptions_one_active_per_customer" ON "subscriptions" ("customer_id") WHERE "status" = 'ACTIVE';
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_valid" CHECK (
  "amount_cents" > 0 AND "fee_bps" >= 0 AND "fee_cents" >= 0 AND "cycle_end" > "cycle_start"
  AND "installments" BETWEEN 1 AND 12 AND ("installments" = 1 OR "method" = 'CREDIT')
);

-- Metas e despesas
ALTER TABLE "goals" ADD CONSTRAINT "goals_valid" CHECK (
  EXTRACT(DAY FROM "month") = 1
  AND "service_cents" >= 0 AND "extra_cents" >= 0 AND "product_cents" >= 0
  AND ("work_days_override" IS NULL OR "work_days_override" BETWEEN 1 AND 31)
);
ALTER TABLE "recurring_expenses" ADD CONSTRAINT "recurring_expenses_valid" CHECK (
  "amount_cents" > 0 AND "day_of_month" BETWEEN 1 AND 31
);

-- Configuração: uma linha só.
ALTER TABLE "shop_settings" ADD CONSTRAINT "shop_settings_single_row" CHECK (
  "id" = 1 AND "slot_interval_min" IN (5, 10, 15, 20, 30, 60) AND "booking_horizon_days" BETWEEN 1 AND 365
);
INSERT INTO "shop_settings" ("id", "updated_at") VALUES (1, now()) ON CONFLICT ("id") DO NOTHING;

-- Despesa de comissão precisa de barbeiro. A categoria "Comissão" que já existe vira COMMISSION.
UPDATE "expense_categories" SET "kind" = 'COMMISSION' WHERE lower("name") IN ('comissão', 'comissao');

CREATE FUNCTION "commission_needs_barber"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = public
AS $$
BEGIN
  IF NEW."barber_id" IS NULL AND EXISTS (
    SELECT 1 FROM "expense_categories" c WHERE c."id" = NEW."category_id" AND c."kind" = 'COMMISSION'
  ) THEN
    RAISE EXCEPTION 'Despesa de comissão precisa de barbeiro' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "expenses_commission_needs_barber"
  BEFORE INSERT OR UPDATE OF "category_id", "barber_id" ON "expenses"
  FOR EACH ROW EXECUTE FUNCTION "commission_needs_barber"();
CREATE TRIGGER "recurring_expenses_commission_needs_barber"
  BEFORE INSERT OR UPDATE OF "category_id", "barber_id" ON "recurring_expenses"
  FOR EACH ROW EXECUTE FUNCTION "commission_needs_barber"();

-- Backfill: toda visita que já existe vira comanda fechada, com 1 pagamento (a forma que ela tinha).
-- Visita de total 0 (cortesia) e visita de clube não têm pagamento.
UPDATE "appointments" SET "opened_at" = "performed_at", "closed_at" = "performed_at" WHERE "closed_at" IS NULL;

INSERT INTO "appointment_payments"
  ("id", "appointment_id", "method", "installments", "amount_cents", "fee_bps", "fee_cents", "net_cents", "created_at", "updated_at")
SELECT gen_random_uuid()::text, a."id", a."payment_method", 1, a."total_cents", a."fee_bps", a."fee_cents", a."net_cents", now(), now()
FROM "appointments" a
WHERE a."total_cents" > 0 AND NOT a."subscription_visit";

-- RLS em todas as tabelas novas (as policies por papel vêm na migration seguinte).
ALTER TABLE "profiles" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customers" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "shop_settings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "working_hours" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "schedule_blocks" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "bookings" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "service_components" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "appointment_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "plans" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscriptions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription_payments" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "goals" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "recurring_expenses" ENABLE ROW LEVEL SECURITY;
