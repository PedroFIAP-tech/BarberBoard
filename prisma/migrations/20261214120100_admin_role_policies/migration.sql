-- RLS: ADMIN é equipe e tem os acessos do dono. As policies (owner_write, bucket "receipts") usam
-- app.is_staff()/app.is_owner(), então basta trocar o corpo das funções; nenhuma policy é recriada.
CREATE OR REPLACE FUNCTION app.is_staff() RETURNS boolean
  LANGUAGE sql STABLE SET search_path = public
AS $$
  SELECT coalesce(app.role() IN ('BARBER', 'OWNER', 'ADMIN'), false)
$$;

CREATE OR REPLACE FUNCTION app.is_owner() RETURNS boolean
  LANGUAGE sql STABLE SET search_path = public
AS $$
  SELECT coalesce(app.role() IN ('OWNER', 'ADMIN'), false)
$$;
