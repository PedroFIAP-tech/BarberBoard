// Depois do login no Supabase (Google ou código por telefone): garante o Profile do usuário e,
// para cliente, o Customer ligado a ele.
//
// - Barbeiro e dono já têm Profile com o papel certo (criado pela barbearia): nada muda, nunca
//   rebaixa papel nem liga a um cliente.
// - Telefone verificado (E.164): reaproveita o Customer do mesmo WhatsApp (ex.: quem já agendou sem
//   cadastro), se ele ainda não for de outra conta; senão cria um (origin ACCOUNT).
// - Google: cria um Customer com o nome do Google e WhatsApp vazio (o cliente informa em /conta).

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { normalizeWhatsApp } from "@/domain/phone";
import { isStaffRole } from "@/domain/roles";
import type { Role } from "./session";

export type LinkProfileInput = {
  /** auth.users.id */
  userId: string;
  /** Telefone verificado pelo Supabase ("5511987654321" ou "+5511987654321"); só no login por código. */
  phone?: string | null;
  /** Nome do provedor (Google: full_name/name). */
  name?: string | null;
  email?: string | null;
};

export type LinkedProfile = { role: Role; barberId: string | null; customerId: string | null; created: boolean };

/** Nome usado quando o login não traz nome (código por telefone): o cliente troca em /conta. */
export const DEFAULT_CUSTOMER_NAME = "Cliente";

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/** "5511987654321" (como o Supabase guarda) ou "+55..." → E.164 do Brasil; outro país → null. */
export function verifiedPhoneE164(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const digits = phone.trim();
  return normalizeWhatsApp(digits.startsWith("+") ? digits : `+${digits}`);
}

function cleanName(name: string | null | undefined): string {
  const fromName = (name ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  if (fromName.length >= 2) return fromName;
  return DEFAULT_CUSTOMER_NAME;
}

const cleanEmail = (email: string | null | undefined) => (email && email.length <= 254 && email.includes("@") ? email.trim().toLowerCase() : null);

export async function linkProfile(db: PrismaClient, input: LinkProfileInput, attempt = 0): Promise<LinkedProfile> {
  const phone = verifiedPhoneE164(input.phone);
  const email = cleanEmail(input.email);
  try {
    return await db.$transaction(async (tx) => {
      const profile = await tx.profile.findUnique({
        where: { id: input.userId },
        select: { role: true, barberId: true, customerId: true, customer: { select: { id: true, whatsapp: true } } },
      });

      // Barbeiro/dono: nunca mexe (nem rebaixa, nem liga a cliente).
      if (profile && profile.role !== "CLIENT") return { role: profile.role, barberId: profile.barberId, customerId: profile.customerId, created: false };

      // Cliente já ligado: só completa o WhatsApp que faltava (Google que depois entrou pelo telefone).
      if (profile?.customer) {
        if (phone && !profile.customer.whatsapp && !(await tx.customer.findUnique({ where: { whatsapp: phone }, select: { id: true } }))) {
          await tx.customer.update({ where: { id: profile.customer.id }, data: { whatsapp: phone } });
        }
        return { role: "CLIENT", barberId: null, customerId: profile.customer.id, created: false };
      }

      let customerId: string | null = null;
      if (phone) {
        const same = await tx.customer.findUnique({ where: { whatsapp: phone }, select: { id: true, email: true, profile: { select: { id: true } } } });
        if (same && !same.profile) {
          customerId = same.id;
          if (email && !same.email) await tx.customer.update({ where: { id: same.id }, data: { email } });
        } else if (same) {
          // O WhatsApp já é de outra conta: cria um cadastro sem WhatsApp (a barbearia junta depois).
          customerId = (await tx.customer.create({ data: { name: cleanName(input.name), email, origin: "ACCOUNT" }, select: { id: true } })).id;
        }
      }
      customerId ??= (
        await tx.customer.create({ data: { name: cleanName(input.name), whatsapp: phone, email, origin: "ACCOUNT" }, select: { id: true } })
      ).id;

      if (profile) await tx.profile.update({ where: { id: input.userId }, data: { customerId } });
      else await tx.profile.create({ data: { id: input.userId, role: "CLIENT", customerId } });
      return { role: "CLIENT" as const, barberId: null, customerId, created: !profile };
    });
  } catch (error) {
    // Dois logins ao mesmo tempo (mesmo usuário ou mesmo WhatsApp): tenta de novo com o banco atualizado.
    if (isUniqueViolation(error) && attempt < 2) return linkProfile(db, input, attempt + 1);
    throw error;
  }
}

/** Para onde ir depois do login: staff → área do barbeiro; cliente → Meus horários (ou ?volta= seguro). */
export function afterLoginPath(role: Role, volta: string | null | undefined): string {
  if (isStaffRole(role)) {
    return safeVolta(volta)?.startsWith("/b/") ? safeVolta(volta)! : "/b/agenda";
  }
  const back = safeVolta(volta);
  return back && !back.startsWith("/b/") && !back.startsWith("/entrar") ? back : "/meus-horarios";
}

/** Caminho interno seguro ("/algo", sem "//", sem barra invertida, sem esquema); senão null. */
export function safeVolta(value: string | null | undefined): string | null {
  if (typeof value !== "string" || value.length > 300) return null;
  return /^\/(?![/\\])[A-Za-z0-9/_?=&.-]*$/.test(value) ? value : null;
}
