"use server";

// Meus horários (público): cancelar um agendamento. Só com acesso (token do aparelho ou conta dona)
// e antes do início; a confirmação é a tela /meus-horarios?cancelar=<id>.

import { redirect } from "next/navigation";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { bookingActor, currentBookingAccess } from "@/server/auth/client-access";
import { BookingError, cancelBooking } from "@/server/booking";
import { cancelSchema, formFields } from "@/schemas/booking";

export async function cancelBookingAction(formData: FormData): Promise<void> {
  const parsed = cancelSchema.safeParse(formFields(formData));
  if (!parsed.success) redirect("/meus-horarios?erro=cancelar");
  let target = `/meus-horarios?cancelado=${parsed.data.agendamento}`;
  try {
    await cancelBooking(getDb(), { bookingId: parsed.data.agendamento, access: await currentBookingAccess(), actor: await bookingActor() });
  } catch (error) {
    if (!(error instanceof BookingError)) logActionError("meus-horarios", "cancelBooking", error);
    target = "/meus-horarios?erro=cancelar";
  }
  redirect(target);
}
