// Formulário das taxas (/b/taxas): percentuais digitados ("1,99") → basis points.

import { parsePercentToBps } from "@/lib/money";

export type FeesForm = {
  pix: string;
  debit: string;
  credit: string;
  acceptsInstallments: boolean;
  /** "2" → "5,50"; vazio = parcela não oferecida. */
  installments: Record<number, string>;
};

export type ParsedFees =
  | { ok: true; base: { PIX: number; DEBIT: number; CREDIT: number }; acceptsInstallments: boolean; installments: Record<number, number | null> }
  | { ok: false; error: string };

const MESSAGE = "use, por exemplo, 1,99 (entre 0 e 100).";

/** Dinheiro não tem taxa (não é editado aqui). Parcela vazia = não oferecida. */
export function parseFeesForm(form: FeesForm): ParsedFees {
  const base: Record<string, number> = {};
  for (const [key, label, value] of [["PIX", "Pix", form.pix], ["DEBIT", "Débito", form.debit], ["CREDIT", "Crédito à vista", form.credit]] as const) {
    const bps = parsePercentToBps(value.trim() === "" ? "0" : value.trim());
    if (bps === null) return { ok: false, error: `Taxa do ${label} inválida: ${MESSAGE}` };
    base[key] = bps;
  }
  const installments: Record<number, number | null> = {};
  if (form.acceptsInstallments) {
    for (const [key, value] of Object.entries(form.installments)) {
      if (value.trim() === "") {
        installments[Number(key)] = null;
        continue;
      }
      const bps = parsePercentToBps(value.trim());
      if (bps === null) return { ok: false, error: `Taxa de ${key}x inválida: ${MESSAGE}` };
      installments[Number(key)] = bps;
    }
  }
  return { ok: true, base: base as { PIX: number; DEBIT: number; CREDIT: number }, acceptsInstallments: form.acceptsInstallments, installments };
}
