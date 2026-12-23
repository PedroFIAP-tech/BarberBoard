-- Dia lotado para o e2e e os prints da lista de espera (só no banco descartável do screenshots.sh).
-- psql -v day=aaaa-mm-dd: tira os agendamentos sem comanda desse dia e ocupa todas as faixas de trabalho
-- de todos os barbeiros, deixando livre só os primeiros 45 min (um Corte) da primeira faixa do Luiz.
DELETE FROM bookings b
 WHERE (b.starts_at AT TIME ZONE 'America/Sao_Paulo')::date = DATE :'day'
   AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.booking_id = b.id);

WITH ranges AS (
  SELECT w.id, w.barber_id, w.start_min, w.end_min, b.name,
         w.start_min = min(w.start_min) OVER (PARTITION BY w.barber_id) AS first_range
    FROM working_hours w JOIN barbers b ON b.id = w.barber_id AND b.active
   WHERE w.weekday = extract(dow FROM DATE :'day')
), slots AS (
  SELECT id, barber_id, start_min + CASE WHEN name = 'Luiz' AND first_range THEN 45 ELSE 0 END AS start_min, end_min FROM ranges
)
INSERT INTO bookings (id, customer_id, barber_id, service_id, starts_at, ends_at, price_cents, duration_min, status, origin, updated_at)
SELECT 'lotado-' || s.id,
       (SELECT id FROM customers ORDER BY name LIMIT 1),
       s.barber_id,
       (SELECT id FROM services WHERE name = 'Corte'),
       (DATE :'day' + make_interval(mins => s.start_min)) AT TIME ZONE 'America/Sao_Paulo',
       (DATE :'day' + make_interval(mins => s.end_min)) AT TIME ZONE 'America/Sao_Paulo',
       5000, s.end_min - s.start_min, 'SCHEDULED', 'BARBER', now()
  FROM slots s
 WHERE s.end_min > s.start_min;
