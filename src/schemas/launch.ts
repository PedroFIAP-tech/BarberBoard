// Entrada das ações da tela Lançar (/lancar). As ações recebem objetos do cliente: tudo é validado aqui.

import { z } from "zod";
import { PAYMENT_METHODS } from "@/domain/payments";
import { isValidDayKey } from "@/lib/dates";

const id = z.string().regex(/^[a-z0-9-]{1,64}$/i, "Identificador inválido.");
const payment = z.enum([...PAYMENT_METHODS, "CLUB"], { message: "Escolha a forma de pagamento." });

/** Toque no serviço + toque no pagamento = visita sem agendamento. */
export const quickLaunchSchema = z.object({
  /** Gerado no celular a cada toque: o segundo envio do mesmo toque é recusado pelo banco. */
  requestId: z.uuid({ message: "Toque inválido. Tente de novo." }),
  barberId: id,
  option: z.string().regex(/^(rule|service):[a-z0-9]{1,64}$/i, "Escolha o que foi feito."),
  payment,
  dayKey: z.string().refine(isValidDayKey, "Dia inválido."),
  /** "" = sem hora (dia passado): horário aproximado. */
  time: z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida.")]),
});
export type QuickLaunchInput = z.infer<typeof quickLaunchSchema>;

/** Confirmar uma ou várias comandas a confirmar (lote nos dias passados). */
export const confirmSchema = z.object({
  ids: z.array(id).min(1, "Escolha pelo menos uma comanda.").max(100, "No máximo 100 comandas por vez."),
  choice: z.enum([...PAYMENT_METHODS, "CLUB", "NO_SHOW"], { message: "Escolha a forma de pagamento." }),
});
export type ConfirmInput = z.infer<typeof confirmSchema>;

/** Desfazer o último lançamento: apagar a visita criada ou voltar a comanda para "a confirmar". */
export const undoSchema = z.object({
  kind: z.enum(["visit", "confirmation"]),
  id,
});
export type UndoInput = z.infer<typeof undoSchema>;
