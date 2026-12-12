// As 4 formas de pagamento como botões de enviar (name="method"). Toque duplo: a action usa o
// requestId do formulário, então o segundo envio não cria outro registro.

import { PaymentButton } from "@/components/ui-barber/payment";
import { PAYMENT_METHODS } from "@/domain/payments";

export function PaymentSubmitButtons() {
  return (
    <div className="grid grid-cols-2 gap-1.5 min-[400px]:grid-cols-4">
      {PAYMENT_METHODS.map((m) => (
        <PaymentButton key={m} method={m} type="submit" name="method" value={m} className="min-h-11 text-sm" />
      ))}
    </div>
  );
}
