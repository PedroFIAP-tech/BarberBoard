// Acesso do cliente aos agendamentos: token do aparelho (sem conta) ou a conta (Customer da sessão).
//
// Sem conta, cada agendamento ganha um token aleatório. O banco guarda só o sha256 dele
// (bookings.access_token_hash); o aparelho guarda os tokens num cookie httpOnly de longa duração
// (`bb_horarios`), uma lista separada por ponto. Quem tem o token vê, remarca e cancela aquele
// agendamento; quem não tem não descobre nem que ele existe.

import { createHash, randomBytes } from "node:crypto";

export const DEVICE_BOOKINGS_COOKIE = "bb_horarios";
/** Mais que isso, os mais antigos saem do cookie (mantém o cookie bem abaixo de 4 KB). */
export const MAX_DEVICE_TOKENS = 40;
/** 400 dias: o máximo que os navegadores aceitam. */
export const DEVICE_COOKIE_MAX_AGE = 400 * 24 * 60 * 60;

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Token novo: 32 bytes aleatórios em base64url (43 caracteres). */
export const newAccessToken = () => randomBytes(32).toString("base64url");

export const isAccessToken = (value: unknown): value is string => typeof value === "string" && TOKEN.test(value);

/** sha256 em hexadecimal: o que vai para o banco. */
export const hashAccessToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Tokens válidos do cookie (ignora lixo e repetidos). */
export function parseDeviceTokens(value: string | undefined | null): string[] {
  if (!value) return [];
  return [...new Set(value.split(".").filter(isAccessToken))];
}

/** Valor do cookie com o token novo no fim (sem repetir; os mais antigos saem acima do limite). */
export function addDeviceToken(current: string | undefined | null, token: string): string {
  if (!isAccessToken(token)) throw new Error("Token de agendamento inválido.");
  const tokens = parseDeviceTokens(current).filter((t) => t !== token);
  tokens.push(token);
  return tokens.slice(-MAX_DEVICE_TOKENS).join(".");
}

/** Quem está pedindo: hashes dos tokens do aparelho e o cliente da conta (se houver). */
export type BookingAccess = { tokenHashes: string[]; customerId: string | null };

export function accessFrom(deviceCookie: string | undefined | null, customerId: string | null): BookingAccess {
  return { tokenHashes: parseDeviceTokens(deviceCookie).map(hashAccessToken), customerId };
}

export const hasAnyAccess = (a: BookingAccess) => a.tokenHashes.length > 0 || !!a.customerId;

/** O pedido tem acesso a este agendamento? (token do aparelho ou conta dona) */
export function canAccessBooking(booking: { customerId: string; accessTokenHash: string | null }, access: BookingAccess): boolean {
  if (access.customerId && booking.customerId === access.customerId) return true;
  return !!booking.accessTokenHash && access.tokenHashes.includes(booking.accessTokenHash);
}

/** Filtro do Prisma para "agendamentos que este pedido pode ver". */
export function accessWhere(access: BookingAccess) {
  const or: ({ customerId: string } | { accessTokenHash: { in: string[] } })[] = [];
  if (access.customerId) or.push({ customerId: access.customerId });
  if (access.tokenHashes.length > 0) or.push({ accessTokenHash: { in: access.tokenHashes } });
  return or.length > 0 ? { OR: or } : { id: { in: [] as string[] } };
}
