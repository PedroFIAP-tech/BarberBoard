-- Imitação mínima dos schemas do Supabase que as migrations usam quando existem (auth.users e
-- storage.buckets/objects): assim os testes de banco (local e CI) passam pelo mesmo caminho da migration
-- que o Supabase. Só para bancos de TESTE; o Supabase de verdade já tem esses schemas.
CREATE SCHEMA auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, phone text);
CREATE SCHEMA storage;
CREATE TABLE storage.buckets (id text PRIMARY KEY, name text NOT NULL, public boolean NOT NULL DEFAULT false);
CREATE TABLE storage.objects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bucket_id text REFERENCES storage.buckets (id),
  name text NOT NULL
);
ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
