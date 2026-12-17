-- Comissão por barbeiro (só quem tem regra: hoje, o Luiz; o Paulo é dono e não tem comissão).
-- commission_rules: % de serviços e de produtos com vigência (a partir do mês valid_from).
-- commissions: comissão congelada por comanda finalizada ou por mensalidade do clube (do barbeiro
-- responsável pelo assinante), PENDENTE até o "Registrar pagamento".
-- commission_payouts: o pagamento, ligado à despesa da categoria Comissão.
-- subscriptions.responsible_barber_id: barbeiro responsável pelo assinante (obrigatório nas novas, pelo servidor).

-- CreateEnum
CREATE TYPE "CommissionKind" AS ENUM ('COMANDA', 'CLUB');

-- CreateEnum
CREATE TYPE "CommissionStatus" AS ENUM ('PENDING', 'PAID');

-- AlterTable
ALTER TABLE "subscriptions" ADD COLUMN     "responsible_barber_id" TEXT;

-- CreateTable
CREATE TABLE "commission_rules" (
    "id" TEXT NOT NULL,
    "barber_id" TEXT NOT NULL,
    "valid_from" DATE NOT NULL,
    "service_bps" INTEGER NOT NULL,
    "product_bps" INTEGER NOT NULL,
    "deduct_product_cost" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commissions" (
    "id" TEXT NOT NULL,
    "barber_id" TEXT NOT NULL,
    "kind" "CommissionKind" NOT NULL,
    "appointment_id" TEXT,
    "subscription_payment_id" TEXT,
    "date" DATE NOT NULL,
    "service_bps" INTEGER NOT NULL,
    "product_bps" INTEGER NOT NULL,
    "service_gross_cents" INTEGER NOT NULL DEFAULT 0,
    "service_net_cents" INTEGER NOT NULL DEFAULT 0,
    "product_gross_cents" INTEGER NOT NULL DEFAULT 0,
    "product_net_cents" INTEGER NOT NULL DEFAULT 0,
    "service_commission_cents" INTEGER NOT NULL DEFAULT 0,
    "product_commission_cents" INTEGER NOT NULL DEFAULT 0,
    "amount_cents" INTEGER NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'PENDING',
    "payout_id" TEXT,
    "paid_at" TIMESTAMPTZ,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "commissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "commission_payouts" (
    "id" TEXT NOT NULL,
    "barber_id" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "amount_cents" INTEGER NOT NULL,
    "paid_at" TIMESTAMPTZ NOT NULL,
    "expense_id" TEXT,
    "request_id" TEXT,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "commission_payouts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "commission_rules_barber_id_valid_from_key" ON "commission_rules"("barber_id", "valid_from");

-- CreateIndex
CREATE UNIQUE INDEX "commissions_appointment_id_key" ON "commissions"("appointment_id");

-- CreateIndex
CREATE UNIQUE INDEX "commissions_subscription_payment_id_key" ON "commissions"("subscription_payment_id");

-- CreateIndex
CREATE INDEX "commissions_barber_id_date_idx" ON "commissions"("barber_id", "date");

-- CreateIndex
CREATE INDEX "commissions_status_date_idx" ON "commissions"("status", "date");

-- CreateIndex
CREATE INDEX "commissions_payout_id_idx" ON "commissions"("payout_id");

-- CreateIndex
CREATE UNIQUE INDEX "commission_payouts_expense_id_key" ON "commission_payouts"("expense_id");

-- CreateIndex
CREATE UNIQUE INDEX "commission_payouts_request_id_key" ON "commission_payouts"("request_id");

-- CreateIndex
CREATE INDEX "commission_payouts_barber_id_month_idx" ON "commission_payouts"("barber_id", "month");

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_responsible_barber_id_fkey" FOREIGN KEY ("responsible_barber_id") REFERENCES "barbers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_appointment_id_fkey" FOREIGN KEY ("appointment_id") REFERENCES "appointments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_subscription_payment_id_fkey" FOREIGN KEY ("subscription_payment_id") REFERENCES "subscription_payments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_payout_id_fkey" FOREIGN KEY ("payout_id") REFERENCES "commission_payouts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_barber_id_fkey" FOREIGN KEY ("barber_id") REFERENCES "barbers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_expense_id_fkey" FOREIGN KEY ("expense_id") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- CHECKs escritas à mão (o Prisma não gera).
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_valid_from_first_day"
  CHECK (EXTRACT(DAY FROM "valid_from") = 1);
ALTER TABLE "commission_rules" ADD CONSTRAINT "commission_rules_bps_range"
  CHECK ("service_bps" BETWEEN 0 AND 10000 AND "product_bps" BETWEEN 0 AND 10000);
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_source_check" CHECK (
  ("kind" = 'COMANDA' AND "appointment_id" IS NOT NULL AND "subscription_payment_id" IS NULL)
  OR ("kind" = 'CLUB' AND "subscription_payment_id" IS NOT NULL AND "appointment_id" IS NULL)
);
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_amount_check" CHECK (
  "amount_cents" = "service_commission_cents" + "product_commission_cents"
  AND "service_commission_cents" >= 0 AND "product_commission_cents" >= 0
);
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_paid_check" CHECK (
  ("status" = 'PENDING' AND "payout_id" IS NULL AND "paid_at" IS NULL)
  OR ("status" = 'PAID' AND "payout_id" IS NOT NULL AND "paid_at" IS NOT NULL)
);
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_month_first_day"
  CHECK (EXTRACT(DAY FROM "month") = 1);
ALTER TABLE "commission_payouts" ADD CONSTRAINT "commission_payouts_amount_positive" CHECK ("amount_cents" > 0);

-- RLS: dono e administrador leem e gravam tudo; o barbeiro lê só as SUAS regras, comissões e pagamentos
-- (comissão é assunto de cada um). Gravar, na prática, só pelo servidor (Prisma, dono das tabelas).
ALTER TABLE "commission_rules" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commissions" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "commission_payouts" ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['commission_rules', 'commissions', 'commission_payouts'] LOOP
    EXECUTE format('CREATE POLICY owner_write ON %I FOR ALL TO authenticated USING (app.is_owner()) WITH CHECK (app.is_owner())', t);
    EXECUTE format(
      'CREATE POLICY own_read ON %I FOR SELECT TO authenticated USING (app.is_staff() AND "barber_id" = (SELECT p."barber_id" FROM "profiles" p WHERE p."id" = app.uid()))',
      t);
  END LOOP;
END $$;
