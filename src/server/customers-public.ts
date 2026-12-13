// Cadastro do próprio cliente (tela Conta): ler e editar nome e WhatsApp. Só o cliente da sessão;
// nunca mescla cadastros (WhatsApp de outro cliente = mensagem clara, nada muda).

import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { formatWhatsAppBR, normalizeWhatsApp } from "@/domain/phone";

export class CustomerError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CustomerError";
  }
}

export const WHATSAPP_TAKEN_MESSAGE =
  "Esse WhatsApp já está em outro cadastro. Fale com a barbearia para juntar os dois; aqui nada foi mudado.";

const isUniqueViolation = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

export type OwnCustomer = { id: string; name: string; whatsapp: string | null; whatsappDisplay: string | null };

export async function getOwnCustomer(db: PrismaClient, customerId: string | null): Promise<OwnCustomer | null> {
  if (!customerId) return null;
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, whatsapp: true } });
  if (!c) return null;
  return { ...c, whatsappDisplay: c.whatsapp ? safeFormat(c.whatsapp) : null };
}

function safeFormat(e164: string): string {
  try {
    return formatWhatsAppBR(e164);
  } catch {
    return e164;
  }
}

/**
 * Salva nome e WhatsApp do cliente da sessão. Sem cadastro ainda (perfil CLIENT sem cliente), cria
 * o Customer (origin ACCOUNT) e liga ao perfil. Devolve o id do cliente.
 */
export async function updateOwnCustomer(
  db: PrismaClient,
  { userId, customerId, name, whatsapp }: { userId: string; customerId: string | null; name: string; whatsapp: string },
): Promise<string> {
  const cleanName = name.replace(/\s+/g, " ").trim();
  if (cleanName.length < 2 || cleanName.length > 80) throw new CustomerError("Informe seu nome (de 2 a 80 letras).");
  const e164 = normalizeWhatsApp(whatsapp);
  if (!e164) throw new CustomerError("Informe um WhatsApp válido, com DDD. Ex.: (11) 98765-4321.");

  const other = await db.customer.findUnique({ where: { whatsapp: e164 }, select: { id: true } });
  if (other && other.id !== customerId) throw new CustomerError(WHATSAPP_TAKEN_MESSAGE);

  try {
    if (customerId) {
      await db.customer.update({ where: { id: customerId }, data: { name: cleanName, whatsapp: e164 } });
      return customerId;
    }
    return await db.$transaction(async (tx) => {
      const profile = await tx.profile.findUnique({ where: { id: userId }, select: { role: true, customerId: true } });
      if (profile && profile.role !== "CLIENT") throw new CustomerError("Conta da barbearia: o cadastro de cliente não se aplica.");
      if (profile?.customerId) throw new CustomerError("Seu cadastro mudou. Atualize a tela.");
      const created = await tx.customer.create({ data: { name: cleanName, whatsapp: e164, origin: "ACCOUNT" }, select: { id: true } });
      if (profile) await tx.profile.update({ where: { id: userId }, data: { customerId: created.id } });
      else await tx.profile.create({ data: { id: userId, role: "CLIENT", customerId: created.id } });
      return created.id;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new CustomerError(WHATSAPP_TAKEN_MESSAGE);
    throw error;
  }
}
