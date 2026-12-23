// Reset do piloto (pnpm reset:piloto): apaga o movimento de teste e deixa os cadastros, para a barbearia
// começar a usar o app de verdade. Tudo numa ÚNICA transação: um erro no meio não apaga nada.
//
// Cada tabela do schema public está numa das listas abaixo. Tabela que não está em nenhuma (ex.: uma
// migration nova) faz o reset PARAR antes de apagar qualquer coisa: alguém precisa decidir se ela
// sai ou fica e pôr na lista certa.
//
// - APAGA: o movimento (clientes, agenda, comandas, caixa, despesas, clube, metas, avisos, histórico
//   do App Barber).
// - PARCIAL: bloqueios da agenda saem; folgas que ainda não acabaram ficam.
// - MANTÉM: cadastros e configuração (barbeiros, catálogo, regras de valor, horários, taxas,
//   categorias, plano do clube, barbearia) e TODAS as contas (profiles e auth.users): as contas só
//   perdem o vínculo com o cliente apagado (customer_id fica vazio; o próximo login cria o cadastro).
//
// Os arquivos do bucket "receipts" não estão no banco transacional: o script os apaga pela API do
// Storage DEPOIS do commit (ver scripts/reset-piloto.ts).

import type { Prisma, PrismaClient } from "@/generated/prisma/client";

type Db = PrismaClient | Prisma.TransactionClient;

export class ResetPilotoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ResetPilotoError";
  }
}

/**
 * Ordem de apagar = ordem desta lista (filhos antes dos pais, por causa das foreign keys com
 * Restrict). `why` aparece na tabela do terminal.
 */
export const DELETE_ALL: readonly { table: string; why: string }[] = [
  { table: "notifications", why: "avisos do sininho" },
  { table: "waitlist_entries", why: "lista de espera" },
  { table: "commissions", why: "comissões (pendentes e pagas)" },
  { table: "commission_payouts", why: "pagamentos de comissão" },
  { table: "appointment_payments", why: "pagamentos das comandas" },
  { table: "appointment_items", why: "itens das comandas" },
  { table: "pending_confirmations", why: "comandas a confirmar (App Barber)" },
  { table: "appointments", why: "comandas e visitas (inclusive APP_BARBER)" },
  { table: "bookings", why: "agendamentos" },
  { table: "subscription_payments", why: "mensalidades do clube" },
  { table: "subscriptions", why: "assinaturas do clube" },
  { table: "customers", why: "clientes" },
  { table: "import_batches", why: "importações do App Barber" },
  { table: "cash_closings", why: "fechamentos de caixa" },
  { table: "expenses", why: "despesas (arquivos do bucket receipts à parte)" },
  { table: "recurring_expenses", why: "despesas fixas [a confirmar]" },
  { table: "goals", why: "metas dos barbeiros" },
  { table: "unit_goals", why: "metas da Unidade" },
];

/** Apaga só uma parte. */
export const DELETE_PART: readonly { table: string; why: string }[] = [
  { table: "schedule_blocks", why: "bloqueios saem; folgas futuras ficam" },
];

/** Nada sai. `profiles` só perde o vínculo com o cliente apagado. */
export const KEEP: readonly { table: string; why: string }[] = [
  { table: "barbers", why: "barbeiros" },
  { table: "services", why: "catálogo" },
  { table: "service_components", why: "combos" },
  { table: "products", why: "produtos" },
  { table: "payment_fees", why: "taxas da maquininha" },
  { table: "expense_categories", why: "categorias de despesa" },
  { table: "price_rules", why: "regras de valor" },
  { table: "price_rule_items", why: "itens das regras" },
  { table: "working_hours", why: "horários" },
  { table: "plans", why: "plano do clube" },
  { table: "shop_settings", why: "dados da barbearia" },
  { table: "commission_rules", why: "% de comissão por barbeiro (vigência)" },
  { table: "profiles", why: "contas (desvinculadas dos clientes)" },
  { table: "push_subscriptions", why: "aparelhos com avisos no celular" },
  { table: "_prisma_migrations", why: "controle das migrations" },
];

const KNOWN = new Set([...DELETE_ALL, ...DELETE_PART, ...KEEP].map((t) => t.table));

export type TableCount = { table: string; why: string; kind: "apaga" | "parcial" | "mantém"; leaves: number; stays: number };

export type ResetPlan = {
  /** Tabelas do banco que não estão em nenhuma lista: o reset não roda. */
  unknown: string[];
  /** Tabelas das listas que este banco não tem (migration ainda não aplicada): ignoradas. */
  missing: string[];
  tables: TableCount[];
  /** Contas que ficam sem o vínculo com o cliente. */
  profilesUnlinked: number;
  /** Comprovantes ligados a despesas (os arquivos saem do bucket depois do commit). */
  receiptPaths: string[];
};

export type AccountRow = { email: string | null; role: string; barberName: string | null; customerLinked: boolean };

/** Tabelas (base) do schema public. */
async function publicTables(db: Db): Promise<string[]> {
  const rows = await db.$queryRaw<{ name: string }[]>`
    SELECT table_name::text AS name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`;
  return rows.map((r) => r.name);
}

const ident = (table: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(table)) throw new ResetPilotoError(`Nome de tabela inesperado: ${table}`);
  return `"${table}"`;
};

