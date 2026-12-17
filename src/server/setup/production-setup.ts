// Cadastros iniciais da produção (pnpm setup:producao): cria SÓ o que falta e nunca apaga nem altera o
// que já existe. Primeiro planeja (só leitura) e mostra; depois, com confirmação, aplica numa transação,
// replanejando dentro dela (rodar duas vezes, ou ao mesmo tempo, não duplica nada).
//
// O que entra: barbeiros (Paulo, dono, código PH, não importa do App Barber; Luiz, L.F), catálogo
// (Corte R$ 50, Barba R$ 40...), combos (preço a confirmar), regras de valor da importação do histórico,
// plano do Clube (R$ 89, 2 cortes), taxas das 4 formas de pagamento (0% até você ajustar), categorias de
// despesa, dados da barbearia, horários de exemplo de quem ainda não tem horário e a comissão do Luiz
// (60% serviços, 10% produtos, valendo a partir do mês corrente) se ele ainda não tiver regra. O Paulo é
// dono e nunca tem comissão.
// O papel de DONO (OWNER) é da conta de login, não do barbeiro: dá-se com pnpm set-role depois do 1º login.

import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { toDayKeyBR, toDbDate } from "@/lib/dates";
import { formatBRL, formatBps } from "@/lib/money";
import { formatWhatsAppBR } from "@/domain/phone";

type Tx = Prisma.TransactionClient;
type Db = PrismaClient | Tx;

export const SETUP_BARBERS = [
  { name: "Paulo", appBarberCode: "PH", importsFromAppBarber: false, note: "dono; lança tudo no app (não importa do App Barber)" },
  { name: "Luiz", appBarberCode: "L.F", importsFromAppBarber: true, note: "barbeiro" },
] as const;

export const SETUP_SERVICES = [
  { name: "Corte", category: "MAIN", defaultPriceCents: 5000, durationMin: 45 },
  { name: "Barba", category: "MAIN", defaultPriceCents: 4000, durationMin: 30 },
  { name: "Relaxamento", category: "MAIN", defaultPriceCents: 3000, durationMin: 15 },
  { name: "Sobrancelha", category: "EXTRA", defaultPriceCents: 1000, durationMin: 15 },
  { name: "Selagem", category: "EXTRA", defaultPriceCents: 6000, durationMin: 60 },
] as const;

type ServiceName = (typeof SETUP_SERVICES)[number]["name"];

/** Combos: preço = soma dos componentes, a confirmar com o dono (o Catálogo mostra o selo "a confirmar"). */
export const SETUP_COMBOS: { name: string; durationMin: number; components: [ServiceName, number][] }[] = [
  { name: "Corte e sobrancelha", durationMin: 60, components: [["Corte", 5000], ["Sobrancelha", 1000]] },
  { name: "Corte e barba", durationMin: 75, components: [["Corte", 5000], ["Barba", 4000]] },
  { name: "Corte, barba e sobrancelha", durationMin: 75, components: [["Corte", 5000], ["Barba", 4000], ["Sobrancelha", 1000]] },
];

/** Regras de valor: só classificam o HISTÓRICO importado do App Barber, com os preços de lá (Corte R$ 40). */
export const SETUP_PRICE_RULES: { label: string; items: [ServiceName, number][] }[] = [
  { label: "Corte", items: [["Corte", 4000]] },
  { label: "Corte e sobrancelha", items: [["Corte", 4000], ["Sobrancelha", 1000]] },
  { label: "Corte e barba", items: [["Corte", 4000], ["Barba", 4000]] },
  { label: "Corte barba e sobrancelha", items: [["Corte", 4000], ["Barba", 4000], ["Sobrancelha", 1000]] },
  { label: "Selagem", items: [["Selagem", 6000]] },
  { label: "Relaxamento", items: [["Relaxamento", 3000]] },
  { label: "Sobrancelha", items: [["Sobrancelha", 1000]] },
];

/** Comissão do Luiz: 60% sobre serviços e 10% sobre produtos (base líquida; produto desconta o custo [a confirmar]). */
export const SETUP_COMMISSION = { barberCode: "L.F", barberName: "Luiz", serviceBps: 6000, productBps: 1000, deductProductCost: true };

export const SETUP_PLAN = { name: "2 cortes por mês", priceCents: 8900, cutsPerCycle: 2, description: "2 cortes no mês" };

export const SETUP_PAYMENT_METHODS = ["PIX", "CASH", "DEBIT", "CREDIT"] as const;

