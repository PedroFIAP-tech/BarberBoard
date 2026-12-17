// Formulário de metas do mês (texto do form → dados tipados).

import { z } from "zod";
import { isValidMonthKey } from "@/lib/dates";
import { brlCentsSchema } from "./money";

const MAX_GOAL_CENTS = 100_000_000; // R$ 1 milhão

const goalValue = (label: string) =>
  brlCentsSchema.refine((c) => c <= MAX_GOAL_CENTS, `${label}: valor alto demais.`);

export const goalSchema = z.object({
  barberId: z.string().regex(/^[a-z0-9]{1,64}$/i, "Escolha o barbeiro."),
  month: z.string().refine(isValidMonthKey, "Mês inválido."),
  /** Meta geral do mês (faturamento total): a principal, obrigatória. */
  total: z.string().trim().min(1, "Informe a meta do mês.").pipe(goalValue("Meta do mês")).refine((c) => c > 0, "Informe a meta do mês."),
  /** Por tipo: opcionais (vazio = sem meta do tipo). */
  service: goalValue("Serviço"),
  extra: goalValue("Extra"),
  product: goalValue("Produto"),
  /** Vazio = dias pelos Horários. */
  workDays: z
    .string()
    .trim()
    .transform((v, ctx) => {
      if (v === "") return null;
      const n = Number(v);
      if (!/^\d{1,2}$/.test(v) || n < 1 || n > 31) {
        ctx.addIssue({ code: "custom", message: "Dias de trabalho: use um número de 1 a 31." });
        return z.NEVER;
      }
      return n;
    }),
});

export type GoalForm = z.infer<typeof goalSchema>;

/** Meta geral da Unidade: vazio = a soma das metas dos barbeiros. */
export const unitGoalSchema = z.object({
  month: z.string().refine(isValidMonthKey, "Mês inválido."),
  total: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : v))
    .pipe(z.union([z.null(), goalValue("Meta da Unidade").refine((c) => c > 0, "Informe a meta da Unidade ou deixe vazio.")])),
});
