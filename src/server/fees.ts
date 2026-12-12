// Taxas da maquininha (/b/taxas): à vista por forma (installments 1) e o crédito parcelado de 2x a
// 12x, cada parcela com a sua taxa (PaymentFee CREDIT installments n). "Aceita crédito parcelado"
// fica em ShopSettings.acceptsInstallments. Taxa nova vale para as PRÓXIMAS comandas: as já fechadas
// guardam a taxa congelada nos pagamentos.

import type { PrismaClient } from "@/generated/prisma/client";
import { PAYMENT_METHODS, type PaymentMethodValue } from "@/domain/payments";

export const MIN_INSTALLMENTS = 2;
export const MAX_INSTALLMENTS = 12;
export const INSTALLMENTS = Array.from({ length: MAX_INSTALLMENTS - MIN_INSTALLMENTS + 1 }, (_, i) => i + MIN_INSTALLMENTS);

export class FeeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FeeError";
  }
}

type Db = Pick<PrismaClient, "paymentFee" | "shopSettings">;

export type FeeTable = {
  base: { method: PaymentMethodValue; feeBps: number }[];
  acceptsInstallments: boolean;
  /** 2x a 12x; null = essa parcela não é oferecida. */
  installments: { installments: number; feeBps: number | null }[];
};

export async function getFeeTable(db: Db): Promise<FeeTable> {
  const [fees, settings] = await Promise.all([
    db.paymentFee.findMany({ select: { method: true, installments: true, feeBps: true } }),
    db.shopSettings.findUnique({ where: { id: 1 }, select: { acceptsInstallments: true } }),
  ]);
  const find = (method: PaymentMethodValue, installments: number) => fees.find((f) => f.method === method && f.installments === installments)?.feeBps;
  return {
    base: PAYMENT_METHODS.map((method) => ({ method, feeBps: find(method, 1) ?? 0 })),
    acceptsInstallments: settings?.acceptsInstallments ?? false,
    installments: INSTALLMENTS.map((n) => ({ installments: n, feeBps: find("CREDIT", n) ?? null })),
  };
}

/** Parcelas que a comanda pode oferecer no crédito (vazio se a barbearia não aceita parcelado). */
export async function installmentOptions(db: Db): Promise<{ installments: number; feeBps: number }[]> {
  const table = await getFeeTable(db);
  if (!table.acceptsInstallments) return [];
  return table.installments.flatMap((i) => (i.feeBps === null ? [] : [{ installments: i.installments, feeBps: i.feeBps }]));
}

export type FeeInput = {
  base: Partial<Record<PaymentMethodValue, number>>;
  acceptsInstallments: boolean;
  /** Só com parcelado ligado: taxa de cada parcela (null = não oferece). Desligado = não mexe. */
  installments?: Partial<Record<number, number | null>>;
};

const validBps = (bps: number) => Number.isInteger(bps) && bps >= 0 && bps <= 10_000;

export async function saveFees(db: PrismaClient, input: FeeInput): Promise<void> {
  for (const [method, bps] of Object.entries(input.base)) {
    if (!PAYMENT_METHODS.includes(method as PaymentMethodValue) || !validBps(bps)) throw new FeeError("Taxa inválida.");
  }
  const installments = input.acceptsInstallments ? (input.installments ?? {}) : {};
  for (const [n, bps] of Object.entries(installments)) {
    if (!INSTALLMENTS.includes(Number(n)) || (bps !== null && bps !== undefined && !validBps(bps))) throw new FeeError(`Taxa de ${n}x inválida.`);
  }
  if (input.acceptsInstallments && !Object.values(installments).some((bps) => bps !== null && bps !== undefined)) {
    throw new FeeError("Para aceitar parcelado, informe a taxa de pelo menos uma parcela.");
  }

  await db.$transaction(async (tx) => {
    for (const [method, feeBps] of Object.entries(input.base) as [PaymentMethodValue, number][]) {
      await tx.paymentFee.upsert({
        where: { method_installments: { method, installments: 1 } },
        create: { method, installments: 1, feeBps },
        update: { feeBps },
      });
    }
    for (const [key, feeBps] of Object.entries(installments)) {
      const n = Number(key);
      if (feeBps === null || feeBps === undefined) {
        await tx.paymentFee.deleteMany({ where: { method: "CREDIT", installments: n } });
      } else {
        await tx.paymentFee.upsert({
          where: { method_installments: { method: "CREDIT", installments: n } },
          create: { method: "CREDIT", installments: n, feeBps },
          update: { feeBps },
        });
      }
    }
    await tx.shopSettings.upsert({
      where: { id: 1 },
      create: { id: 1, acceptsInstallments: input.acceptsInstallments },
      update: { acceptsInstallments: input.acceptsInstallments },
    });
  });
}
