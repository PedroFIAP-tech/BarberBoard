-- Papel ADMIN: administrador do sistema, sem barbeiro (o dev). Mesmos acessos do OWNER, mas nunca
-- aparece como barbeiro. O valor novo do enum só pode ser usado depois do commit: as funções de RLS
-- que o reconhecem ficam na migration seguinte.
ALTER TYPE "UserRole" ADD VALUE 'ADMIN';
