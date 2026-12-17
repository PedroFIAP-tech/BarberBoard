/**
 * Seed de desenvolvimento do BarberBoard.
 *
 * ⚠️  APAGA TODOS OS DADOS do banco e recria dados fictícios.
 * Por segurança, só roda com SEED_ALLOW_RESET=true (e nunca deve rodar em produção):
 *
 *   SEED_ALLOW_RESET=true pnpm db:seed
 *
 * Com SEED_VISITS=false, cria só os cadastros (barbeiros, catálogo, regras, taxas, categorias),
 * sem visitas, despesas nem fechamentos fictícios: um dev limpo para testar a importação real.
 *
 *   SEED_ALLOW_RESET=true SEED_VISITS=false pnpm db:seed
 *
 * Só roda em banco LOCAL (localhost, 127.0.0.1, Docker). Nunca no Supabase nem em produção.
 *
 * Os dados são gerados por um PRNG com semente fixa: para a mesma data de execução,
 * o resultado é sempre o mesmo. As datas são relativas a "hoje" para o dashboard
 * sempre ter dados recentes. Preços são provisórios (a confirmar com o barbeiro).
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { TZDate } from "@date-fns/tz";
import { addDays, getDay, subDays } from "date-fns";
import { PrismaPg } from "@prisma/adapter-pg";
import { PaymentMethod, PrismaClient, ServiceCategory, type Prisma } from "../src/generated/prisma/client";
import { calcAppointmentTotals, calcFee, calcItemTotal } from "../src/domain/pricing";
import {
  averageTicket,
  extraCountByService,
  itemServiceCategory,
  productMargin,
  revenueByGroup,
  ticketByGroup,
  type ReportItem,
} from "../src/domain/reports";
import { TZ, inBR, shiftMonthKey, toDayKeyBR, toDbDate } from "../src/lib/dates";
import { clubCommission, comandaCommission } from "../src/domain/commission";
import { formatBRL } from "../src/lib/money";
import { DEV_USERS } from "../src/server/auth/dev-users";
import { seedClienteExtra } from "./seed-extra/cliente";
import { seedEntrada } from "./seed-extra/entrada";

// ─── Trava de segurança ─────────────────────────────────────────────────────

if (process.env.SEED_ALLOW_RESET !== "true") {
  console.error(
    [
      "",
      "✋ Seed abortado: nada foi alterado no banco.",
      "",
      "   Este seed APAGA TODOS OS DADOS (atendimentos, despesas, fechamentos...)",
      "   e recria dados fictícios. Nunca rode em produção.",
      "",
      "   Para continuar, rode:  SEED_ALLOW_RESET=true pnpm db:seed",
      "",
    ].join("\n"),
  );
  process.exit(1);
}

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
if (!connectionString) {
  console.error("DIRECT_URL (ou DATABASE_URL) não está definida. Veja o .env.example.");
  process.exit(1);
}

// Seed só em banco local: o Supabase (dev ou produção) nunca recebe dados fictícios.
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "host.docker.internal", "postgres", "db"]);
const seedHost = new URL(connectionString).hostname;
if (!LOCAL_HOSTS.has(seedHost)) {
  console.error(`✋ Seed abortado: o banco (${seedHost}) não é local. O seed só roda em Postgres local (Docker).`);
  process.exit(1);
}

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
const WITH_VISITS = process.env.SEED_VISITS !== "false";

// ─── Gerador pseudoaleatório determinístico ─────────────────────────────────

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(20261104);
const chance = (p: number) => random() < p;
const randInt = (min: number, max: number) => min + Math.floor(random() * (max - min + 1));

function weightedPick<T>(options: readonly (readonly [T, number])[]): T {
  const total = options.reduce((sum, [, w]) => sum + w, 0);
  let r = random() * total;
  for (const [value, weight] of options) {
    r -= weight;
    if (r < 0) return value;
  }
  return options[options.length - 1][0];
}

// ─── Dados de cadastro ──────────────────────────────────────────────────────

const BARBERS = [
  { name: "Paulo", appBarberCode: "PH", importsFromAppBarber: false }, // lança manualmente
  { name: "Luiz", appBarberCode: "L.F" },
] as const;

const { MAIN, EXTRA, COMBO } = ServiceCategory;

// Catálogo da barbearia. Corte passou a R$ 50 (as regras de valor abaixo continuam com os preços
// antigos do App Barber, porque só servem para classificar o histórico importado).
// Duração (min) do canvas aprovado; define o fim do agendamento e os horários livres.
const SERVICES = [
  { name: "Corte", category: MAIN, defaultPriceCents: 5000, durationMin: 45 },
  { name: "Barba", category: MAIN, defaultPriceCents: 4000, durationMin: 30 },
  { name: "Relaxamento", category: MAIN, defaultPriceCents: 3000, durationMin: 15 },
  { name: "Sobrancelha", category: EXTRA, defaultPriceCents: 1000, durationMin: 15 },
  { name: "Selagem", category: EXTRA, defaultPriceCents: 6000, durationMin: 60 },
] as const;

// Combos do cardápio (o que o cliente agenda). Na comanda viram os componentes. Preço = soma dos
// componentes: os preços dos combos ainda estão a confirmar com o dono.
const COMBOS: { name: string; durationMin: number; components: [ServiceName, number][] }[] = [
  { name: "Corte e sobrancelha", durationMin: 60, components: [["Corte", 5000], ["Sobrancelha", 1000]] },
  { name: "Corte e barba", durationMin: 75, components: [["Corte", 5000], ["Barba", 4000]] },
  { name: "Corte, barba e sobrancelha", durationMin: 75, components: [["Corte", 5000], ["Barba", 4000], ["Sobrancelha", 1000]] },
];

const SHOP_CONTACT = {
  address: "Rua Utinga, 30 – Jardim Paraíso, Itapecerica da Serra/SP",
  whatsapp: "5511943266755",
  instagram: "barbeariaph.itap",
};

// Horários (minutos desde 00:00): terça a sábado, 09:00–12:00 e 13:00–19:00. Segunda e domingo fechados.
const WORK_WEEKDAYS = [2, 3, 4, 5, 6];
const WORK_RANGES = [[9 * 60, 12 * 60], [13 * 60, 19 * 60]] as const;

// Clube: plano confirmado pelo dono.
const PLAN = { name: "2 cortes por mês", priceCents: 8900, cutsPerCycle: 2, description: "2 cortes no mês" };

// Clientes FICTÍCIOS (nomes genéricos, WhatsApp de faixa fictícia 90000-0xxx).
const CUSTOMER_NAMES = [
  "Ana Lima", "Bruno Alves", "Carlos Dias", "Daniel Rocha", "Eduardo Melo", "Felipe Nunes",
  "Gabriel Costa", "Henrique Souza", "Igor Ramos", "João Freitas", "Kaique Moura", "Lucas Pires",
  "Marcos Teixeira", "Nicolas Barros", "Otávio Cardoso", "Pedro Martins", "Rafael Gomes",
  "Samuel Ribeiro", "Thiago Araújo", "Vinícius Castro",
];
const fakeWhatsApp = (i: number) => `+55119000${String(i + 1).padStart(5, "0")}`;

// Crédito parcelado (exemplo): só aparece na comanda quando a barbearia aceitar parcelado.
const INSTALLMENT_FEES: [number, number][] = [[2, 550], [3, 620]];

type ServiceName = (typeof SERVICES)[number]["name"];

// FICTÍCIOS: o App Barber não tem produtos cadastrados. Existem só para testar a margem.
// Custo de ~50% do preço; o gel fica sem custo de propósito ("sem custo não entra na margem").
const PRODUCTS = [
  { name: "Pomada modeladora (fictício)", priceCents: 3500, costCents: 1750 },
  { name: "Óleo para barba (fictício)", priceCents: 4000, costCents: 2000 },
  { name: "Shampoo (fictício)", priceCents: 3000, costCents: 1600 },
  { name: "Gel fixador (fictício)", priceCents: 2500, costCents: null },
] as const;

// Regras de valor: comanda de R$ X no App Barber = estes itens. Os combos do App Barber
// ("Corte e sobrancelha"...) são UM serviço lá; aqui viram itens para manter Serviço/Extra.
// R$ 40 sugere Corte: Barba também custa R$ 40, mas é rara (3 contra 73 no ranking); quando
// for barba, o barbeiro corrige. Qualquer outro valor fica "a classificar".
const PRICE_RULES: { label: string; items: [ServiceName, number][] }[] = [
  { label: "Corte", items: [["Corte", 4000]] },
  { label: "Corte e sobrancelha", items: [["Corte", 4000], ["Sobrancelha", 1000]] },
  { label: "Corte e barba", items: [["Corte", 4000], ["Barba", 4000]] },
  { label: "Corte barba e sobrancelha", items: [["Corte", 4000], ["Barba", 4000], ["Sobrancelha", 1000]] },
  { label: "Selagem", items: [["Selagem", 6000]] },
  { label: "Relaxamento", items: [["Relaxamento", 3000]] },
  { label: "Sobrancelha", items: [["Sobrancelha", 1000]] },
];

const PAYMENT_FEES: Record<PaymentMethod, number> = {
  PIX: 0,
  CASH: 0,
  DEBIT: 199, // 1,99%
  CREDIT: 498, // 4,98%
};

// "Comissão" fica cadastrada para lançamento manual; o seed não gera comissão.
const EXPENSE_CATEGORIES = ["Aluguel", "Produtos", "Luz", "Comissão", "Outros"] as const;

// ─── Regras de geração ──────────────────────────────────────────────────────

const DAYS_BACK = 90;
const OPENING_CASH_CENTS = 10_000; // R$ 100 de troco na gaveta
const LUIZ_SHARE = 0.75; // o Luiz faz ~75% das visitas

// Visitas médias por dia da semana, somando os 2 barbeiros (0 = domingo, fechado).
// Segunda é quase parada. Meta: ~7 visitas/dia útil, R$ 7–8 mil por mês.
const VISITS_PER_WEEKDAY = [0, 1, 5, 6, 6, 7, 8];

// Peso de cada horário de início (8h às 19h): picos de manhã e no fim da tarde.
const HOUR_WEIGHTS = [
  [8, 0.5], [9, 1.3], [10, 1.6], [11, 1.5], [12, 0.9], [13, 1.1],
  [14, 0.8], [15, 1.5], [16, 1.5], [17, 1.4], [18, 1.3], [19, 1],
] as const;

// Tipos de visita, com peso aproximado do Ranking do App Barber. Os que têm regra usam os itens
// da regra; "Barba" sozinha (R$ 40) não tem regra própria, então define os itens aqui.
const VISIT_TYPES: { label: string; weight: number; items?: [ServiceName, number][] }[] = [
  { label: "Corte", weight: 73 },
  { label: "Corte e sobrancelha", weight: 50 },
  { label: "Corte barba e sobrancelha", weight: 17 },
  { label: "Corte e barba", weight: 9 },
  { label: "Selagem", weight: 5 },
  { label: "Sobrancelha", weight: 4 },
  { label: "Barba", weight: 3, items: [["Barba", 4000]] },
  { label: "Relaxamento", weight: 2 },
];

const DISCOUNT_CHANCE = 0.05; // R$ 5 de desconto no 1º item (vira um valor sem regra)
const PRODUCT_CHANCE = 0.1; // + 1 produto

// Visitas importadas "a classificar" (sem itens) nos últimos dias, para testar /classificar.
// Nenhum desses valores tem regra, então todas ficam PENDING.
const PENDING_VISIT_VALUES = [4500, 6500, 7000, 10000, 4500, 6500, 12000, 7000];

const PAYMENT_WEIGHTS = [
  [PaymentMethod.PIX, 35], [PaymentMethod.CASH, 31],
  [PaymentMethod.DEBIT, 22], [PaymentMethod.CREDIT, 12],
] as const;

/** Cria um instante a partir de um horário de parede em Brasília. */
function atBR(day: Date, hour: number, minute: number): Date {
  const d = inBR(day);
  return new Date(new TZDate(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute, 0, 0, TZ).getTime());
}

