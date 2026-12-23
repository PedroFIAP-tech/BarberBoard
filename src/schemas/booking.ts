// Entrada dos formulários da visão do cliente (agendar, remarcar, cancelar, conta, entrar).
// Texto do formulário → dados tipados; as regras de negócio ficam em server/booking.ts.

import { z } from "zod";
import { parseHourParam } from "@/domain/booking-rules";
import { isValidDayKey } from "@/lib/dates";

const id = z.string().regex(/^[a-z0-9-]{1,64}$/i, "Identificador inválido.");
const dayKey = z.string().refine(isValidDayKey, "Dia inválido.");
const startMin = z
  .string()
  .transform((v) => parseHourParam(v))
  .refine((v): v is number => v !== null, "Horário inválido.");
const flag = z
  .string()
  .optional()
  .transform((v) => v === "1" || v === "on");

/** Confirmar agendamento (/agendar/confirmar). */
export const createBookingSchema = z.object({
  requestId: z.uuid({ message: "Envio inválido. Atualize a tela." }),
  /** Token do aparelho gerado com a tela (o mesmo no toque duplo); vazio com conta. */
  chave: z.string().max(64).optional().default(""),
  servico: id,
  barbeiro: id,
  tantoFaz: flag,
  dia: dayKey,
  hora: startMin,
  nome: z.string().max(200).optional().default(""),
  whatsapp: z.string().max(40).optional().default(""),
  lembrar: flag,
});
export type CreateBookingForm = z.infer<typeof createBookingSchema>;

/** Remarcar (botão "Confirmar novo horário" do /agendar?remarcar=). */
export const rescheduleSchema = z.object({
  agendamento: id,
  barbeiro: id,
  tantoFaz: flag,
  dia: dayKey,
  hora: startMin,
});

/** Cancelar (confirmação em /meus-horarios?cancelar=). */
export const cancelSchema = z.object({ agendamento: id });

/** Conta: nome e WhatsApp. */
export const accountSchema = z.object({
  nome: z.string().max(200),
  whatsapp: z.string().max(40),
});

/** Código de 6 números do login por telefone. */
export const otpCodeSchema = z.string().trim().regex(/^\d{6}$/, "Digite os 6 números do código.");

/** Campos do FormData como objeto simples (só texto). */
export function formFields(formData: FormData): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of formData.entries()) if (typeof v === "string" && !k.startsWith("$")) out[k] = v;
  return out;
}

/** Entrar na lista de espera (Agendar, dia sem horário livre). barbeiro vazio = qualquer um. */
export const joinWaitlistSchema = z.object({
  servico: id,
  barbeiro: z.union([id, z.literal("")]).optional().default(""),
  dia: dayKey,
  nome: z.string().max(200).optional().default(""),
  whatsapp: z.string().max(40).optional().default(""),
  /** Endpoint da inscrição de push deste aparelho (a lista exige avisos ligados). */
  endpoint: z.string().max(2000).optional().default(""),
});

/** Aceitar, recusar ou sair da lista de espera (Meus horários). */
export const waitlistEntrySchema = z.object({ entrada: id });
