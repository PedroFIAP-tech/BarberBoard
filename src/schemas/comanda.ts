// Entrada das ações da Agenda e da Comanda. As ações recebem objetos do cliente: tudo é validado aqui.

import { z } from "zod";
import { MAX_INSTALLMENTS, MAX_PAYMENTS } from "@/domain/comanda";
import { PAYMENT_METHODS } from "@/domain/payments";
import { isValidDayKey } from "@/lib/dates";

const id = z.string().regex(/^[a-z0-9-]{1,64}$/i, "Identificador inválido.");
const requestId = z.uuid({ message: "Toque inválido. Tente de novo." });
const dayKey = z.string().refine(isValidDayKey, "Dia inválido.");
const cents = z.number().int("Valor inválido.").min(0, "Valor inválido.").max(10_000_000, "Valor alto demais.");
/** Minutos desde 00:00 (0 a 1440). */
const minute = z.number().int().min(0).max(1440);

export const comandaRefSchema = z.object({ id });

export const addItemSchema = z.object({ id, kind: z.enum(["SERVICE", "PRODUCT"]), refId: id });
export type AddItemInput = z.infer<typeof addItemSchema>;

export const removeItemSchema = z.object({ id, itemId: id });
export type RemoveItemInput = z.infer<typeof removeItemSchema>;

export const discountSchema = z.object({ id, discountCents: cents });
export type DiscountInput = z.infer<typeof discountSchema>;

const paymentSchema = z.object({
  method: z.enum(PAYMENT_METHODS, { message: "Escolha a forma de pagamento." }),
  installments: z.number().int().min(1).max(MAX_INSTALLMENTS, `Parcelas de 1 a ${MAX_INSTALLMENTS}.`),
  amountCents: cents.refine((v) => v > 0, "Cada pagamento precisa ser maior que zero."),
});

export const finalizeSchema = z.object({
  id,
  requestId,
  mode: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("PAY"),
      payments: z.array(paymentSchema).min(1, "Escolha a forma de pagamento.").max(MAX_PAYMENTS, `No máximo ${MAX_PAYMENTS} pagamentos.`),
    }),
    z.object({ kind: z.literal("CLUB") }),
  ]),
});
export type FinalizeActionInput = z.infer<typeof finalizeSchema>;

export const bookingRefSchema = z.object({ bookingId: id });
export type BookingRefInput = z.infer<typeof bookingRefSchema>;

export const walkInSchema = z.object({
  requestId,
  barberId: id,
  serviceId: id,
  customerName: z.string().trim().max(80, "Nome muito longo."),
  customerWhatsapp: z.string().trim().max(30, "WhatsApp inválido."),
  dayKey,
  /** null = agora. */
  startMin: minute.nullable(),
});
export type WalkInActionInput = z.infer<typeof walkInSchema>;

export const blockSchema = z
  .object({
    barberId: id,
    dayKey,
    startMin: minute,
    endMin: minute,
    reason: z.string().trim().max(120, "Motivo muito longo."),
  })
  .refine((v) => v.startMin < v.endMin, { message: "O fim do bloqueio precisa ser depois do início.", path: ["endMin"] });
/** Dia escolhido no Bloquear que não está na tela. */
export const blockDaySchema = z.object({ barberId: id, dayKey });
export type BlockInput = z.infer<typeof blockSchema>;

export const removeBlockSchema = z.object({ id });

/** Remarcar pelo arrastar da agenda (ou o Desfazer, com undo). */
export const moveBookingSchema = z.object({
  bookingId: id,
  barberId: id,
  dayKey,
  startMin: minute,
  /** Início que a tela mostrava (ISO): se mudou, a agenda é atualizada em vez de mover. */
  expectedStartsAt: z.iso.datetime({ message: "Horário inválido." }),
  undo: z.boolean(),
});
export type MoveBookingInput = z.infer<typeof moveBookingSchema>;
