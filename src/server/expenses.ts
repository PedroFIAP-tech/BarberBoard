// Despesas, despesas fixas (recorrência mensal) e categorias de despesa.
//
// Despesa fixa (RecurringExpense): gera uma Expense por mês no dia `dayOfMonth` (31 em mês de 30
// cai no último dia; domain/recurring.ts). As que faltam são geradas ao abrir as despesas
// (ensureRecurringExpenses), sem duplicar: um mês que já tem despesa da fixa é pulado e o banco
// ainda garante o único (recurringExpenseId, date). Excluir a despesa gerada de um mês empurra o
// início da fixa para depois dela, para ela não voltar na próxima geração.

import type { ExpenseCategoryKind, Prisma, PrismaClient } from "@/generated/prisma/client";
import { expenseTotals } from "@/domain/expenses";
import type { PaymentMethodValue } from "@/domain/payments";
import { MAX_CATCH_UP_MONTHS, recurringDatesToGenerate } from "@/domain/recurring";
import { dayKeyFromDbDate, monthDbRange, monthKeyOf, shiftDayKey, shiftMonthKey, toDbDate } from "@/lib/dates";

type Db = PrismaClient | Prisma.TransactionClient;

export class ExpenseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExpenseError";
  }
}

const isUniqueViolation = (error: unknown) => (error as { code?: unknown } | null)?.code === "P2002";

export const COMMISSION_NEEDS_BARBER = "Despesa de comissão precisa de barbeiro: escolha quem recebe.";

/** A trigger do banco (commission_needs_barber) recusou: devolve a mesma mensagem da tela. */
function commissionTriggerError(error: unknown): ExpenseError | null {
  const text = error instanceof Error ? error.message : String(error);
  return /comiss[aã]o precisa de barbeiro/i.test(text) ? new ExpenseError(COMMISSION_NEEDS_BARBER) : null;
}

export type ExpenseRow = {
  id: string;
  dayKey: string;
  categoryId: string;
  categoryName: string;
  categoryKind: ExpenseCategoryKind;
  amountCents: number;
  description: string | null;
  barberId: string | null;
  barberName: string | null;
  paymentMethod: PaymentMethodValue | null;
  recurringExpenseId: string | null;
  hasReceipt: boolean;
};

export type ExpenseData = {
  dayKey: string;
  categoryId: string;
  amountCents: number;
  description: string | null;
  barberId: string | null;
  /** Ausente = não muda (edição) / sem forma (criação). */
  paymentMethod?: PaymentMethodValue | null;
  /** Ausente = não muda; null = tira o comprovante. */
  receiptPath?: string | null;
};

export type CategoryRow = { id: string; name: string; active: boolean; kind: ExpenseCategoryKind };

export type RecurringRow = {
  id: string;
  categoryId: string;
  categoryName: string;
  amountCents: number;
  dayOfMonth: number;
  paymentMethod: PaymentMethodValue | null;
  description: string | null;
  barberId: string | null;
  barberName: string | null;
  active: boolean;
};

const EXPENSE_SELECT = {
  id: true,
  date: true,
  categoryId: true,
  amountCents: true,
  description: true,
  barberId: true,
  paymentMethod: true,
  recurringExpenseId: true,
  receiptPath: true,
  category: { select: { name: true, kind: true } },
  barber: { select: { name: true } },
} as const;

type ExpenseRecord = Prisma.ExpenseGetPayload<{ select: typeof EXPENSE_SELECT }>;

const toRow = (r: ExpenseRecord): ExpenseRow => ({
  id: r.id,
  dayKey: dayKeyFromDbDate(r.date),
  categoryId: r.categoryId,
  categoryName: r.category.name,
  categoryKind: r.category.kind,
  amountCents: r.amountCents,
  description: r.description,
  barberId: r.barberId,
  barberName: r.barber?.name ?? null,
  paymentMethod: r.paymentMethod,
  recurringExpenseId: r.recurringExpenseId,
  hasReceipt: r.receiptPath !== null,
});

export async function listCategories(db: Db): Promise<CategoryRow[]> {
  return db.expenseCategory.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, active: true, kind: true } });
}

