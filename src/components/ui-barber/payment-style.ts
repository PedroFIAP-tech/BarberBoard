// Cores fixas das formas de pagamento, só como classes (os hex ficam em src/app/globals.css).
// Sempre usadas junto com o nome escrito: a cor nunca é a única pista.

import type { PaymentMethodValue } from "@/domain/payments";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";

export type PaymentKey = PaymentMethodValue | "CLUB";

export type PaymentStyle = {
  label: string;
  /** Fundo sólido + texto legível (contraste AA). */
  solid: string;
  /** Segmento da barra do poste (cor + listra). */
  pole: string;
  /** Quadradinho da legenda. */
  swatch: string;
};

export const PAYMENT_STYLE: Record<PaymentKey, PaymentStyle> = {
  PIX: { label: PAYMENT_METHOD_LABELS.PIX, solid: "bg-pix text-branco", pole: "poste-pix", swatch: "bg-pix" },
  CASH: { label: PAYMENT_METHOD_LABELS.CASH, solid: "bg-dinheiro text-branco", pole: "poste-dinheiro", swatch: "bg-dinheiro" },
  DEBIT: { label: PAYMENT_METHOD_LABELS.DEBIT, solid: "bg-debito text-branco", pole: "poste-debito", swatch: "bg-debito" },
  CREDIT: { label: PAYMENT_METHOD_LABELS.CREDIT, solid: "bg-credito text-branco", pole: "poste-credito", swatch: "bg-credito" },
  CLUB: { label: "Clube", solid: "bg-clube text-branco", pole: "bg-clube", swatch: "bg-clube" },
};