export const SETUP_EXPENSE_CATEGORIES = [
  { name: "Aluguel", kind: "GENERAL" },
  { name: "Produtos", kind: "GENERAL" },
  { name: "Luz", kind: "GENERAL" },
  { name: "Comissão", kind: "COMMISSION" },
  { name: "Outros", kind: "GENERAL" },
] as const;

export const SETUP_SHOP = {
  name: "Barbearia PH",
  address: "Rua Utinga, 30 – Jardim Paraíso, Itapecerica da Serra/SP",
  whatsapp: "5511943266755",
  instagram: "barbeariaph.itap",
};

/** Horários de exemplo: terça a sábado, 09:00–12:00 e 13:00–19:00 (segunda e domingo fechados). */
export const SETUP_WEEKDAYS = [2, 3, 4, 5, 6];
export const SETUP_RANGES: [number, number][] = [
  [9 * 60, 12 * 60],
  [13 * 60, 19 * 60],
];

export type SetupStep = {
  area: string;
  label: string;
  /** "criar" e "completar" mudam o banco; "existe" só informa. */
  action: "criar" | "completar" | "existe";
  note?: string;
  apply?: (tx: Tx) => Promise<void>;
};

const priceOf = (items: [string, number][]) => items.reduce((sum, [, cents]) => sum + cents, 0);

async function serviceIdByName(tx: Tx, name: string): Promise<string> {
  const s = await tx.service.findUnique({ where: { name }, select: { id: true } });
  if (!s) throw new Error(`Serviço "${name}" não encontrado.`);
  return s.id;
}

async function barberIdByCode(tx: Tx, code: string, name: string): Promise<string | null> {
  const b = await tx.barber.findFirst({ where: { OR: [{ appBarberCode: code }, { name }] }, select: { id: true } });
  return b?.id ?? null;
}

