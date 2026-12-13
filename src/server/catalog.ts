// Catálogo: serviços, combos, produtos e taxas da maquininha (à vista; o parcelado fica em fees.ts).
// Mudar preço/custo/taxa NUNCA altera visitas já lançadas (preço, custo e taxa ficam congelados nelas).
// Combo (ex.: "Corte e barba") é um serviço COMBO com componentes (ServiceComponent): o preço dele é
// a soma dos preços dos componentes; na comanda ele vira os componentes (principal + extra).

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { unitMargin } from "@/domain/catalog";
import { itemServiceCategory } from "@/domain/reports";
import { PAYMENT_METHODS, type PaymentMethodValue } from "@/domain/payments";

type Db = PrismaClient | Prisma.TransactionClient;

/** Erro de regra de negócio do catálogo, com mensagem pronta para a tela. */
export class CatalogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogError";
  }
}

const isUniqueViolation = (error: unknown) => (error as { code?: unknown } | null)?.code === "P2002";

export type ServiceRow = {
  id: string;
  name: string;
  category: "MAIN" | "EXTRA";
  defaultPriceCents: number;
  durationMin: number | null;
  active: boolean;
  sortOrder: number;
};

export type ServiceData = { name: string; category: "MAIN" | "EXTRA"; defaultPriceCents: number; durationMin: number | null };

/** Serviços que viram item (principal e extra). Combos têm tela própria a partir da fase 6. */
export async function listServices(db: Db): Promise<ServiceRow[]> {
  const rows = await db.service.findMany({
    where: { category: { not: "COMBO" } },
    orderBy: [{ category: "asc" }, { active: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, category: true, defaultPriceCents: true, durationMin: true, active: true, sortOrder: true },
  });
  return rows.map((r) => ({ ...r, category: itemServiceCategory(r.category) }));
}

export async function saveService(db: Db, id: string | null, data: ServiceData): Promise<string> {
  if (id) {
    const current = await db.service.findUnique({ where: { id }, select: { category: true } });
    if (!current) throw new CatalogError("Serviço não encontrado.");
    if (current.category === "COMBO") throw new CatalogError("Combo se edita pelos componentes.");
  }
  try {
    if (id) {
      await db.service.update({ where: { id }, data: { ...data, name: data.name.trim() } });
      return id;
    }
    const last = await db.service.aggregate({ _max: { sortOrder: true } });
    const created = await db.service.create({
      data: { ...data, name: data.name.trim(), sortOrder: (last._max.sortOrder ?? -1) + 1 },
      select: { id: true },
    });
    return created.id;
  } catch (error) {
    if (isUniqueViolation(error)) throw new CatalogError(`Já existe um serviço chamado "${data.name.trim()}".`);
    throw error;
  }
}

/** Regras ATIVAS que usam um serviço/produto (para avisar ao desativá-lo). */
async function activeRulesUsing(db: Db, where: { serviceId?: string; productId?: string }): Promise<string[]> {
  const rules = await db.priceRule.findMany({
    where: { active: true, items: { some: where } },
    orderBy: { amountCents: "asc" },
    select: { label: true },
  });
  return rules.map((r) => r.label);
}

/** Ativa/desativa. Ao desativar, devolve as regras ativas que ainda usam o serviço. */
export async function setServiceActive(db: Db, id: string, active: boolean): Promise<{ affectedRules: string[] }> {
  await db.service.update({ where: { id }, data: { active } });
  return { affectedRules: active ? [] : await activeRulesUsing(db, { serviceId: id }) };
}

export type ProductRow = {
  id: string;
  name: string;
  priceCents: number;
  costCents: number | null;
  active: boolean;
  margin: { marginCents: number; marginBps: number | null } | null;
};

export type ProductData = { name: string; priceCents: number; costCents: number | null };

export async function listProducts(db: Db): Promise<ProductRow[]> {
  const products = await db.product.findMany({
    orderBy: [{ active: "desc" }, { name: "asc" }],
    select: { id: true, name: true, priceCents: true, costCents: true, active: true },
  });
  return products.map((p) => ({ ...p, margin: unitMargin(p.priceCents, p.costCents) }));
}

export async function saveProduct(db: Db, id: string | null, data: ProductData): Promise<string> {
  try {
    const clean = { ...data, name: data.name.trim() };
    if (id) {
      await db.product.update({ where: { id }, data: clean });
      return id;
    }
    return (await db.product.create({ data: clean, select: { id: true } })).id;
  } catch (error) {
    if (isUniqueViolation(error)) throw new CatalogError(`Já existe um produto chamado "${data.name.trim()}".`);
    throw error;
  }
}

export async function setProductActive(db: Db, id: string, active: boolean): Promise<{ affectedRules: string[] }> {
  await db.product.update({ where: { id }, data: { active } });
  return { affectedRules: active ? [] : await activeRulesUsing(db, { productId: id }) };
}

/** As 4 formas de pagamento, sempre na mesma ordem (0% se ainda não cadastrada). */
export async function listFees(db: Db): Promise<{ method: PaymentMethodValue; feeBps: number }[]> {
  const fees = await db.paymentFee.findMany({ where: { installments: 1 }, select: { method: true, feeBps: true } });
  return PAYMENT_METHODS.map((method) => ({ method, feeBps: fees.find((f) => f.method === method)?.feeBps ?? 0 }));
}

/** Taxa nova vale para as PRÓXIMAS visitas; as já lançadas guardam a taxa congelada. */
export async function saveFee(db: Db, method: PaymentMethodValue, feeBps: number) {
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 10_000) throw new CatalogError("Taxa inválida.");
  await db.paymentFee.upsert({
    where: { method_installments: { method, installments: 1 } },
    create: { method, installments: 1, feeBps },
    update: { feeBps },
  });
}

