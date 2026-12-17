-- Meta geral: a meta principal do mês vira UMA meta de faturamento total por barbeiro (goals.total_cents)
-- e da Unidade (unit_goals; sem linha = soma das metas dos barbeiros). As metas por tipo (serviço, extra,
-- produto) ficam opcionais (0 = sem meta do tipo).

-- Nullable primeiro, preenche com a soma dos tipos (as metas que já existem continuam iguais) e só então NOT NULL.
ALTER TABLE "goals" ADD COLUMN "total_cents" INTEGER;
UPDATE "goals" SET "total_cents" = "service_cents" + "extra_cents" + "product_cents";
ALTER TABLE "goals" ALTER COLUMN "total_cents" SET NOT NULL;
ALTER TABLE "goals"
  ALTER COLUMN "service_cents" SET DEFAULT 0,
  ALTER COLUMN "extra_cents" SET DEFAULT 0,
  ALTER COLUMN "product_cents" SET DEFAULT 0;
ALTER TABLE "goals" ADD CONSTRAINT "goals_total_cents_check" CHECK ("total_cents" >= 0);

CREATE TABLE "unit_goals" (
    "id" TEXT NOT NULL,
    "month" DATE NOT NULL,
    "total_cents" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ NOT NULL,

    CONSTRAINT "unit_goals_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "unit_goals_month_key" ON "unit_goals"("month");

ALTER TABLE "unit_goals" ADD CONSTRAINT "unit_goals_month_first_day" CHECK (EXTRACT(DAY FROM "month") = 1);
ALTER TABLE "unit_goals" ADD CONSTRAINT "unit_goals_total_cents_check" CHECK ("total_cents" >= 0);

-- RLS: como as metas dos barbeiros (a equipe lê; só dono e administrador gravam).
ALTER TABLE "unit_goals" ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_read ON "unit_goals" FOR SELECT TO authenticated USING (app.is_staff());
CREATE POLICY owner_write ON "unit_goals" FOR ALL TO authenticated USING (app.is_owner()) WITH CHECK (app.is_owner());
