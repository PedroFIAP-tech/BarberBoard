-- Dados de contato da barbearia (tela Barbearia do cliente) e snapshot dos dias de trabalho das metas.
-- Só colunas novas em tabelas que já têm RLS (shop_settings e goals); nenhuma tabela nova.

-- WhatsApp só com dígitos e DDI (ex.: 5511943266755); Instagram sem o "@".
ALTER TABLE "shop_settings"
  ADD COLUMN "whatsapp" TEXT,
  ADD COLUMN "instagram" TEXT,
  ADD CONSTRAINT "shop_settings_whatsapp_digits" CHECK ("whatsapp" IS NULL OR "whatsapp" ~ '^[0-9]{12,13}$'),
  ADD CONSTRAINT "shop_settings_instagram_handle" CHECK ("instagram" IS NULL OR "instagram" ~ '^[A-Za-z0-9._]{1,30}$');

-- Dias de trabalho do mês congelados quando o mês fecha: o do barbeiro e o da Unidade (o mesmo valor
-- em todas as metas do mês). Mês fechado nunca recalcula pelos Horários atuais.
ALTER TABLE "goals"
  ADD COLUMN "work_days_snapshot" INTEGER,
  ADD COLUMN "unit_work_days_snapshot" INTEGER,
  ADD CONSTRAINT "goals_work_days_snapshot_range" CHECK ("work_days_snapshot" IS NULL OR "work_days_snapshot" BETWEEN 0 AND 31),
  ADD CONSTRAINT "goals_unit_work_days_snapshot_range" CHECK ("unit_work_days_snapshot" IS NULL OR "unit_work_days_snapshot" BETWEEN 0 AND 31);

-- Contato público da barbearia (passado pelo dono). Só preenche o que ainda está vazio; depois se
-- edita em Mais → Horários de atendimento.
UPDATE "shop_settings"
SET "whatsapp" = COALESCE("whatsapp", '5511943266755'),
    "instagram" = COALESCE("instagram", 'barbeariaph.itap'),
    "address" = COALESCE("address", 'Rua Utinga, 30 – Jardim Paraíso, Itapecerica da Serra/SP')
WHERE "id" = 1;
