-- Lista de espera de exemplo para os prints (só no banco descartável, depois do full-day.sql):
-- 1º com a vez (o horário livre do Luiz, prazo de 25 min), 2º o cliente do DevAuth, 3º aguardando.
-- psql -v day=aaaa-mm-dd -v now=<instante do relógio fixo>.
WITH luiz AS (
  SELECT b.id, min(w.start_min) AS start_min
    FROM barbers b JOIN working_hours w ON w.barber_id = b.id AND w.weekday = extract(dow FROM DATE :'day')
   WHERE b.name = 'Luiz' GROUP BY b.id
), corte AS (SELECT id FROM services WHERE name = 'Corte'),
   cliente AS (SELECT customer_id AS id FROM profiles WHERE id = '00000000-0000-4000-8000-000000000003'),
   outros AS (SELECT id, row_number() OVER (ORDER BY name) AS n FROM customers WHERE id NOT IN (SELECT id FROM cliente))
INSERT INTO waitlist_entries (id, customer_id, profile_id, device_key_hash, day, service_id, barber_id, duration_min, status, joined_at,
                              offer_barber_id, offer_starts_at, offer_expires_at, offer_mode, updated_at)
SELECT 'print-1', (SELECT id FROM outros WHERE n = 2), NULL::uuid, repeat('a', 64), DATE :'day', corte.id, NULL::text, 45, 'OFFERED'::"WaitlistStatus",
       TIMESTAMPTZ :'now' - interval '2 hours', luiz.id,
       (DATE :'day' + make_interval(mins => luiz.start_min)) AT TIME ZONE 'America/Sao_Paulo',
       TIMESTAMPTZ :'now' + interval '25 minutes', 'QUEUE'::"WaitlistOfferMode", now()
  FROM luiz, corte
UNION ALL
SELECT 'print-2', cliente.id, '00000000-0000-4000-8000-000000000003'::uuid, NULL, DATE :'day', corte.id, NULL, 45, 'WAITING',
       TIMESTAMPTZ :'now' - interval '1 hour', NULL, NULL, NULL, NULL, now()
  FROM cliente, corte
UNION ALL
SELECT 'print-3', (SELECT id FROM outros WHERE n = 3), NULL, repeat('b', 64), DATE :'day', corte.id, (SELECT id FROM luiz), 45, 'WAITING',
       TIMESTAMPTZ :'now' - interval '30 minutes', NULL, NULL, NULL, NULL, now()
  FROM corte;

-- Nos prints o dia fica sem nenhuma vaga (o Agendar mostra a lista de espera em vez dos horários).
INSERT INTO bookings (id, customer_id, barber_id, service_id, starts_at, ends_at, price_cents, duration_min, status, origin, updated_at)
SELECT 'print-vaga', (SELECT id FROM customers ORDER BY name LIMIT 1), b.id, (SELECT id FROM services WHERE name = 'Corte'),
       (DATE :'day' + make_interval(mins => min(w.start_min))) AT TIME ZONE 'America/Sao_Paulo',
       (DATE :'day' + make_interval(mins => min(w.start_min) + 45)) AT TIME ZONE 'America/Sao_Paulo',
       5000, 45, 'SCHEDULED', 'BARBER', now()
  FROM barbers b JOIN working_hours w ON w.barber_id = b.id AND w.weekday = extract(dow FROM DATE :'day')
 WHERE b.name = 'Luiz' GROUP BY b.id;
