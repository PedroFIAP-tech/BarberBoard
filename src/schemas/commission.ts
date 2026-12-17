// Formulários das Comissões (texto do form → dados tipados).

import { z } from "zod";
import { PAYMENT_METHODS } from "@/domain/payments";
import { isValidMonthKey } from "@/lib/dates";
import { parsePercentToBps } from "@/lib/money";

const idSchema = z.string().regex(/^[a-z0-9]{1,64}$/i, "Escolha o barbeiro.");

/** "60" ou "12,5" → basis points (0 a 100%). */
const percent = (label: string) =>
  z
    .string()
    .trim()
    .transform((v, ctx) => {
      const bps = v === "" ? 0 : parsePercentToBps(v);
      if (bps === null) {
        ctx.addIssue({ code: "custom", message: `${label}: use uma % de 0 a 100 (ex.: 60 ou 12,5).` });
        return z.NEVER;
      }
      return bps;
    });

export const commissionRuleSchema = z.object({
  barberId: idSchema,
  month: z.string().refine(isValidMonthKey, "Escolha o mês em que passa a valer."),
  service: percent("Serviços"),
  product: percent("Produtos"),
  deductProductCost: z.boolean(),
});

export const payoutSchema = z.object({
  barberId: idSchema,
  month: z.string().refine(isValidMonthKey, "Mês inválido."),
  method: z.enum(PAYMENT_METHODS, { message: "Escolha a forma de pagamento." }),
  requestId: z.uuid("Toque de novo."),
});
