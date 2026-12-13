// Pagamentos de comanda (appointment_payments) e taxas por forma e parcela.
//
// Transição (fase 1 do ecossistema): os relatórios já leem os pagamentos daqui, mas os fluxos
// atuais (importação, lançamento manual, confirmação) ainda gravam uma forma só na própria visita
// (payment_method, fee_*). syncSinglePayment espelha essa forma única num pagamento. Quando a
// comanda com vários pagamentos chegar (fase 4), ela grava os pagamentos direto e as colunas antigas
// deixam de ser escritas.

import type { PrismaClient } from "@/generated/prisma/client";
import type { PaymentMethodValue } from "@/domain/payments";

type Tx = Pick<PrismaClient, "paymentFee" | "appointment" | "appointmentPayment">;

/** Taxa cadastrada (bps) para a forma e a parcela; 0 se não houver cadastro. */
export async function feeFor(tx: Pick<PrismaClient, "paymentFee">, method: PaymentMethodValue, installments = 1): Promise<number> {
  const fee = await tx.paymentFee.findUnique({
    where: { method_installments: { method, installments } },
    select: { feeBps: true },
  });
  return fee?.feeBps ?? 0;
}

export type SingleFormVisit = {
  id: string;
  paymentMethod: PaymentMethodValue;
  totalCents: number;
  feeBps: number;
  feeCents: number;
  netCents: number;
  subscriptionVisit: boolean;
};

/** O pagamento que uma visita de forma única tem: nenhum se o total é 0 ou se é visita de clube. */
export function singlePaymentRow(visit: SingleFormVisit) {
  if (visit.totalCents <= 0 || visit.subscriptionVisit) return null;
  return {
    appointmentId: visit.id,
    method: visit.paymentMethod,
    installments: 1,
    amountCents: visit.totalCents,
    feeBps: visit.feeBps,
    feeCents: visit.feeCents,
    netCents: visit.netCents,
  };
}

const SINGLE_FORM_SELECT = {
  id: true,
  paymentMethod: true,
  totalCents: true,
  feeBps: true,
  feeCents: true,
  netCents: true,
  subscriptionVisit: true,
} as const;

/** Refaz os pagamentos das visitas a partir da forma única gravada nelas (dentro da transação). */
export async function syncSinglePayment(tx: Tx, appointmentIds: string[]): Promise<void> {
  if (appointmentIds.length === 0) return;
  const visits = await tx.appointment.findMany({ where: { id: { in: appointmentIds } }, select: SINGLE_FORM_SELECT });
  await tx.appointmentPayment.deleteMany({ where: { appointmentId: { in: appointmentIds } } });
  const rows = visits.map(singlePaymentRow).filter((r) => r !== null);
  if (rows.length > 0) await tx.appointmentPayment.createMany({ data: rows });
}
