// Barra do poste (puro): quanto do dia entrou em cada forma de pagamento.
//
// Regras:
// - Ordem fixa: Pix, Dinheiro, Débito, Crédito (a ordem de entrada não importa).
// - Forma zerada não aparece; dia vazio = lista vazia.
// - Clube nunca entra (visita de assinante é R$ 0 e não é forma de pagamento).
// - As porcentagens inteiras somam exatamente 100; o resto do arredondamento vai para as maiores
//   frações. Segmento com valor nunca mostra 0% (no mínimo 1%).
// - Valor negativo ou fracionado (não inteiro em centavos) é erro.

import { PAYMENT_METHODS, type PaymentMethodValue } from "./payments";

export type PoleInput = { method: PaymentMethodValue | "CLUB"; cents: number };

export type PoleSegment = {
  method: PaymentMethodValue;
  cents: number;
  /** Fração exata do total (0 a 1), para a largura do segmento. */
  fraction: number;
  /** Porcentagem inteira para exibir; a soma de todas é 100. */
  percent: number;
};

export function poleSegments(byPayment: PoleInput[]): PoleSegment[] {
  const centsBy = new Map<PaymentMethodValue, number>();
  for (const { method, cents } of byPayment) {
    if (!Number.isInteger(cents) || cents < 0) {
      throw new Error(`Valor da forma de pagamento deve ser um inteiro >= 0 em centavos (recebido: ${cents})`);
    }
    if (method === "CLUB") continue;
    if (!PAYMENT_METHODS.includes(method)) throw new Error(`Forma de pagamento desconhecida: ${method}`);
    centsBy.set(method, (centsBy.get(method) ?? 0) + cents);
  }

  const present = PAYMENT_METHODS.flatMap((method) => {
    const cents = centsBy.get(method) ?? 0;
    return cents > 0 ? [{ method, cents }] : [];
  });
  const total = present.reduce((sum, s) => sum + s.cents, 0);
  if (total === 0) return [];

  // Base: parte inteira, nunca abaixo de 1%.
  const percents = present.map((s) => Math.max(1, Math.floor((s.cents * 100) / total)));
  // Maiores frações primeiro (empate: ordem fixa das formas).
  const bySize = present.map((s, i) => ({ i, cents: s.cents })).sort((a, b) => b.cents - a.cents || a.i - b.i);

  let diff = 100 - percents.reduce((sum, p) => sum + p, 0);
  for (let k = 0; diff > 0; k = (k + 1) % bySize.length) {
    percents[bySize[k].i] += 1;
    diff -= 1;
  }
  // O mínimo de 1% pode passar de 100: tira das maiores (sem deixar nenhuma abaixo de 1%).
  for (let k = 0; diff < 0; k = (k + 1) % bySize.length) {
    const i = bySize[k].i;
    if (percents[i] > 1) {
      percents[i] -= 1;
      diff += 1;
    }
  }

  return present.map((s, i) => ({ ...s, fraction: s.cents / total, percent: percents[i] }));
}