export async function listActiveBarbers(db: Db) {
  return db.barber.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

export async function listRecurring(db: Db): Promise<RecurringRow[]> {
  const rows = await db.recurringExpense.findMany({
    orderBy: [{ active: "desc" }, { dayOfMonth: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      categoryId: true,
      amountCents: true,
      dayOfMonth: true,
      paymentMethod: true,
      description: true,
      barberId: true,
      active: true,
      category: { select: { name: true } },
      barber: { select: { name: true } },
    },
  });
  return rows.map(({ category, barber, ...r }) => ({ ...r, categoryName: category.name, barberName: barber?.name ?? null }));
}

export type VariableGroup = { categoryId: string; name: string; totalCents: number; count: number; hint: string };

export async function getMonthExpenses(db: Db, monthKey: string) {
  const { start, end } = monthDbRange(monthKey);
  const [rows, categories, barbers, recurring] = await Promise.all([
    db.expense.findMany({ where: { date: { gte: start, lt: end } }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], select: EXPENSE_SELECT }),
    listCategories(db),
    listActiveBarbers(db),
    listRecurring(db),
  ]);

  const expenses = rows.map(toRow);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const totals = expenseTotals(expenses, categories.map((c) => c.id));
  const fixedCents = expenses.filter((e) => e.recurringExpenseId).reduce((s, e) => s + e.amountCents, 0);

  // Variáveis por categoria (as que não vêm de uma despesa fixa), com uma linha de apoio.
  const variable = expenses.filter((e) => !e.recurringExpenseId);
  const variableTotals = expenseTotals(variable, categories.map((c) => c.id));
  const variableByCategory: VariableGroup[] = variableTotals.byCategory.map((c) => {
    const items = variable.filter((e) => e.categoryId === c.categoryId);
    const first = items[0];
    const label = first.description ?? first.categoryName;
    const hint = items.length === 1 ? `${label}, dia ${Number(first.dayKey.slice(8))}` : `${label}, ${items.length} lançamentos`;
    return { ...c, name: names.get(c.categoryId) ?? "?", count: items.length, hint };
  });

  return {
    expenses,
    totalCents: totals.totalCents,
    fixedCents,
    variableCents: totals.totalCents - fixedCents,
    byCategory: totals.byCategory.map((c) => ({ ...c, name: names.get(c.categoryId) ?? "?" })),
    variableByCategory,
    categories,
    barbers,
    recurring,
  };
}

export async function getExpense(db: Db, id: string): Promise<(ExpenseRow & { receiptPath: string | null }) | null> {
  const row = await db.expense.findUnique({ where: { id }, select: EXPENSE_SELECT });
  return row ? { ...toRow(row), receiptPath: row.receiptPath } : null;
}

/** Categoria válida para a despesa (ativa, ou a mesma que a despesa já tinha) e regra da comissão. */
async function assertCategory(db: Db, categoryId: string, allowInactive: boolean, barberId: string | null) {
  const category = await db.expenseCategory.findUnique({ where: { id: categoryId }, select: { active: true, kind: true } });
  if (!category || (!category.active && !allowInactive)) throw new ExpenseError("Escolha uma categoria ativa.");
  if (category.kind === "COMMISSION" && !barberId) throw new ExpenseError(COMMISSION_NEEDS_BARBER);
}

function assertAmount(amountCents: number) {
  if (!Number.isInteger(amountCents) || amountCents <= 0) throw new ExpenseError("Informe um valor maior que zero.");
}

/** A despesa criada pelo "Registrar pagamento" das Comissões não muda de valor nem sai por aqui. */
export const PAYOUT_EXPENSE = "Esta despesa é o pagamento de comissões (registrado em Mais → Comissões): valor, categoria e barbeiro não mudam aqui.";

export async function saveExpense(db: Db, id: string | null, data: ExpenseData): Promise<string> {
  assertAmount(data.amountCents);
  const current = id
    ? await db.expense.findUnique({ where: { id }, select: { categoryId: true, date: true, recurringExpenseId: true, amountCents: true, barberId: true, commissionPayout: { select: { id: true } } } })
    : null;
  if (id && !current) throw new ExpenseError("Despesa não encontrada.");
  // Pagamento de comissão: valor e barbeiro vêm das comissões pagas (dá para mudar o resto, como o comprovante).
  if (current?.commissionPayout && (current.amountCents !== data.amountCents || current.barberId !== data.barberId || current.categoryId !== data.categoryId)) {
    throw new ExpenseError(PAYOUT_EXPENSE);
  }
  // Editar uma despesa antiga pode manter a categoria dela mesmo que hoje esteja desativada.
  await assertCategory(db, data.categoryId, current?.categoryId === data.categoryId, data.barberId);
  // A despesa gerada por uma fixa fica no mês dela (senão o mês ficaria sem e a fixa geraria outra).
  if (current?.recurringExpenseId && monthKeyOf(dayKeyFromDbDate(current.date)) !== monthKeyOf(data.dayKey)) {
    throw new ExpenseError("Esta despesa é fixa: mude a data só dentro do mesmo mês.");
  }
  const fields = {
    date: toDbDate(data.dayKey),
    categoryId: data.categoryId,
    amountCents: data.amountCents,
    description: data.description,
    barberId: data.barberId,
    ...(data.paymentMethod !== undefined ? { paymentMethod: data.paymentMethod } : {}),
    ...(data.receiptPath !== undefined ? { receiptPath: data.receiptPath } : {}),
  };
  try {
    if (id) {
      await db.expense.update({ where: { id }, data: fields });
      return id;
    }
    return (await db.expense.create({ data: fields, select: { id: true } })).id;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ExpenseError("Esta despesa fixa já tem um lançamento nesse dia.");
    throw commissionTriggerError(error) ?? error;
  }
}

/**
 * Exclui a despesa e devolve o caminho do comprovante (para apagar o arquivo) ou null se ela não
 * existia. Despesa gerada por uma fixa: o início da fixa passa para o dia seguinte, para o mês não
 * ganhar outra na próxima geração.
 */
export async function deleteExpense(db: Db, id: string): Promise<{ receiptPath: string | null } | null> {
  const expense = await db.expense.findUnique({ where: { id }, select: { date: true, recurringExpenseId: true, receiptPath: true, commissionPayout: { select: { id: true } } } });
  if (!expense) return null;
  if (expense.commissionPayout) throw new ExpenseError(PAYOUT_EXPENSE);
  await db.expense.deleteMany({ where: { id } });
  if (expense.recurringExpenseId) {
    const nextDay = toDbDate(shiftDayKey(dayKeyFromDbDate(expense.date), 1));
    await db.recurringExpense.updateMany({ where: { id: expense.recurringExpenseId, startsOn: { lt: nextDay } }, data: { startsOn: nextDay } });
  }
  return { receiptPath: expense.receiptPath };
}

/**
 * Gera as despesas das fixas ativas que faltam, de cada início até o mês de `todayKey` (no máximo
 * MAX_CATCH_UP_MONTHS meses). Devolve quantas criou. Pode rodar à vontade e ao mesmo tempo:
 * `skipDuplicates` + único (recurringExpenseId, date) impedem a duplicata.
 */
export async function ensureRecurringExpenses(db: Db, todayKey: string): Promise<number> {
  const upTo = monthKeyOf(todayKey);
  const from = toDbDate(`${shiftMonthKey(upTo, -(MAX_CATCH_UP_MONTHS - 1))}-01`);
  const recurring = await db.recurringExpense.findMany({
    where: { active: true, startsOn: { lt: monthDbRange(upTo).end } },
    select: {
      id: true,
      categoryId: true,
      amountCents: true,
      dayOfMonth: true,
      paymentMethod: true,
      description: true,
      barberId: true,
      startsOn: true,
      expenses: { where: { date: { gte: from } }, select: { date: true } },
    },
  });
  const rows: Prisma.ExpenseCreateManyInput[] = recurring.flatMap((r) =>
    recurringDatesToGenerate(
      { dayOfMonth: r.dayOfMonth, startsOnKey: dayKeyFromDbDate(r.startsOn) },
      upTo,
      r.expenses.map((e) => monthKeyOf(dayKeyFromDbDate(e.date))),
    ).map((dayKey) => ({
      date: toDbDate(dayKey),
      categoryId: r.categoryId,
      amountCents: r.amountCents,
      description: r.description,
      barberId: r.barberId,
      paymentMethod: r.paymentMethod,
      recurringExpenseId: r.id,
    })),
  );
  if (rows.length === 0) return 0;
  return (await db.expense.createMany({ data: rows, skipDuplicates: true })).count;
}

/** "Repetir todo mês": cria a fixa (no dia da data) e a despesa deste mês, juntas. */
export async function createRecurringExpense(db: PrismaClient, data: ExpenseData): Promise<{ recurringId: string; expenseId: string }> {
  assertAmount(data.amountCents);
  await assertCategory(db, data.categoryId, false, data.barberId);
  try {
    return await db.$transaction(async (tx) => {
      const recurring = await tx.recurringExpense.create({
        data: {
          categoryId: data.categoryId,
          amountCents: data.amountCents,
          dayOfMonth: Number(data.dayKey.slice(8)),
          paymentMethod: data.paymentMethod ?? null,
          description: data.description,
          barberId: data.barberId,
          startsOn: toDbDate(data.dayKey),
        },
        select: { id: true },
      });
      const expense = await tx.expense.create({
        data: {
          date: toDbDate(data.dayKey),
          categoryId: data.categoryId,
          amountCents: data.amountCents,
          description: data.description,
          barberId: data.barberId,
          paymentMethod: data.paymentMethod ?? null,
          receiptPath: data.receiptPath ?? null,
          recurringExpenseId: recurring.id,
        },
        select: { id: true },
      });
      return { recurringId: recurring.id, expenseId: expense.id };
    });
  } catch (error) {
    throw commissionTriggerError(error) ?? error;
  }
}

export type RecurringData = { amountCents: number; dayOfMonth: number; paymentMethod: PaymentMethodValue | null; description: string | null };

/** Muda a fixa para os PRÓXIMOS meses; despesas já geradas continuam como estão. */
export async function updateRecurring(db: Db, id: string, data: RecurringData) {
  assertAmount(data.amountCents);
  if (!Number.isInteger(data.dayOfMonth) || data.dayOfMonth < 1 || data.dayOfMonth > 31) throw new ExpenseError("Dia do mês inválido (1 a 31).");
  const { count } = await db.recurringExpense.updateMany({ where: { id }, data });
  if (count === 0) throw new ExpenseError("Despesa fixa não encontrada.");
}

/**
 * Ativa ou desativa a fixa. Reativar não gera os meses em que ela ficou parada: o início passa a ser,
 * no mínimo, o primeiro dia do mês de `todayKey`.
 */
export async function setRecurringActive(db: Db, id: string, active: boolean, todayKey: string) {
  const monthStart = toDbDate(`${monthKeyOf(todayKey)}-01`);
  const current = await db.recurringExpense.findUnique({ where: { id }, select: { startsOn: true } });
  if (!current) throw new ExpenseError("Despesa fixa não encontrada.");
  await db.recurringExpense.update({
    where: { id },
    data: { active, ...(active && current.startsOn < monthStart ? { startsOn: monthStart } : {}) },
  });
}

export async function createCategory(db: Db, name: string, kind: ExpenseCategoryKind = "GENERAL"): Promise<string> {
  try {
    const last = await db.expenseCategory.aggregate({ _max: { sortOrder: true } });
    const created = await db.expenseCategory.create({
      data: { name: name.trim(), kind, sortOrder: (last._max.sortOrder ?? -1) + 1 },
      select: { id: true },
    });
    return created.id;
  } catch (error) {
    if (isUniqueViolation(error)) throw new ExpenseError(`Já existe a categoria "${name.trim()}".`);
    throw error;
  }
}

export async function setCategoryActive(db: Db, id: string, active: boolean) {
  await db.expenseCategory.update({ where: { id }, data: { active } });
}
