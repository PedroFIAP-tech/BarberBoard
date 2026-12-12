-- ─── Papéis e policies de RLS (escrita à mão) ────────────────────────────────
-- O app acessa o banco pelo servidor com o Prisma, como dono das tabelas: o dono ignora RLS, e a
-- autorização de verdade fica no servidor (requireRole em toda action e página).
-- Estas policies são a segunda barreira: valem para quem usar a chave publishable direto na API do
-- Supabase (papéis anon e authenticated). Regras:
--   anon          → nada.
--   CLIENT        → só as próprias linhas (perfil, cadastro, agendamentos, comandas, assinatura).
--   BARBER        → lê a barbearia toda; escreve no dia a dia (clientes, agenda, comanda, clube, caixa).
--   OWNER         → tudo.
-- O papel vem da tabela profiles (id = usuário do Supabase Auth).

-- No Supabase os papéis já existem; num Postgres comum (testes), são criados aqui.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END $$;

-- Perfil ligado ao usuário do Supabase Auth (só quando o schema auth existe).
DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    ALTER TABLE "profiles"
      ADD CONSTRAINT "profiles_id_fkey" FOREIGN KEY ("id") REFERENCES auth.users ("id") ON DELETE CASCADE;
  END IF;
END $$;

CREATE SCHEMA IF NOT EXISTS app;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO anon, authenticated;

-- Mesmo cálculo do auth.uid() do Supabase, sem depender do schema auth.
CREATE FUNCTION app.uid() RETURNS uuid
  LANGUAGE sql STABLE
AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
  )::uuid
$$;

-- SECURITY DEFINER: lê profiles como dono (sem RLS), para as policies não entrarem em recursão.
CREATE FUNCTION app.role() RETURNS public."UserRole"
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT "role" FROM "profiles" WHERE "id" = app.uid()
$$;

CREATE FUNCTION app.customer_id() RETURNS text
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT "customer_id" FROM "profiles" WHERE "id" = app.uid() AND "role" = 'CLIENT'
$$;

CREATE FUNCTION app.is_staff() RETURNS boolean
  LANGUAGE sql STABLE SET search_path = public
AS $$
  SELECT coalesce(app.role() IN ('BARBER', 'OWNER'), false)
$$;

CREATE FUNCTION app.is_owner() RETURNS boolean
  LANGUAGE sql STABLE SET search_path = public
AS $$
  SELECT coalesce(app.role() = 'OWNER', false)
$$;

REVOKE ALL ON FUNCTION app.uid(), app.role(), app.customer_id(), app.is_staff(), app.is_owner() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.uid(), app.role(), app.customer_id(), app.is_staff(), app.is_owner() TO anon, authenticated;

-- Equipe (BARBER e OWNER) lê tudo; OWNER escreve tudo.
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'barbers', 'services', 'products', 'payment_fees', 'expense_categories', 'appointments',
    'appointment_items', 'price_rules', 'price_rule_items', 'expenses', 'cash_closings',
    'import_batches', 'pending_confirmations', 'profiles', 'customers', 'shop_settings',
    'working_hours', 'schedule_blocks', 'bookings', 'service_components', 'appointment_payments',
    'plans', 'subscriptions', 'subscription_payments', 'goals', 'recurring_expenses'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY staff_read ON %I FOR SELECT TO authenticated USING (app.is_staff())', t);
    EXECUTE format(
      'CREATE POLICY owner_write ON %I FOR ALL TO authenticated USING (app.is_owner()) WITH CHECK (app.is_owner())', t);
  END LOOP;

  -- BARBER escreve no que é do dia a dia.
  FOREACH t IN ARRAY ARRAY[
    'customers', 'bookings', 'schedule_blocks', 'appointments', 'appointment_items',
    'appointment_payments', 'subscriptions', 'subscription_payments', 'cash_closings'
  ] LOOP
    EXECUTE format(
      'CREATE POLICY barber_write ON %I FOR ALL TO authenticated USING (app.role() = ''BARBER'') WITH CHECK (app.role() = ''BARBER'')', t);
  END LOOP;
END $$;

-- CLIENT: só o que é dele (leitura; o que ele faz passa pelo servidor).
CREATE POLICY client_own ON "profiles" FOR SELECT TO authenticated USING ("id" = app.uid());
CREATE POLICY client_own ON "customers" FOR SELECT TO authenticated USING ("id" = app.customer_id());
CREATE POLICY client_own ON "bookings" FOR SELECT TO authenticated USING ("customer_id" = app.customer_id());
CREATE POLICY client_own ON "appointments" FOR SELECT TO authenticated USING ("customer_id" = app.customer_id());
CREATE POLICY client_own ON "subscriptions" FOR SELECT TO authenticated USING ("customer_id" = app.customer_id());
CREATE POLICY client_own ON "subscription_payments" FOR SELECT TO authenticated USING (
  EXISTS (
    SELECT 1 FROM "subscriptions" s
    WHERE s."id" = "subscription_payments"."subscription_id" AND s."customer_id" = app.customer_id()
  )
);

-- Comprovantes de despesa: bucket privado "receipts" no Supabase Storage.
-- Só roda onde o schema storage existe (Supabase). Equipe lê; OWNER envia e apaga.
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NOT NULL AND to_regclass('storage.objects') IS NOT NULL THEN
    INSERT INTO storage.buckets ("id", "name", "public") VALUES ('receipts', 'receipts', false)
      ON CONFLICT ("id") DO NOTHING;
    EXECUTE $p$
      CREATE POLICY "receipts_staff_read" ON storage.objects FOR SELECT TO authenticated
        USING (bucket_id = 'receipts' AND app.is_staff())
    $p$;
    EXECUTE $p$
      CREATE POLICY "receipts_owner_write" ON storage.objects FOR ALL TO authenticated
        USING (bucket_id = 'receipts' AND app.is_owner())
        WITH CHECK (bucket_id = 'receipts' AND app.is_owner())
    $p$;
  END IF;
END $$;
