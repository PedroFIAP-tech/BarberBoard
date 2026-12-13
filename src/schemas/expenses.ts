import { z } from "zod";
import { PAYMENT_METHODS } from "@/domain/payments";
import { isValidDayKey } from "@/lib/dates";
import { brlCentsSchema, optionalTextSchema } from "./money";

const idSchema = z.string().regex(/^[a-z0-9]{1,64}$/i, "Escolha uma opção válida.");

const amountSchema = z.string().trim().min(1, "Informe o valor.").pipe(brlCentsSchema).refine((c) => c > 0, "Informe um valor maior que zero.");

export const expenseSchema = z.object({
  date: z.string().refine(isValidDayKey, "Data inválida."),
  categoryId: idSchema,
  amount: amountSchema,
  description: optionalTextSchema(200),
  barberId: z.union([z.literal("").transform(() => null), idSchema]),
});

/** Formulário da despesa (Nova despesa e Editar): forma de pagamento obrigatória e "Repetir todo mês". */
export const expenseFormSchema = expenseSchema.extend({
  paymentMethod: z.enum(PAYMENT_METHODS, { message: "Escolha como pagou." }),
  repeat: z.union([z.literal("on"), z.literal("")]).transform((v) => v === "on"),
});

/** Editar uma despesa fixa: vale para os próximos meses. */
export const recurringSchema = z.object({
  amount: amountSchema,
  dayOfMonth: z
    .string()
    .trim()
    .regex(/^\d{1,2}$/, "Dia do mês inválido (1 a 31).")
    .transform(Number)
    .refine((d) => d >= 1 && d <= 31, "Dia do mês inválido (1 a 31)."),
  paymentMethod: z.union([z.literal("").transform(() => null), z.enum(PAYMENT_METHODS)]),
  description: optionalTextSchema(200),
});

export const categorySchema = z.object({
  name: z.string().trim().min(1, "Informe o nome da categoria.").max(40, "Nome longo demais (máx. 40)."),
});
