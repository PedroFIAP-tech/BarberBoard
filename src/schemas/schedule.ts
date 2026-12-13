// Formulários dos Horários: semana (JSON do editor), configuração da agenda e folga.

import { z } from "zod";
import { toMinutes } from "@/domain/availability";
import { isValidDayKey } from "@/lib/dates";
import { optionalTextSchema } from "./money";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, "Horário inválido (use HH:mm).");

/** Editor da semana: [{ weekday, ranges: [{ start: "09:00", end: "12:00" }] }] → minutos. */
export const weekSchema = z
  .string()
  .transform((text, ctx) => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      ctx.addIssue({ code: "custom", message: "Horários inválidos." });
      return z.NEVER;
    }
  })
  .pipe(
    z
      .array(z.object({ weekday: z.number().int().min(0).max(6), ranges: z.array(z.object({ start: time, end: time })).max(6, "No máximo 6 faixas por dia.") }))
      .max(7),
  )
  .transform((days) => days.map((d) => ({ weekday: d.weekday, ranges: d.ranges.map((r) => ({ start: toMinutes(r.start), end: toMinutes(r.end) })) })));

export const shopSettingsSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome da barbearia.").max(60, "Nome longo demais (máx. 60)."),
  address: optionalTextSchema(200),
  whatsapp: optionalTextSchema(30),
  instagram: optionalTextSchema(40),
  slotIntervalMin: z.coerce.number().int(),
  bookingHorizonDays: z.coerce.number({ message: "Informe quantos dias à frente." }).int("Dias inteiros.").min(1, "De 1 a 365 dias.").max(365, "De 1 a 365 dias."),
});

export const timeOffSchema = z
  .object({
    who: z.union([z.literal("shop"), z.string().regex(/^[a-z0-9]{1,64}$/i)]),
    start: z.string().refine(isValidDayKey, "Data de início inválida."),
    end: z.string().refine(isValidDayKey, "Data de fim inválida."),
    reason: optionalTextSchema(80),
  })
  .refine((v) => v.end >= v.start, { message: "O último dia da folga precisa ser depois do primeiro." });