async function count(db: Db, table: string, where = "TRUE"): Promise<number> {
  const rows = await db.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*)::bigint AS n FROM ${ident(table)} WHERE ${where}`);
  return Number(rows[0]?.n ?? 0);
}

/** Bloqueio (BLOCK) ou folga que já acabou: sai. Folga (TIME_OFF) que termina depois de agora: fica. */
const BLOCK_LEAVES = (now: Date) => `NOT (kind = 'TIME_OFF' AND ends_at > '${now.toISOString()}'::timestamptz)`;

/** Planeja (só leitura): contagens de quem sai e de quem fica, e as tabelas desconhecidas. */
export async function planResetPiloto(db: Db, now: Date): Promise<ResetPlan> {
  const existing = await publicTables(db);
  const has = new Set(existing);
  const unknown = existing.filter((t) => !KNOWN.has(t));
  const missing = [...KNOWN].filter((t) => !has.has(t));

  const tables: TableCount[] = [];
  for (const t of DELETE_ALL) {
    if (!has.has(t.table)) continue;
    tables.push({ ...t, kind: "apaga", leaves: await count(db, t.table), stays: 0 });
  }
  for (const t of DELETE_PART) {
    if (!has.has(t.table)) continue;
    const leaves = await count(db, t.table, BLOCK_LEAVES(now));
    tables.push({ ...t, kind: "parcial", leaves, stays: (await count(db, t.table)) - leaves });
  }
  for (const t of KEEP) {
    if (!has.has(t.table)) continue;
    tables.push({ ...t, kind: "mantém", leaves: 0, stays: await count(db, t.table) });
  }

  const profilesUnlinked = has.has("profiles") ? await count(db, "profiles", "customer_id IS NOT NULL") : 0;
  const receiptPaths = has.has("expenses")
    ? (await db.expense.findMany({ where: { receiptPath: { not: null } }, select: { receiptPath: true } })).map((e) => e.receiptPath!)
    : [];
  return { unknown, missing, tables, profilesUnlinked, receiptPaths };
}

export type ResetResult = { before: ResetPlan; after: TableCount[]; receiptPaths: string[] };

/**
 * Apaga numa transação só. Replaneja dentro dela (o banco pode ter mudado desde a tela) e recusa se
 * aparecer tabela desconhecida. Rodar de novo num banco já zerado não apaga nada e não quebra.
 */
export async function applyResetPiloto(db: PrismaClient, now: Date): Promise<ResetResult> {
  return db.$transaction(
    async (tx) => {
      const before = await planResetPiloto(tx, now);
      if (before.unknown.length > 0) throw new ResetPilotoError(unknownMessage(before.unknown));
      const has = new Set(before.tables.map((t) => t.table));

      // Contas ficam; só perdem o vínculo com o cliente (a FK também faria isso, mas explícito é mais claro).
      if (has.has("profiles")) await tx.$executeRawUnsafe(`UPDATE "profiles" SET customer_id = NULL WHERE customer_id IS NOT NULL`);
      for (const t of DELETE_ALL) {
        if (has.has(t.table)) await tx.$executeRawUnsafe(`DELETE FROM ${ident(t.table)}`);
      }
      if (has.has("schedule_blocks")) await tx.$executeRawUnsafe(`DELETE FROM "schedule_blocks" WHERE ${BLOCK_LEAVES(now)}`);

      const after = (await planResetPiloto(tx, now)).tables.map((t) => ({ ...t, stays: t.stays + t.leaves, leaves: 0 }));
      // Conferência final: nada do que devia sair ficou.
      for (const t of after) {
        if (t.kind === "apaga" && t.stays !== 0) throw new ResetPilotoError(`A tabela ${t.table} ainda tem ${t.stays} linhas: nada foi apagado.`);
      }
      return { before, after, receiptPaths: before.receiptPaths };
    },
    { timeout: 120_000, maxWait: 10_000 },
  );
}

export function unknownMessage(unknown: string[]): string {
  return (
    `O banco tem ${unknown.length === 1 ? "uma tabela que não está" : "tabelas que não estão"} nas listas do reset: ${unknown.join(", ")}.\n` +
    "Nada foi apagado. Diga se cada uma APAGA ou MANTÉM e ponha na lista certa em src/server/setup/reset-piloto.ts."
  );
}

/** Contas que existem depois do reset, com o papel (para revisar). Sem auth.users, só os perfis. */
export async function listAccounts(db: Db): Promise<AccountRow[]> {
  let emails = new Map<string, string | null>();
  try {
    const rows = await db.$queryRaw<{ id: string; email: string | null }[]>`SELECT id::text AS id, email FROM auth.users`;
    emails = new Map(rows.map((r) => [r.id, r.email]));
  } catch {
    // Banco sem Supabase Auth (local): lista só os perfis.
  }
  const profiles = await db.profile.findMany({ select: { id: true, role: true, customerId: true, barber: { select: { name: true } } } });
  const order: Record<string, number> = { ADMIN: 0, OWNER: 1, BARBER: 2, CLIENT: 3 };
  const rows: AccountRow[] = profiles.map((p) => ({
    email: emails.get(p.id) ?? null,
    role: p.role,
    barberName: p.barber?.name ?? null,
    customerLinked: p.customerId !== null,
  }));
  // Conta do Auth que nunca abriu o app (sem perfil): aparece também.
  const withProfile = new Set(profiles.map((p) => p.id));
  for (const [id, email] of emails) if (!withProfile.has(id)) rows.push({ email, role: "sem perfil", barberName: null, customerLinked: false });
  return rows.sort((a, b) => (order[a.role] ?? 9) - (order[b.role] ?? 9) || (a.email ?? "").localeCompare(b.email ?? ""));
}

/** Tabela "tabela → sai / fica" para o terminal. */
export function formatCounts(tables: TableCount[], title: string): string {
  const width = Math.max(...tables.map((t) => t.table.length), 6);
  const lines = [title, `  ${"tabela".padEnd(width)}   sai     fica   `];
  for (const t of tables) {
    lines.push(`  ${t.table.padEnd(width)}  ${String(t.leaves).padStart(5)}  ${String(t.stays).padStart(6)}   ${t.kind}: ${t.why}`);
  }
  return lines.join("\n");
}
