// Papel de uma conta (pnpm set-role): só para quem JÁ fez login (tem perfil em profiles, ligado a
// auth.users pelo id). Procura pelo e-mail da conta no Supabase Auth, mostra o antes e o depois e só
// grava depois da confirmação. BARBER e OWNER ligam a conta a um barbeiro (Paulo ou Luiz); CLIENT e
// ADMIN (administrador do sistema, sem barbeiro) desligam do barbeiro, o que o deixa livre para a
// conta de verdade dele. É a única forma de mudar papel fora do banco: o login nunca rebaixa ninguém.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

export const ROLES = ["OWNER", "BARBER", "ADMIN", "CLIENT"] as const;
export type Role = (typeof ROLES)[number];

export class SetRoleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SetRoleError";
  }
}

export type SetRoleInput = { email: string; role: string; barberName?: string | null };

export type SetRolePlan = {
  profileId: string;
  email: string;
  from: { role: Role; barberName: string | null };
  to: { role: Role; barberId: string | null; barberName: string | null };
  /** Nada muda (mesmo papel e mesmo barbeiro). */
  unchanged: boolean;
  warnings: string[];
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Valida e planeja (só leitura). Erros com mensagem pronta para o terminal. */
export async function planSetRole(db: Db, input: SetRoleInput): Promise<SetRolePlan> {
  const email = input.email.trim().toLowerCase();
  if (!EMAIL.test(email)) throw new SetRoleError(`E-mail inválido: "${input.email}".`);
  const role = input.role.trim().toUpperCase();
  if (!(ROLES as readonly string[]).includes(role)) throw new SetRoleError(`Papel inválido: "${input.role}". Use OWNER, BARBER, ADMIN ou CLIENT.`);
  const newRole = role as Role;
  const barberName = input.barberName?.trim() || null;

  let users: { id: string }[];
  try {
    users = await db.$queryRaw<{ id: string }[]>`SELECT id::text AS id FROM auth.users WHERE lower(email) = ${email}`;
  } catch {
    throw new SetRoleError("Este banco não tem o Supabase Auth (auth.users): o set-role é para o banco do Supabase.");
  }
  if (users.length === 0) throw new SetRoleError(`Ninguém entrou com ${email} ainda. Peça para a pessoa entrar uma vez no app (Google) e rode de novo.`);
  if (users.length > 1) throw new SetRoleError(`Mais de uma conta com ${email}: resolva no painel do Supabase.`);

  const profile = await db.profile.findUnique({ where: { id: users[0].id }, include: { barber: { select: { name: true } } } });
  if (!profile) throw new SetRoleError(`A conta ${email} existe, mas ainda não tem perfil no app: peça para entrar uma vez no app e rode de novo.`);

  let barberId: string | null = null;
  let toBarberName: string | null = null;
  const warnings: string[] = [];
  if (newRole === "CLIENT" || newRole === "ADMIN") {
    if (barberName) throw new SetRoleError(`${newRole} não leva barbeiro: rode sem o nome.`);
    if (newRole === "CLIENT" && profile.role !== "CLIENT") warnings.push(`Rebaixa ${email} de ${profile.role} para CLIENT: a pessoa perde o acesso à área da barbearia.`);
    if (profile.barber) {
      warnings.push(
        `Desfaz o vínculo de ${email} com o barbeiro ${profile.barber.name}. Depois ligue a conta de verdade dele com: pnpm set-role <email> ${profile.role === "BARBER" ? "BARBER" : "OWNER"} ${profile.barber.name}.`,
      );
    }
  } else {
    if (!barberName) throw new SetRoleError(`${newRole} precisa do barbeiro: Paulo ou Luiz.`);
    const barber = await db.barber.findFirst({ where: { name: { equals: barberName, mode: "insensitive" } }, include: { profile: { select: { id: true } } } });
    if (!barber) throw new SetRoleError(`Barbeiro "${barberName}" não encontrado. Rode antes o pnpm setup:producao.`);
    if (!barber.active) throw new SetRoleError(`O barbeiro ${barber.name} está desativado.`);
    if (barber.profile && barber.profile.id !== profile.id) throw new SetRoleError(`O barbeiro ${barber.name} já está ligado a outra conta. Mude a outra conta primeiro.`);
    barberId = barber.id;
    toBarberName = barber.name;
    if ((profile.role === "OWNER" || profile.role === "ADMIN") && newRole === "BARBER") {
      warnings.push(`Rebaixa ${email} de ${profile.role} para BARBER: perde Despesas, Catálogo, Taxas, Clube, Horários e Exportar.`);
    }
  }

  return {
    profileId: profile.id,
    email,
    from: { role: profile.role as Role, barberName: profile.barber?.name ?? null },
    to: { role: newRole, barberId, barberName: toBarberName },
    unchanged: profile.role === newRole && profile.barberId === barberId,
    warnings,
  };
}

/** Grava o plano numa transação, conferindo de novo (outra pessoa pode ter mudado no meio). */
export async function applySetRole(db: PrismaClient, input: SetRoleInput): Promise<SetRolePlan> {
  return db.$transaction(async (tx) => {
    const plan = await planSetRole(tx, input);
    if (!plan.unchanged) await tx.profile.update({ where: { id: plan.profileId }, data: { role: plan.to.role, barberId: plan.to.barberId } });
    return plan;
  });
}