// ─── Combos ──────────────────────────────────────────────────────────────────

export type ComboComponentRow = { serviceId: string; serviceName: string; category: "MAIN" | "EXTRA"; priceCents: number };

export type ComboRow = {
  id: string;
  name: string;
  defaultPriceCents: number;
  durationMin: number | null;
  active: boolean;
  components: ComboComponentRow[];
};

export type ComboData = { name: string; durationMin: number | null; components: { serviceId: string; priceCents: number }[] };

export async function listCombos(db: Db): Promise<ComboRow[]> {
  const rows = await db.service.findMany({
    where: { category: "COMBO" },
    orderBy: [{ active: "desc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      defaultPriceCents: true,
      durationMin: true,
      active: true,
      components: {
        orderBy: { sortOrder: "asc" },
        select: { serviceId: true, priceCents: true, service: { select: { name: true, category: true } } },
      },
    },
  });
  return rows.map(({ components, ...r }) => ({
    ...r,
    components: components.map((c) => ({
      serviceId: c.serviceId,
      serviceName: c.service.name,
      category: itemServiceCategory(c.service.category),
      priceCents: c.priceCents,
    })),
  }));
}

/** Combos ATIVOS que usam um serviço (para avisar ao desativá-lo). */
export async function activeCombosUsing(db: Db, serviceId: string): Promise<string[]> {
  const combos = await db.service.findMany({
    where: { category: "COMBO", active: true, components: { some: { serviceId } } },
    orderBy: { name: "asc" },
    select: { name: true },
  });
  return combos.map((c) => c.name);
}

/**
 * Cria ou edita um combo: pelo menos 2 serviços diferentes (principal ou extra, nunca outro combo),
 * cada um com o preço que assume no combo. O preço do combo é a soma. Mudar não altera comandas.
 */
export async function saveCombo(db: PrismaClient, id: string | null, data: ComboData): Promise<string> {
  const name = data.name.trim();
  const ids = data.components.map((c) => c.serviceId);
  if (data.components.length < 2) throw new CatalogError("Combo precisa de pelo menos 2 serviços.");
  if (new Set(ids).size !== ids.length) throw new CatalogError("O mesmo serviço aparece duas vezes no combo.");
  if (data.components.some((c) => !Number.isInteger(c.priceCents) || c.priceCents < 0)) throw new CatalogError("Preço de componente inválido.");
  const services = await db.service.findMany({ where: { id: { in: ids } }, select: { id: true, category: true } });
  if (services.length !== ids.length || services.some((s) => s.category === "COMBO")) {
    throw new CatalogError("Escolha só serviços principais ou extras para o combo.");
  }
  const priceCents = data.components.reduce((sum, c) => sum + c.priceCents, 0);
  try {
    return await db.$transaction(async (tx) => {
      let comboId = id;
      if (comboId) {
        const current = await tx.service.findUnique({ where: { id: comboId }, select: { category: true } });
        if (current?.category !== "COMBO") throw new CatalogError("Combo não encontrado.");
        await tx.service.update({ where: { id: comboId }, data: { name, durationMin: data.durationMin, defaultPriceCents: priceCents } });
        await tx.serviceComponent.deleteMany({ where: { comboId } });
      } else {
        const last = await tx.service.aggregate({ _max: { sortOrder: true } });
        comboId = (
          await tx.service.create({
            data: { name, category: "COMBO", durationMin: data.durationMin, defaultPriceCents: priceCents, sortOrder: (last._max.sortOrder ?? -1) + 1 },
            select: { id: true },
          })
        ).id;
      }
      await tx.serviceComponent.createMany({
        data: data.components.map((c, i) => ({ comboId: comboId!, serviceId: c.serviceId, priceCents: c.priceCents, sortOrder: i })),
      });
      return comboId;
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new CatalogError(`Já existe um serviço chamado "${name}".`);
    throw error;
  }
}
