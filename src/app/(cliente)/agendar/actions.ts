"use server";

// Agendar (público): confirmar agendamento e remarcar. Ações finas: validam com zod, chamam
// server/booking.ts e redirecionam. Sem conta, o token do agendamento vai para o cookie do aparelho.

import { redirect } from "next/navigation";
import { bookingHref } from "@/components/client/booking-url";
import { fromMinutes } from "@/domain/availability";
import { logActionError } from "@/lib/log";
import { accountCustomerId, bookingActor, currentBookingAccess, rememberDeviceToken } from "@/server/auth/client-access";
import { BookingError, createBooking, rescheduleBooking } from "@/server/booking";
import { getDb } from "@/lib/db";
import { createBookingSchema, formFields, rescheduleSchema } from "@/schemas/booking";

export type ConfirmState = { error?: string; taken?: boolean; values?: { nome: string; whatsapp: string; lembrar: boolean } };

export async function createBookingAction(_prev: ConfirmState, formData: FormData): Promise<ConfirmState> {
  const parsed = createBookingSchema.safeParse(formFields(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Confira os dados." };
  const f = parsed.data;
  const values = { nome: f.nome, whatsapp: f.whatsapp, lembrar: f.lembrar };
  const customerId = await accountCustomerId();

  let target: string;
  try {
    const booking = await createBooking(getDb(), {
      requestId: f.requestId,
      serviceId: f.servico,
      barberId: f.barbeiro,
      anyBarber: f.tantoFaz,
      dayKey: f.dia,
      startMin: f.hora,
      name: f.nome,
      whatsapp: f.whatsapp,
      remindMe: f.lembrar,
      accountCustomerId: customerId,
      accessToken: customerId ? null : f.chave,
      actor: await bookingActor(),
    });
    if (!customerId) {
      await rememberDeviceToken(f.chave);
      target = `/agendar/pronto?id=${booking.id}`;
    } else {
      target = `/meus-horarios?agendado=${booking.id}`;
    }
  } catch (error) {
    if (error instanceof BookingError) {
      if (error.code === "TAKEN") {
        // Volta para os horários do mesmo dia, com o aviso.
        redirect(bookingHref("/agendar", { servico: f.servico, barbeiro: f.tantoFaz ? undefined : f.barbeiro, dia: f.dia, erro: "ocupado" }));
      }
      return { error: error.message, values };
    }
    logActionError("agendar", "createBooking", error);
    return { error: "Não deu para agendar agora. Tente de novo.", values };
  }
  redirect(target);
}

export async function rescheduleAction(formData: FormData): Promise<void> {
  const parsed = rescheduleSchema.safeParse(formFields(formData));
  if (!parsed.success) redirect("/meus-horarios?erro=remarcar");
  const f = parsed.data;
  let target: string;
  try {
    await rescheduleBooking(getDb(), {
      bookingId: f.agendamento,
      access: await currentBookingAccess(),
      barberId: f.barbeiro,
      anyBarber: f.tantoFaz,
      dayKey: f.dia,
      startMin: f.hora,
      actor: await bookingActor(),
    });
    target = `/meus-horarios?remarcado=${f.agendamento}`;
  } catch (error) {
    if (error instanceof BookingError && error.code === "TAKEN") {
      target = bookingHref("/agendar", { remarcar: f.agendamento, barbeiro: f.tantoFaz ? undefined : f.barbeiro, dia: f.dia, erro: "ocupado" });
    } else if (error instanceof BookingError) {
      target = "/meus-horarios?erro=remarcar";
    } else {
      logActionError("agendar", `reschedule ${fromMinutes(f.hora)}`, error);
      target = "/meus-horarios?erro=remarcar";
    }
  }
  redirect(target);
}
