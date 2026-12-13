// Despesas contra um Postgres de verdade. ⚠️ APAGA o banco de TEST_DATABASE_URL (só host local).

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import {
  COMMISSION_NEEDS_BARBER,
  createCategory,
  createRecurringExpense,
  deleteExpense,
  ensureRecurringExpenses,
  ExpenseError,
  getMonthExpenses,
  saveExpense,
  setCategoryActive,
  setRecurringActive,
} from "./expenses";

const DB_URL = process.env.TEST_DATABASE_URL;
const isLocal = (() => {
  try {
    return !!DB_URL && ["localhost", "127.0.0.1"].includes(new URL(DB_URL).hostname);
  } catch {
    return false;
  }
})();

const TABLES = [
  "pending_confirmations", "appointment_items", "appointments", "price_rule_items", "price_rules", "import_batches",
  "cash_closings", "expenses", "recurring_expenses", "expense_categories", "payment_fees", "products", "services", "barbers",
];

describe("despesas (banco)", { skip: !isLocal && "TEST_DATABASE_URL ausente ou não local" }, () => {
  let db: PrismaClient;
  const id = { aluguel: "", luz: "", comissao: "", luiz: "" };

  before(async () => {
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: DB_URL! }) });
    await db.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
    id.aluguel = await createCategory(db, "Aluguel");
    id.luz = await createCategory(db, "Luz");
    id.comissao = await createCategory(db, "Comissão");
    id.luiz = (await db.barber.create({ data: { name: "Luiz" } })).id;
  });

  after(async () => {
    await db?.$disconnect();
  });

  test("limites do mês: dia 30/11 entra em novembro, 01/12 não", async () => {
    await saveExpense(db, null, { dayKey: "2026-11-01", categoryId: id.aluguel, amountCents: 150000, description: "Aluguel", barberId: null });
    await saveExpense(db, null, { dayKey: "2026-11-30", categoryId: id.luz, amountCents: 22000, description: null, barberId: null });
    await saveExpense(db, null, { dayKey: "2026-12-01", categoryId: id.luz, amountCents: 99900, description: null, barberId: null });
    await saveExpense(db, null, { dayKey: "2026-11-15", categoryId: id.comissao, amountCents: 30000, description: "Comissão", barberId: id.luiz });
    const nov = await getMonthExpenses(db, "2026-11");
    assert.equal(nov.expenses.length, 3);
    assert.equal(nov.totalCents, 202000);
    assert.deepEqual(nov.byCategory.map((c) => [c.name, c.totalCents]), [["Aluguel", 150000], ["Comissão", 30000], ["Luz", 22000]]);
    assert.deepEqual(nov.expenses.map((e) => e.dayKey), ["2026-11-30", "2026-11-15", "2026-11-01"]);
    assert.equal(nov.expenses.find((e) => e.barberName)?.barberName, "Luiz");
    assert.equal((await getMonthExpenses(db, "2026-12")).totalCents, 99900);
  });

  test("editar move a despesa de mês; excluir remove", async () => {
    const nov = await getMonthExpenses(db, "2026-11");
    const luz = nov.expenses.find((e) => e.categoryId === id.luz)!;
    await saveExpense(db, luz.id, { dayKey: "2026-10-31", categoryId: id.luz, amountCents: 21000, description: "Luz de outubro", barberId: null });
    assert.equal((await getMonthExpenses(db, "2026-10")).totalCents, 21000);
    await deleteExpense(db, luz.id);
    assert.equal((await getMonthExpenses(db, "2026-10")).totalCents, 0);
  });

  test("categoria desativada: não aceita despesa nova, mas a antiga pode ser editada", async () => {
    const nov = await getMonthExpenses(db, "2026-11");
    const old = nov.expenses.find((e) => e.categoryId === id.comissao)!;
    await setCategoryActive(db, id.comissao, false);
    await assert.rejects(
      saveExpense(db, null, { dayKey: "2026-11-20", categoryId: id.comissao, amountCents: 100, description: null, barberId: null }),
      ExpenseError,
    );
    await saveExpense(db, old.id, { dayKey: old.dayKey, categoryId: id.comissao, amountCents: 31000, description: "Comissão", barberId: id.luiz });
    assert.equal((await getMonthExpenses(db, "2026-11")).byCategory.find((c) => c.categoryId === id.comissao)?.totalCents, 31000);
  });

  test("valor zero e categoria repetida são recusados com mensagem", async () => {
    await assert.rejects(saveExpense(db, null, { dayKey: "2026-11-20", categoryId: id.luz, amountCents: 0, description: null, barberId: null }), /maior que zero/);
    await assert.rejects(createCategory(db, "Luz"), /Já existe a categoria "Luz"/);
  });

  test("comissão sem barbeiro é recusada com mensagem (no servidor e pela trigger do banco)", async () => {
    const commission = await createCategory(db, "Comissão do mês", "COMMISSION");
    await assert.rejects(
      saveExpense(db, null, { dayKey: "2026-11-20", categoryId: commission, amountCents: 5000, description: null, barberId: null }),
      (e: Error) => e instanceof ExpenseError && e.message === COMMISSION_NEEDS_BARBER,
    );
    await assert.rejects(
      createRecurringExpense(db, { dayKey: "2026-11-20", categoryId: commission, amountCents: 5000, description: null, barberId: null }),
      (e: Error) => e instanceof ExpenseError && e.message === COMMISSION_NEEDS_BARBER,
    );
    // Direto no banco (sem passar pelo servidor) a trigger também recusa.
    await assert.rejects(db.expense.create({ data: { date: new Date("2026-11-20"), categoryId: commission, amountCents: 5000 } }), /comissão precisa de barbeiro/);
    await saveExpense(db, null, { dayKey: "2026-11-20", categoryId: commission, amountCents: 5000, description: null, barberId: id.luiz });
  });

  test("despesa em dinheiro guarda a forma de pagamento; editar sem forma não apaga", async () => {
    const cash = await saveExpense(db, null, { dayKey: "2026-09-02", categoryId: id.luz, amountCents: 1500, description: "Café", barberId: null, paymentMethod: "CASH" });
    await saveExpense(db, cash, { dayKey: "2026-09-02", categoryId: id.luz, amountCents: 1800, description: "Café", barberId: null });
    const sep = await getMonthExpenses(db, "2026-09");
    const row = sep.expenses.find((e) => e.id === cash)!;
    assert.equal(row.paymentMethod, "CASH");
    assert.equal(row.amountCents, 1800);
    assert.equal(sep.variableCents, 1800);
    assert.equal(sep.fixedCents, 0);
  });

  test("fixa: gera uma vez só por mês, 31 cai no último dia, e não volta depois de excluída", async () => {
    // Criada em 31/08 com "Repetir todo mês": a despesa de agosto nasce junto.
    const { recurringId } = await createRecurringExpense(db, {
      dayKey: "2026-08-31",
      categoryId: id.aluguel,
      amountCents: 150000,
      description: "Aluguel do salão",
      barberId: null,
      paymentMethod: "PIX",
    });
    const fixedDays = async () =>
      (await db.expense.findMany({ where: { recurringExpenseId: recurringId }, orderBy: { date: "asc" }, select: { date: true } })).map((e) => e.date.toISOString().slice(0, 10));

    assert.equal(await ensureRecurringExpenses(db, "2026-12-12"), 4);
    assert.deepEqual(await fixedDays(), ["2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30", "2026-12-31"]);
    // Abrir de novo (ou duas vezes ao mesmo tempo) não duplica.
    const again = await Promise.all([ensureRecurringExpenses(db, "2026-12-12"), ensureRecurringExpenses(db, "2026-12-12")]);
    assert.deepEqual(again, [0, 0]);
    assert.equal((await fixedDays()).length, 5);

    const nov = await getMonthExpenses(db, "2026-11");
    assert.equal(nov.recurring.find((r) => r.id === recurringId)?.dayOfMonth, 31);
    assert.equal(nov.fixedCents, 150000);

    // Mudar a data da gerada dentro do mês: ok; para outro mês: recusado.
    const novFixed = nov.expenses.find((e) => e.recurringExpenseId === recurringId)!;
    await saveExpense(db, novFixed.id, { dayKey: "2026-11-28", categoryId: id.aluguel, amountCents: 150000, description: "Aluguel do salão", barberId: null });
    await assert.rejects(
      saveExpense(db, novFixed.id, { dayKey: "2026-12-01", categoryId: id.aluguel, amountCents: 150000, description: "Aluguel do salão", barberId: null }),
      /mesmo mês/,
    );
    assert.equal(await ensureRecurringExpenses(db, "2026-12-12"), 0);

    // Excluir a de dezembro: ela não volta na próxima geração.
    const dec = (await getMonthExpenses(db, "2026-12")).expenses.find((e) => e.recurringExpenseId === recurringId)!;
    await deleteExpense(db, dec.id);
    assert.equal(await ensureRecurringExpenses(db, "2026-12-12"), 0);
    assert.deepEqual(await fixedDays(), ["2026-08-31", "2026-09-30", "2026-10-31", "2026-11-28"]);
    // Janeiro chega: gera janeiro.
    assert.equal(await ensureRecurringExpenses(db, "2027-01-02"), 1);

    // Desativada não gera; reativada não recupera os meses parados.
    await setRecurringActive(db, recurringId, false, "2027-01-02");
    assert.equal(await ensureRecurringExpenses(db, "2027-03-10"), 0);
    await setRecurringActive(db, recurringId, true, "2027-04-10");
    assert.equal(await ensureRecurringExpenses(db, "2027-04-10"), 1);
    assert.deepEqual((await fixedDays()).slice(-2), ["2027-01-31", "2027-04-30"]);
  });
});
