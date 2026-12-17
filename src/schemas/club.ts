// Formulários do clube (/b/clube): plano, novo assinante e mensalidade.

import { z } from "zod";
import { PAYMENT_METHODS } from "@/domain/payments";
import { isValidDayKey } from "@/lib/dates";
import { brlCentsSchema, optionalTextSchema } from "./money";

const idSchema = z.string().regex(/^[a-z0-9]{1,64}$/i, "Escolha uma opção válida.");
export const requestIdSchema = z.uuid("Toque de novo.");
export const methodSchema = z.enum(PAYMENT_METHODS, { message: "Escolha a forma de pagamento." });

/** "Pago em" (aaaa-mm-dd); os limites ficam em domain/subscription (paymentDayLimits). */
export const paidDaySchema = z.string().refine(isValidDayKey, "Dia do pagamento inválido.");

export const planSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome do plano.").max(60, "Nome longo demais (máx. 60)."),
  price: z.string().trim().min(1, "Informe o preço.").pipe(brlCentsSchema).refine((c) => c > 0, "Informe o preço do plano."),
  cuts: z.coerce.number({ message: "Cortes por mês inválido." }).int("Cortes por mês inválido.").min(1, "Cortes por mês: de 1 a 31.").max(31, "Cortes por mês: de 1 a 31."),
  description: optionalTextSchema(120),
});

/** Novo assinante: cliente já cadastrado (customerId) ou novo (nome + WhatsApp opcional). */
export const newSubscriberSchema = z
  .object({
    customerId: z.union([z.literal("novo"), idSchema], { message: "Escolha o cliente." }),
    name: z.string().trim().max(80, "Nome longo demais."),
    whatsapp: z.string().trim().max(30),
    planId: idSchema,
    /** Barbeiro responsável pelo assinante (recebe a comissão da mensalidade, se tiver regra). */
    responsibleBarberId: z.string().regex(/^[a-z0-9]{1,64}$/i, "Escolha o barbeiro responsável."),
    method: methodSchema,
    paidDay: paidDaySchema,
    requestId: requestIdSchema,
  })
  .refine((v) => v.customerId !== "novo" || v.name.length > 0, { message: "Informe o nome do cliente novo.", path: ["name"] });