/** Planeja (só leitura): o que existe, o que falta e o que vai ser criado ou completado. */
export async function planProductionSetup(db: Db): Promise<SetupStep[]> {
  const steps: SetupStep[] = [];

  // Barbeiros: pelo código do App Barber ou pelo nome.
  for (const b of SETUP_BARBERS) {
    const found = await db.barber.findFirst({ where: { OR: [{ appBarberCode: b.appBarberCode }, { name: b.name }] } });
    steps.push(
      found
        ? { area: "Barbeiros", label: `${b.name} (${b.appBarberCode})`, action: "existe", note: found.active ? undefined : "desativado: não mexo" }
        : {
            area: "Barbeiros",
            label: `${b.name} (${b.appBarberCode})`,
            action: "criar",
            note: b.note,
            apply: async (tx) => {
              await tx.barber.create({ data: { name: b.name, appBarberCode: b.appBarberCode, importsFromAppBarber: b.importsFromAppBarber } });
            },
          },
    );
  }

  // Serviços: pelo nome (único). Preço diferente do previsto não é mexido: só avisado.
  for (const [i, s] of SETUP_SERVICES.entries()) {
    const found = await db.service.findUnique({ where: { name: s.name } });
    const label = `${s.name} ${formatBRL(s.defaultPriceCents)} (${s.durationMin} min)`;
    if (found) {
      const differs = found.defaultPriceCents !== s.defaultPriceCents;
      steps.push({ area: "Catálogo", label, action: "existe", note: differs ? `está com ${formatBRL(found.defaultPriceCents)}: não mexo (ajuste no Catálogo)` : undefined });
      continue;
    }
    steps.push({
      area: "Catálogo",
      label,
      action: "criar",
      apply: async (tx) => {
        await tx.service.create({ data: { name: s.name, category: s.category, defaultPriceCents: s.defaultPriceCents, durationMin: s.durationMin, sortOrder: i } });
      },
    });
  }

  for (const [i, c] of SETUP_COMBOS.entries()) {
    const found = await db.service.findUnique({ where: { name: c.name } });
    const label = `${c.name} ${formatBRL(priceOf(c.components))}`;
    steps.push(
      found
        ? { area: "Combos", label, action: "existe" }
        : {
            area: "Combos",
            label,
            action: "criar",
            note: "preço a confirmar",
            apply: async (tx) => {
              const components = [];
              for (const [j, [name, priceCents]] of c.components.entries()) components.push({ serviceId: await serviceIdByName(tx, name), priceCents, sortOrder: j });
              await tx.service.create({
                data: {
                  name: c.name,
                  category: "COMBO",
                  defaultPriceCents: priceOf(c.components),
                  durationMin: c.durationMin,
                  sortOrder: SETUP_SERVICES.length + i,
                  components: { create: components },
                },
              });
            },
          },
    );
  }

  // Regras de valor: pelo valor, ativas ou não (uma regra desativada de propósito não volta, e duas regras
  // ativas no mesmo valor deixariam a importação "a classificar").
  for (const [i, r] of SETUP_PRICE_RULES.entries()) {
    const amountCents = priceOf(r.items);
    const found = await db.priceRule.findFirst({ where: { amountCents }, orderBy: { active: "desc" }, select: { label: true } });
    const label = `${formatBRL(amountCents)} = ${r.label}`;
    steps.push(
      found
        ? { area: "Regras de valor (histórico)", label, action: "existe", note: found.label !== r.label ? `já há "${found.label}" nesse valor` : undefined }
        : {
            area: "Regras de valor (histórico)",
            label,
            action: "criar",
            apply: async (tx) => {
              const items = [];
              for (const [j, [name, unitPriceCents]] of r.items.entries()) items.push({ serviceId: await serviceIdByName(tx, name), unitPriceCents, sortOrder: j });
              await tx.priceRule.create({ data: { label: r.label, amountCents, sortOrder: i, items: { create: items } } });
            },
          },
    );
  }

  // Plano do Clube: pelo preço e cortes, ou pelo nome.
  const plan = await db.plan.findFirst({
    where: { OR: [{ name: SETUP_PLAN.name }, { priceCents: SETUP_PLAN.priceCents, cutsPerCycle: SETUP_PLAN.cutsPerCycle }] },
  });
  const planLabel = `${SETUP_PLAN.name}: ${formatBRL(SETUP_PLAN.priceCents)}, ${SETUP_PLAN.cutsPerCycle} cortes`;
  steps.push(
    plan
      ? { area: "Clube", label: planLabel, action: "existe" }
      : {
          area: "Clube",
          label: planLabel,
          action: "criar",
          apply: async (tx) => {
            await tx.plan.create({ data: SETUP_PLAN });
          },
        },
  );

  // Taxas à vista das 4 formas: sem a linha, a comanda recusa a forma. Criadas com 0% para você ajustar.
  for (const method of SETUP_PAYMENT_METHODS) {
    const found = await db.paymentFee.findUnique({ where: { method_installments: { method, installments: 1 } } });
    const label = { PIX: "Pix", CASH: "Dinheiro", DEBIT: "Débito", CREDIT: "Crédito à vista" }[method];
    steps.push(
      found
        ? { area: "Taxas", label, action: "existe" }
        : {
            area: "Taxas",
            label: `${label} 0%`,
            action: "criar",
            note: method === "DEBIT" || method === "CREDIT" ? "ajuste a taxa real em Mais → Taxas" : undefined,
            apply: async (tx) => {
              await tx.paymentFee.create({ data: { method, installments: 1, feeBps: 0 } });
            },
          },
    );
  }

  for (const [i, c] of SETUP_EXPENSE_CATEGORIES.entries()) {
    const found = await db.expenseCategory.findUnique({ where: { name: c.name } });
    steps.push(
      found
        ? { area: "Categorias de despesa", label: c.name, action: "existe" }
        : {
            area: "Categorias de despesa",
            label: c.name,
            action: "criar",
            apply: async (tx) => {
              await tx.expenseCategory.create({ data: { name: c.name, kind: c.kind, sortOrder: i } });
            },
          },
    );
  }

  // Dados da barbearia: a linha única (id 1) vem da migration; completa só os campos vazios.
  const shop = await db.shopSettings.findUnique({ where: { id: 1 } });
  const missing: Partial<typeof SETUP_SHOP> = {};
  if (!shop?.address) missing.address = SETUP_SHOP.address;
  if (!shop?.whatsapp) missing.whatsapp = SETUP_SHOP.whatsapp;
  if (!shop?.instagram) missing.instagram = SETUP_SHOP.instagram;
  const SHOP_LABELS: Record<string, string> = {
    address: `endereço (${SETUP_SHOP.address})`,
    whatsapp: `WhatsApp ${formatWhatsAppBR(`+${SETUP_SHOP.whatsapp}`)}`,
    instagram: `Instagram @${SETUP_SHOP.instagram}`,
  };
  const fields = Object.keys(missing).map((k) => SHOP_LABELS[k]);
  steps.push(
    shop && fields.length === 0
      ? { area: "Barbearia", label: "Endereço, WhatsApp e Instagram", action: "existe" }
      : {
          area: "Barbearia",
          label: shop ? `Completar ${fields.join(", ")}` : "Criar a configuração da barbearia",
          action: shop ? "completar" : "criar",
          apply: async (tx) => {
            await tx.shopSettings.upsert({ where: { id: 1 }, create: { id: 1, name: SETUP_SHOP.name, ...missing }, update: missing });
          },
        },
  );

  // Horários de exemplo: só para barbeiro sem nenhum horário (quem já tem fica como está).
  for (const b of SETUP_BARBERS) {
    const found = await db.barber.findFirst({ where: { OR: [{ appBarberCode: b.appBarberCode }, { name: b.name }] }, select: { _count: { select: { workingHours: true } } } });
    const label = `${b.name}: terça a sábado, 09:00–12:00 e 13:00–19:00`;
    steps.push(
      found && found._count.workingHours > 0
        ? { area: "Horários", label: `${b.name}: já tem horários`, action: "existe" }
        : {
            area: "Horários",
            label,
            action: "criar",
            note: "exemplo: ajuste em Mais → Horários",
            apply: async (tx) => {
              const barberId = await barberIdByCode(tx, b.appBarberCode, b.name);
              if (!barberId) throw new Error(`Barbeiro ${b.name} não encontrado.`);
              if ((await tx.workingHours.count({ where: { barberId } })) > 0) return;
              await tx.workingHours.createMany({
                data: SETUP_WEEKDAYS.flatMap((weekday) => SETUP_RANGES.map(([startMin, endMin]) => ({ barberId, weekday, startMin, endMin }))),
              });
            },
          },
    );
  }

  // Comissão do Luiz (só se ele ainda não tiver nenhuma regra: quem já tem fica como está).
  const commissionBarber = await db.barber.findFirst({
    where: { OR: [{ appBarberCode: SETUP_COMMISSION.barberCode }, { name: SETUP_COMMISSION.barberName }] },
    select: { _count: { select: { commissionRules: true } } },
  });
  const commissionLabel = `${SETUP_COMMISSION.barberName}: ${formatBps(SETUP_COMMISSION.serviceBps)} serviços, ${formatBps(SETUP_COMMISSION.productBps)} produtos`;
  steps.push(
    commissionBarber && commissionBarber._count.commissionRules > 0
      ? { area: "Comissão", label: `${SETUP_COMMISSION.barberName}: já tem comissão`, action: "existe" }
      : {
          area: "Comissão",
          label: commissionLabel,
          action: "criar",
          note: "a partir deste mês; ajuste em Mais → Comissões",
          apply: async (tx) => {
            const barberId = await barberIdByCode(tx, SETUP_COMMISSION.barberCode, SETUP_COMMISSION.barberName);
            if (!barberId) throw new Error(`Barbeiro ${SETUP_COMMISSION.barberName} não encontrado.`);
            if ((await tx.commissionRule.count({ where: { barberId } })) > 0) return;
            await tx.commissionRule.create({
              data: {
                barberId,
                validFrom: toDbDate(`${toDayKeyBR(new Date()).slice(0, 7)}-01`),
                serviceBps: SETUP_COMMISSION.serviceBps,
                productBps: SETUP_COMMISSION.productBps,
                deductProductCost: SETUP_COMMISSION.deductProductCost,
              },
            });
          },
        },
  );

  return steps;
}

export const pendingSteps = (steps: SetupStep[]) => steps.filter((s) => s.action !== "existe");

/** Aplica numa transação, replanejando dentro dela: cria só o que ainda falta. Devolve o que foi feito. */
export async function applyProductionSetup(db: PrismaClient): Promise<SetupStep[]> {
  return db.$transaction(
    async (tx) => {
      const todo = pendingSteps(await planProductionSetup(tx));
      for (const step of todo) await step.apply!(tx);
      return todo;
    },
    { timeout: 60_000 },
  );
}

/** Texto do plano para o terminal, agrupado por área. */
export function formatSetupPlan(steps: SetupStep[]): string {
  const lines: string[] = [];
  let area = "";
  for (const s of steps) {
    if (s.area !== area) {
      area = s.area;
      lines.push("", `${area}:`);
    }
    const mark = s.action === "existe" ? "  = já existe   " : s.action === "criar" ? "  + criar       " : "  ~ completar   ";
    lines.push(`${mark}${s.label}${s.note ? `  (${s.note})` : ""}`);
  }
  return lines.join("\n");
}
