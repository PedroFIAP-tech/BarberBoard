-- Origem "Encaixe" do agendamento: gravada pelo "Encaixe agora" (comanda aberta na hora).
-- O valor novo só pode ser usado depois do commit: o preenchimento fica na migration seguinte.
ALTER TYPE "BookingOrigin" ADD VALUE 'WALK_IN';