/** "yyyy-MM-dd" → um instante no meio daquele dia em Brasília (para usar com atBR). */
function noonBR(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(new TZDate(y, m - 1, d, 12, 0, 0, 0, TZ).getTime());
}

// ─── Execução ───────────────────────────────────────────────────────────────

type ItemRow = {
  id: string;
  appointmentId: string;
  serviceId: string | null;
  productId: string | null;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number | null;
  totalCents: number;
};

type AppointmentRow = {
  id: string;
  performedAt: Date;
  barberId: string;
  paymentMethod: PaymentMethod;
  feeBps: number;
  totalCents: number;
  feeCents: number;
  netCents: number;
  notes: string | null;
  source?: "MANUAL" | "APP_BARBER";
  externalId?: string;
  classification?: "CLASSIFIED" | "PENDING";
  priceRuleId?: string | null;
};

async function main() {
  const host = new URL(connectionString!).host;
  console.log(`🌱 Seed em ${host} — apagando dados e recriando...`);

  const today = inBR(new Date());

  await prisma.$transaction(
    async (tx) => {
      // 1. Limpa tudo, respeitando as foreign keys.
      await tx.commission.deleteMany();
      await tx.commissionPayout.deleteMany();
      await tx.commissionRule.deleteMany();
      await tx.pendingConfirmation.deleteMany();
      await tx.appointmentPayment.deleteMany();
      await tx.appointmentItem.deleteMany();
      await tx.appointment.deleteMany();
      await tx.booking.deleteMany();
      await tx.scheduleBlock.deleteMany();
      await tx.workingHours.deleteMany();
      await tx.subscriptionPayment.deleteMany();
      await tx.subscription.deleteMany();
      await tx.plan.deleteMany();
      await tx.goal.deleteMany();
      await tx.unitGoal.deleteMany();
      await tx.profile.deleteMany();
      await tx.customer.deleteMany();
      await tx.serviceComponent.deleteMany();
      await tx.priceRuleItem.deleteMany();
      await tx.priceRule.deleteMany();
      await tx.importBatch.deleteMany();
      await tx.cashClosing.deleteMany();
      await tx.expense.deleteMany();
      await tx.recurringExpense.deleteMany();
      await tx.expenseCategory.deleteMany();
      await tx.paymentFee.deleteMany();
      await tx.product.deleteMany();
      await tx.service.deleteMany();
      await tx.barber.deleteMany();

      // 2. Cadastros.
      const barbers = await tx.barber.createManyAndReturn({ data: [...BARBERS] });
      const services = await tx.service.createManyAndReturn({
        data: SERVICES.map((s, i) => ({ ...s, sortOrder: i })),
      });
      const products = await tx.product.createManyAndReturn({ data: [...PRODUCTS] });
      const categories = await tx.expenseCategory.createManyAndReturn({
        data: EXPENSE_CATEGORIES.map((name, i) => ({ name, sortOrder: i, kind: name === "Comissão" ? "COMMISSION" : "GENERAL" })),
      });
      await tx.paymentFee.createMany({
        data: [
          ...Object.entries(PAYMENT_FEES).map(([method, feeBps]) => ({ method: method as PaymentMethod, feeBps })),
          ...INSTALLMENT_FEES.map(([installments, feeBps]) => ({ method: PaymentMethod.CREDIT, installments, feeBps })),
        ],
      });
      await tx.shopSettings.upsert({
        where: { id: 1 },
        // Dados públicos da barbearia (passados pelo dono): aparecem na tela Barbearia do cliente.
        create: { id: 1, ...SHOP_CONTACT },
        update: { ...SHOP_CONTACT, slotIntervalMin: 15 },
      });

      const luiz = barbers.find((b) => b.appBarberCode === "L.F")!;
      const paulo = barbers.find((b) => b.appBarberCode === "PH")!;
      const serviceByName = new Map(services.map((s) => [s.name, s]));
      const categoryByName = new Map(categories.map((c) => [c.name, c]));

      const ruleIdByLabel = new Map<string, string>();
      for (const [i, rule] of PRICE_RULES.entries()) {
        const created = await tx.priceRule.create({
          data: {
            label: rule.label,
            amountCents: rule.items.reduce((sum, [, price]) => sum + price, 0),
            sortOrder: i,
            items: {
              create: rule.items.map(([service, unitPriceCents], j) => ({
                serviceId: serviceByName.get(service)!.id,
                unitPriceCents,
                sortOrder: j,
              })),
            },
          },
          select: { id: true },
        });
        ruleIdByLabel.set(rule.label, created.id);
      }
      const visitTypeWeights = VISIT_TYPES.map((t) => [t, t.weight] as const);

      // Combos, horários, folga de Natal e o plano do clube (cadastros da fase ecossistema).
      for (const [i, combo] of COMBOS.entries()) {
        await tx.service.create({
          data: {
            name: combo.name,
            category: COMBO,
            defaultPriceCents: combo.components.reduce((s, [, price]) => s + price, 0),
            durationMin: combo.durationMin,
            sortOrder: SERVICES.length + i,
            components: {
              create: combo.components.map(([name, priceCents], j) => ({ serviceId: serviceByName.get(name)!.id, priceCents, sortOrder: j })),
            },
          },
        });
      }
      await tx.workingHours.createMany({
        data: [luiz, paulo].flatMap((b) =>
          WORK_WEEKDAYS.flatMap((weekday) => WORK_RANGES.map(([startMin, endMin]) => ({ barberId: b.id, weekday, startMin, endMin }))),
        ),
      });
      const christmas = `${inBR(today).getFullYear()}-12-25`;
      await tx.scheduleBlock.create({
        data: { kind: "TIME_OFF", startsAt: atBR(noonBR(christmas), 0, 0), endsAt: atBR(addDays(noonBR(christmas), 1), 0, 0), reason: "Natal" },
      });
      const plan = await tx.plan.create({ data: PLAN });

      if (!WITH_VISITS) {
        console.log("\nSEED_VISITS=false: só cadastros, sem visitas, despesas nem fechamentos fictícios.");
        console.table({
          "Barbeiros": barbers.length,
          "Serviços (principal + extra)": services.length,
          "Produtos (fictícios)": products.length,
          "Regras de valor": PRICE_RULES.length,
          "Categorias de despesa": categories.length,
        });
        return;
      }

      // 3. Visitas e itens.
      const appointmentRows: AppointmentRow[] = [];
      const itemRows: ItemRow[] = [];
      const cashByDay = new Map<string, number>(); // para a conferência de caixa

      for (let offset = DAYS_BACK; offset >= 0; offset--) {
        const day = subDays(today, offset);
        const base = VISITS_PER_WEEKDAY[getDay(day)];
        if (base === 0) continue; // domingo: ninguém atende

        const isToday = offset === 0;
        const visits = Math.max(0, base + randInt(-1, 1));

        for (let v = 0; v < visits; v++) {
          const hour = weightedPick(HOUR_WEIGHTS);
          const minute = weightedPick([[0, 1], [15, 1], [30, 1], [45, 1]] as const);
          if (isToday && hour >= today.getHours()) continue; // não cria atendimento no futuro

          const barber = chance(LUIZ_SHARE) ? luiz : paulo;
          const paymentMethod = weightedPick(PAYMENT_WEIGHTS);
          const feeBps = PAYMENT_FEES[paymentMethod];
          const appointmentId = randomUUID();
          const items: ItemRow[] = [];

          // Itens do tipo de visita (pela regra), com desconto ocasional no 1º item.
          const visitType = weightedPick(visitTypeWeights);
          const typeItems = visitType.items ?? PRICE_RULES.find((r) => r.label === visitType.label)!.items;
          const hasDiscount = chance(DISCOUNT_CHANCE);
          typeItems.forEach(([name, priceCents], i) => {
            items.push({
              id: randomUUID(),
              appointmentId,
              serviceId: serviceByName.get(name)!.id,
              productId: null,
              quantity: 1,
              unitPriceCents: priceCents - (hasDiscount && i === 0 ? 500 : 0),
              unitCostCents: null,
              totalCents: 0,
            });
          });
          // Só vale a regra se o valor fechou com ela (sem desconto nem produto).
          let priceRuleId = hasDiscount ? null : (ruleIdByLabel.get(visitType.label) ?? null);
          if (chance(PRODUCT_CHANCE)) {
            const product = products[randInt(0, products.length - 1)];
            items.push({
              id: randomUUID(),
              appointmentId,
              serviceId: null,
              productId: product.id,
              quantity: 1,
              unitPriceCents: product.priceCents,
              unitCostCents: product.costCents, // custo congelado na venda
              totalCents: 0,
            });
            priceRuleId = null;
          }

          for (const item of items) item.totalCents = calcItemTotal(item);
          const totals = calcAppointmentTotals(items, feeBps);

          appointmentRows.push({
            id: appointmentId,
            performedAt: atBR(day, hour, minute),
            barberId: barber.id,
            paymentMethod,
            feeBps,
            ...totals,
            notes: hasDiscount ? "Desconto fidelidade" : chance(0.05) ? "Cliente novo" : null,
            priceRuleId,
          });
          itemRows.push(...items);

          if (paymentMethod === PaymentMethod.CASH) {
            const dayKey = toDayKeyBR(day);
            cashByDay.set(dayKey, (cashByDay.get(dayKey) ?? 0) + totals.totalCents);
          }
        }
      }

      // Visitas "a classificar": vieram do App Barber só com o total, sem itens.
      const pendingRows: AppointmentRow[] = [];
      const recentOpenDays = [1, 2, 3, 4, 5, 6, 7, 8]
        .map((n) => subDays(today, n))
        .filter((d) => VISITS_PER_WEEKDAY[getDay(d)] > 1); // dias de movimento normal
      PENDING_VISIT_VALUES.forEach((totalCents, i) => {
        const day = recentOpenDays[i % recentOpenDays.length];
        const paymentMethod = weightedPick(PAYMENT_WEIGHTS);
        const feeBps = PAYMENT_FEES[paymentMethod];
        const { feeCents, netCents } = calcFee(totalCents, feeBps);
        pendingRows.push({
          id: randomUUID(),
          performedAt: atBR(day, weightedPick(HOUR_WEIGHTS), 0),
          barberId: luiz.id, // só o Luiz importa do App Barber; o Paulo lança manualmente
          paymentMethod,
          feeBps,
          totalCents,
          feeCents,
          netCents,
          notes: null,
          source: "APP_BARBER",
          externalId: `seed-${String(i + 1).padStart(3, "0")}`, // nunca colide: comanda real é só dígitos
          classification: "PENDING",
        });
        if (paymentMethod === PaymentMethod.CASH) {
          const dayKey = toDayKeyBR(day);
          cashByDay.set(dayKey, (cashByDay.get(dayKey) ?? 0) + totalCents);
        }
      });
      appointmentRows.push(...pendingRows);

      await tx.appointment.createMany({ data: appointmentRows });
      await tx.appointmentItem.createMany({ data: itemRows });
      // Toda visita é comanda fechada com 1 pagamento (a forma dela), como no backfill da migration.
      await tx.$executeRaw`UPDATE appointments SET opened_at = performed_at, closed_at = performed_at`;
      await tx.$executeRaw`
        INSERT INTO appointment_payments (id, appointment_id, method, installments, amount_cents, fee_bps, fee_cents, net_cents, created_at, updated_at)
        SELECT gen_random_uuid()::text, id, payment_method, 1, total_cents, fee_bps, fee_cents, net_cents, now(), now()
        FROM appointments WHERE total_cents > 0 AND NOT subscription_visit`;

      // Comandas do Paulo "a confirmar" (ele não fecha comanda no App Barber): dias recentes, hoje e
      // amanhã. Não somam nada até serem confirmadas. Uma é de assinante ("club" na Obs).
      const toConfirm = [
        { days: -2, hour: 10, cents: 4000, notes: null },
        { days: -2, hour: 15, cents: 5000, notes: null },
        { days: -1, hour: 11, cents: 8000, notes: "club" },
        { days: 0, hour: 9, cents: 4000, notes: null },
        { days: 0, hour: 18, cents: 9000, notes: null },
        { days: 1, hour: 10, cents: 4000, notes: null },
      ];
      await tx.pendingConfirmation.createMany({
        data: toConfirm.map((c, i) => ({
          externalId: `seed-pc-${String(i + 1).padStart(3, "0")}`, // comanda real é só dígitos
          barberId: paulo.id,
          scheduledAt: atBR(addDays(today, c.days), c.hour, 0),
          valueCents: c.cents,
          notes: c.notes,
        })),
      });

      // 4. Despesas (sem comissão: a regra ainda não está definida).
      const expenseRows: {
        date: Date;
        categoryId: string;
        amountCents: number;
        description: string;
        paymentMethod: PaymentMethod;
        recurringExpenseId?: string;
      }[] = [];
      const firstDay = subDays(today, DAYS_BACK);
      const cat = (name: (typeof EXPENSE_CATEGORIES)[number]) => categoryByName.get(name)!.id;
      const rent = await tx.recurringExpense.create({
        data: {
          categoryId: cat("Aluguel"),
          amountCents: 150_000,
          dayOfMonth: 5,
          paymentMethod: PaymentMethod.PIX,
          description: "Aluguel do salão",
          startsOn: toDbDate(firstDay),
        },
      });

      for (let day = firstDay; day <= today; day = addDays(day, 1)) {
        const date = day.getDate();
        if (date === 5) {
          expenseRows.push({
            date: toDbDate(day),
            categoryId: cat("Aluguel"),
            amountCents: 150_000,
            description: "Aluguel do salão",
            paymentMethod: PaymentMethod.PIX,
            recurringExpenseId: rent.id,
          });
        }
        if (date === 10) {
          expenseRows.push({ date: toDbDate(day), categoryId: cat("Luz"), amountCents: randInt(180, 260) * 100, description: "Conta de luz", paymentMethod: PaymentMethod.PIX });
        }
        if (date === 3 || date === 18) {
          expenseRows.push({ date: toDbDate(day), categoryId: cat("Produtos"), amountCents: randInt(20, 40) * 1000, description: "Reposição de produtos", paymentMethod: PaymentMethod.DEBIT });
        }
        if (getDay(day) !== 0 && chance(0.06)) {
          expenseRows.push({
            date: toDbDate(day),
            categoryId: cat("Outros"),
            amountCents: randInt(5, 15) * 1000,
            description: weightedPick([["Café e água", 1], ["Material de limpeza", 1], ["Manutenção de máquina", 0.5]] as const),
            // Pix: despesa em dinheiro mexeria na conferência dos fechamentos fictícios abaixo.
            paymentMethod: PaymentMethod.PIX,
          });
        }
      }
      await tx.expense.createMany({ data: expenseRows });

      // 4b. Clientes, clube, agenda dos próximos dias e metas do mês (fase ecossistema).
      const customers = await tx.customer.createManyAndReturn({
        data: CUSTOMER_NAMES.map((name, i) => ({ name, whatsapp: fakeWhatsApp(i), origin: i % 3 === 0 ? "ACCOUNT" : "BOOKING" })),
      });
      const todayKey = toDayKeyBR(today);
      // 6 assinantes: 2 atrasados, 2 vencendo em até 3 dias, 2 em dia.
      const dueOffsets = [-5, -7, 2, 3, 12, 20];
      for (const [i, offset] of dueOffsets.entries()) {
        const due = addDays(noonBR(todayKey), offset);
        const cycleStart = subDays(due, 30);
        const sub = await tx.subscription.create({
          // Responsável pelo assinante: metade Luiz (com comissão), metade Paulo (dono, sem comissão).
          data: { customerId: customers[i].id, planId: plan.id, responsibleBarberId: i % 2 === 0 ? luiz.id : paulo.id, cycleStart: toDbDate(cycleStart), dueDate: toDbDate(due) },
        });
        const method = i % 2 === 0 ? PaymentMethod.PIX : PaymentMethod.CASH;
        const { feeCents, netCents } = calcFee(PLAN.priceCents, PAYMENT_FEES[method]);
        await tx.subscriptionPayment.create({
          data: {
            subscriptionId: sub.id,
            paidAt: atBR(cycleStart, 10, 0),
            method,
            amountCents: PLAN.priceCents,
            feeBps: PAYMENT_FEES[method],
            feeCents,
            netCents,
            cycleStart: toDbDate(cycleStart),
            cycleEnd: toDbDate(due),
          },
        });
      }

      // Usuários fictícios do DevAuth (src/server/auth/dev-users.ts): Paulo dono, Luiz barbeiro, um
      // cliente assinante em dia e um administrador sem barbeiro. No Postgres de teste existe a imitação de auth.users (FK).
      const hasAuthUsers = await tx.$queryRaw<{ ok: boolean }[]>`SELECT to_regclass('auth.users') IS NOT NULL AS ok`;
      if (hasAuthUsers[0]?.ok) {
        for (const user of Object.values(DEV_USERS)) {
          await tx.$executeRawUnsafe(`INSERT INTO auth.users (id) VALUES ('${user.id}'::uuid) ON CONFLICT DO NOTHING`);
        }
      }
      await tx.profile.createMany({
        data: [
          { id: DEV_USERS.paulo.id, role: "OWNER", barberId: paulo.id },
          { id: DEV_USERS.luiz.id, role: "BARBER", barberId: luiz.id },
          { id: DEV_USERS.cliente.id, role: "CLIENT", customerId: customers[4].id },
          { id: DEV_USERS.admin.id, role: "ADMIN" },
        ],
      });

      // Agenda: hoje e os próximos dias (quando a barbearia abre), horários marcados sem sobreposição.
      const bookable = await tx.service.findMany({ where: { name: { in: ["Corte", "Corte e sobrancelha", "Corte e barba"] } } });
      const bookingRows: Prisma.BookingCreateManyInput[] = [];
      let customerIndex = 6;
      for (let d = 0; d <= 3; d++) {
        const day = addDays(today, d);
        if (!WORK_WEEKDAYS.includes(getDay(inBR(day)))) continue;
        for (const barber of [luiz, paulo]) {
          let minute = 9 * 60;
          for (const service of bookable) {
            const startsAt = atBR(day, Math.floor(minute / 60), minute % 60);
            const durationMin = service.durationMin ?? 45;
            bookingRows.push({
              customerId: customers[customerIndex++ % customers.length].id,
              barberId: barber.id,
              serviceId: service.id,
              startsAt,
              endsAt: new Date(startsAt.getTime() + durationMin * 60_000),
              priceCents: service.defaultPriceCents,
              durationMin,
              origin: "CLIENT_APP",
            });
            minute += durationMin + 30;
          }
        }
      }
      await tx.booking.createMany({ data: bookingRows });

      // Histórico e próximo horário do cliente do DevAuth (fase 3).
      await seedClienteExtra(tx, { customerId: customers[4].id, barberIds: [paulo.id, luiz.id], todayKey });
      // Clientes: liga comandas fechadas a clientes fictícios (fase 6).
      await seedEntrada(tx, customers, today);
      // Metas do mês corrente (fictícias).
      const monthStart = toDbDate(`${todayKey.slice(0, 7)}-01`);
      await tx.goal.createMany({
        data: [
          // Meta geral (faturamento total); a do Luiz também dividida por tipo (opcional).
          { barberId: luiz.id, month: monthStart, totalCents: 580_000, serviceCents: 500_000, extraCents: 50_000, productCents: 30_000 },
          { barberId: paulo.id, month: monthStart, totalCents: 350_000 },
        ],
      });

      // Comissão do Luiz (60% serviços, 10% produtos, desconta o custo) desde o mês passado; o Paulo é
      // dono e não tem. Comissões das visitas e das mensalidades dele, calculadas com o domain: as do mês
      // passado pagas (com a despesa Comissão), as deste mês pendentes.
      const previousMonthKey = shiftMonthKey(todayKey.slice(0, 7), -1);
      const rule = { validFromMonth: previousMonthKey, serviceBps: 6000, productBps: 1000, deductProductCost: true };
      await tx.commissionRule.create({ data: { barberId: luiz.id, validFrom: toDbDate(`${previousMonthKey}-01`), serviceBps: 6000, productBps: 1000 } });
      const itemsByVisit = new Map<string, ItemRow[]>();
      for (const item of itemRows) itemsByVisit.set(item.appointmentId, [...(itemsByVisit.get(item.appointmentId) ?? []), item]);
      const commissionRows: Prisma.CommissionCreateManyInput[] = [];
      for (const a of appointmentRows) {
        const dayKey = toDayKeyBR(a.performedAt);
        if (a.barberId !== luiz.id || dayKey.slice(0, 7) < previousMonthKey) continue;
        const lines = (itemsByVisit.get(a.id) ?? []).map((i) => ({
          group: i.productId ? ("PRODUCT" as const) : ("SERVICE" as const),
          totalCents: i.totalCents,
          quantity: i.quantity,
          unitCostCents: i.unitCostCents,
        }));
        const amounts = lines.length > 0 ? comandaCommission({ lines, feeCents: a.feeCents, rule }) : null;
        if (amounts) commissionRows.push({ barberId: luiz.id, kind: "COMANDA", appointmentId: a.id, date: toDbDate(dayKey), ...amounts });
      }
      for (const p of await tx.subscriptionPayment.findMany({ where: { subscription: { responsibleBarberId: luiz.id } }, select: { id: true, paidAt: true, amountCents: true, feeCents: true } })) {
        const dayKey = toDayKeyBR(p.paidAt);
        const amounts = dayKey.slice(0, 7) >= previousMonthKey ? clubCommission({ amountCents: p.amountCents, feeCents: p.feeCents, rule }) : null;
        if (amounts) commissionRows.push({ barberId: luiz.id, kind: "CLUB", subscriptionPaymentId: p.id, date: toDbDate(dayKey), ...amounts });
      }
      const paidRows = commissionRows.filter((c) => (c.date as Date).toISOString().slice(0, 7) === previousMonthKey);
      const paidCents = paidRows.reduce((sum, c) => sum + c.amountCents, 0);
      if (paidCents > 0) {
        const commissionCategory = categories.find((c) => c.name === "Comissão")!;
        const paidAt = atBR(noonBR(`${todayKey.slice(0, 7)}-01`), 18, 0);
        const expense = await tx.expense.create({
          data: { date: toDbDate(toDayKeyBR(paidAt)), categoryId: commissionCategory.id, amountCents: paidCents, barberId: luiz.id, paymentMethod: PaymentMethod.PIX, description: "Comissão do mês passado" },
        });
        const payout = await tx.commissionPayout.create({ data: { barberId: luiz.id, month: toDbDate(`${previousMonthKey}-01`), amountCents: paidCents, paidAt, expenseId: expense.id } });
        for (const c of paidRows) Object.assign(c, { status: "PAID", payoutId: payout.id, paidAt });
      }
      await tx.commission.createMany({ data: commissionRows });

      // 5. Fechamentos de caixa dos últimos 5 dias com movimento em dinheiro (não inclui hoje).
      const closedDays = [...cashByDay.keys()]
        .filter((key) => key !== toDayKeyBR(today))
        .sort()
        .slice(-5);
      await tx.cashClosing.createMany({
        data: closedDays.map((key, i) => {
          const expectedCashCents = OPENING_CASH_CENTS + (cashByDay.get(key) ?? 0);
          const differenceCents = i === 2 ? -1_000 : 0; // um dia com R$ 10 faltando
          return {
            date: toDbDate(key),
            openingCashCents: OPENING_CASH_CENTS,
            expectedCashCents,
            countedCashCents: expectedCashCents + differenceCents,
            differenceCents,
            notes: differenceCents < 0 ? "Faltou R$ 10, provável troco errado" : null,
            closedAt: atBR(noonBR(key), 20, 30),
          };
        }),
      });

      // 6. Resumo, calculado com as mesmas funções puras que as telas vão usar.
      const categoryById = new Map(services.map((s) => [s.id, s.category]));
      const toReportItem = (i: ItemRow): ReportItem => ({
        serviceId: i.serviceId,
        productId: i.productId,
        serviceCategory: i.serviceId ? itemServiceCategory(categoryById.get(i.serviceId)!) : null,
        quantity: i.quantity,
        totalCents: i.totalCents,
        unitCostCents: i.unitCostCents,
      });
      const reportItems = itemRows.map(toReportItem);
      const unclassifiedCents = pendingRows.reduce((s, a) => s + a.totalCents, 0);
      const groups = revenueByGroup(reportItems, unclassifiedCents);
      const tickets = ticketByGroup(groups, appointmentRows.length);
      const margin = productMargin(reportItems);
      const fees = appointmentRows.reduce((s, a) => s + a.feeCents, 0);
      const expenses = expenseRows.reduce((s, e) => s + e.amountCents, 0);
      const pct = (part: number) => `${((part / groups.grossCents) * 100).toFixed(1)}%`;

      console.log(`\nPeríodo: ${toDayKeyBR(firstDay)} a ${toDayKeyBR(today)}`);
      console.table({
        "Barbeiros": barbers.length,
        "Serviços (principal + extra)": services.length,
        "Produtos (fictícios)": products.length,
        "Visitas": appointmentRows.length,
        "  do Luiz": appointmentRows.filter((a) => a.barberId === luiz.id).length,
        "  do Paulo": appointmentRows.filter((a) => a.barberId === paulo.id).length,
        "  a classificar": pendingRows.length,
        "Comandas a confirmar (Paulo)": toConfirm.length,
        "Itens": itemRows.length,
        "Regras de valor": PRICE_RULES.length,
        "Despesas": expenseRows.length,
        "Clientes (fictícios)": customers.length,
        "Assinantes do clube": dueOffsets.length,
        "Agendamentos": bookingRows.length,
        "Fechamentos de caixa": closedDays.length,
      });
      console.table({
        "Serviço": { valor: formatBRL(groups.serviceCents), "%": pct(groups.serviceCents), ticket: formatBRL(tickets.serviceCents) },
        "Extra": { valor: formatBRL(groups.extraCents), "%": pct(groups.extraCents), ticket: formatBRL(tickets.extraCents) },
        "Produto": { valor: formatBRL(groups.productCents), "%": pct(groups.productCents), ticket: formatBRL(tickets.productCents) },
        "A classificar": { valor: formatBRL(groups.unclassifiedCents), "%": pct(groups.unclassifiedCents), ticket: formatBRL(tickets.unclassifiedCents) },
        "Bruto": { valor: formatBRL(groups.grossCents), "%": "100%", ticket: formatBRL(tickets.generalCents) },
      });

      // Faturamento por mês (para conferir a meta de R$ 7–8 mil nos meses completos).
      const byMonth = new Map<string, { gross: number; visits: number; days: Set<string> }>();
      for (const a of appointmentRows) {
        const key = toDayKeyBR(a.performedAt);
        const m = byMonth.get(key.slice(0, 7)) ?? { gross: 0, visits: 0, days: new Set<string>() };
        m.gross += a.totalCents;
        m.visits += 1;
        m.days.add(key);
        byMonth.set(key.slice(0, 7), m);
      }
      console.table(
        Object.fromEntries(
          [...byMonth].map(([month, m]) => [
            month,
            {
              faturamento: formatBRL(m.gross),
              visitas: m.visits,
              "dias c/ movimento": m.days.size,
              "visitas/dia": (m.visits / m.days.size).toFixed(1),
              ticket: formatBRL(averageTicket(m.gross, m.visits)),
            },
          ]),
        ),
      );

      const nameById = new Map(services.map((s) => [s.id, s.name]));
      const topExtras = [...extraCountByService(reportItems)]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([id, n]) => `${nameById.get(id)} (${n})`);
      const productItems = itemRows.filter((i) => i.productId);
      const withoutCost = productItems.filter((i) => i.unitCostCents === null).length;

      console.log(
        `Margem de produtos: venda ${formatBRL(margin.revenueCents)} − custo ${formatBRL(margin.costCents)} = ${formatBRL(margin.marginCents)}` +
          ` (${productItems.length} vendas, ${withoutCost} sem custo fora do cálculo)`,
      );
      console.log(`Extras mais vendidos: ${topExtras.join(", ")}`);
      console.log(`Taxas: ${formatBRL(fees)} · Despesas: ${formatBRL(expenses)} · Lucro líquido: ${formatBRL(groups.grossCents - fees - expenses)}`);
    },
    { timeout: 120_000, maxWait: 10_000 },
  );

  console.log("✅ Seed concluído.");
}

main()
  .catch((error) => {
    console.error("❌ Seed falhou — a transação foi desfeita, o banco ficou como estava.");
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
