-- Preenchimento único dos agendamentos antigos: o "Encaixe agora" gravava origin BARBER com o
-- horário igual ao da criação (criado na hora ou depois do início). Daqui em diante, só o campo vale.
UPDATE "bookings" SET "origin" = 'WALK_IN' WHERE "origin" = 'BARBER' AND "created_at" >= "starts_at";
