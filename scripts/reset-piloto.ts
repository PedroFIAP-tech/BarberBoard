// pnpm reset:piloto: zera o movimento do piloto (clientes, agenda, comandas, caixa, despesas, clube, metas,
// avisos e o histórico do App Barber) e MANTÉM cadastros, configuração e todas as contas. Mostra o banco de
// destino e a tabela "sai / fica", e só apaga depois de você digitar ZERAR. Tudo numa única transação.
// Lógica em src/server/setup/reset-piloto.ts (testada contra Postgres local). Faça o backup antes
// (docs/PRODUCAO.md, "Reset do piloto").
//
//   DIRECT_URL="postgresql://...:5432/postgres" pnpm reset:piloto
//
// Os comprovantes do bucket "receipts" saem pela API do Storage depois do commit (o Supabase não deixa
// apagar storage.objects por SQL). Precisa de NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SECRET_KEY do MESMO
// projeto; sem elas, o script avisa e você esvazia o bucket no painel.
import { createClient } from "@supabase/supabase-js";
import { RECEIPTS_BUCKET } from "../src/server/receipts/storage";
import { applyResetPiloto, formatCounts, listAccounts, planResetPiloto, ResetPilotoError, unknownMessage } from "../src/server/setup/reset-piloto";
import { confirm, connect } from "./cli-db";

/** Apaga todos os arquivos do bucket (pastas aaaa/mm). Devolve quantos saíram. */
async function emptyReceiptsBucket(url: string, key: string): Promise<number> {
  const storage = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }).storage.from(RECEIPTS_BUCKET);
  const files: string[] = [];
  const walk = async (prefix: string, depth: number) => {
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await storage.list(prefix, { limit: 1000, offset });
      if (error) throw new Error(`Não deu para listar o bucket ${RECEIPTS_BUCKET}.`);
      for (const entry of data ?? []) {
        const path = prefix ? `${prefix}/${entry.name}` : entry.name;
        // Pasta não tem id; arquivo tem. Os caminhos são aaaa/mm/<uuid>.<ext> (3 níveis no máximo).
        if (entry.id === null && depth < 3) await walk(path, depth + 1);
        else if (entry.id !== null) files.push(path);
      }
      if (!data || data.length < 1000) break;
    }
  };
  await walk("", 1);
  for (let i = 0; i < files.length; i += 100) {
    const { error } = await storage.remove(files.slice(i, i + 100));
    if (error) throw new Error(`Não deu para apagar arquivos do bucket ${RECEIPTS_BUCKET}.`);
  }
  return files.length;
}

async function main() {
  const { db, target, local } = connect();
  try {
    console.log(`\nBanco de destino: ${target}${local ? " (local)" : ""}`);
    const now = new Date();
    const plan = await planResetPiloto(db, now);
    if (plan.unknown.length > 0) {
      console.error(`\n${unknownMessage(plan.unknown)}`);
      process.exitCode = 1;
      return;
    }
    if (plan.missing.length > 0) console.log(`(Tabelas das listas que este banco ainda não tem, ignoradas: ${plan.missing.join(", ")})`);
    console.log(`\n${formatCounts(plan.tables, "Antes de apagar:")}`);
    console.log(`\nContas: todas ficam (cliente, barbeiro, dono e administrador). ${plan.profilesUnlinked} perdem o vínculo com o cliente apagado.`);
    console.log(`Comprovantes no bucket "${RECEIPTS_BUCKET}": ${plan.receiptPaths.length} ligados a despesas (o bucket inteiro é esvaziado depois).`);

    const leaving = plan.tables.reduce((sum, t) => sum + t.leaves, 0);
    if (leaving === 0) console.log("\nNada a apagar no banco: ele já está zerado.");
    else if (!(await confirm(`\nIsto APAGA ${leaving} linhas em ${target} e não tem volta (só o backup). Digite ZERAR para apagar:`, "ZERAR"))) {
      console.log("Cancelado. Nada foi apagado.");
      return;
    }

    if (leaving > 0) {
      const result = await applyResetPiloto(db, now);
      console.log(`\n${formatCounts(result.after, "Depois (contagem final):")}`);
    }

    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.SUPABASE_SECRET_KEY;
    if (url && key) {
      try {
        const removed = await emptyReceiptsBucket(url, key);
        console.log(`\nBucket "${RECEIPTS_BUCKET}": ${removed} ${removed === 1 ? "arquivo apagado" : "arquivos apagados"}.`);
      } catch (error) {
        console.error(`\n${(error as Error).message} O banco já foi zerado; rode o reset de novo (não apaga nada a mais) ou esvazie o bucket no painel.`);
        process.exitCode = 1;
      }
    } else {
      console.log(`\nSem NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SECRET_KEY: esvazie o bucket "${RECEIPTS_BUCKET}" no painel do Supabase (Storage).`);
    }

    const accounts = await listAccounts(db);
    console.log("\nContas que existem (revise):");
    for (const a of accounts) {
      console.log(`  ${(a.email ?? "(sem e-mail)").padEnd(36)} ${a.role.padEnd(10)} ${a.barberName ? `barbeiro ${a.barberName}` : ""}`);
    }
    if (accounts.length === 0) console.log("  (nenhuma)");
  } catch (error) {
    if (error instanceof ResetPilotoError) {
      console.error(`\nErro: ${error.message}`);
      process.exitCode = 1;
    } else {
      console.error("\nErro: o reset parou e a transação foi desfeita (nada foi apagado).");
      throw error;
    }
  } finally {
    await db.$disconnect();
  }
}

void main();
