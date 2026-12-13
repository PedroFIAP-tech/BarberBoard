// Apoio dos scripts de produção (setup:producao, set-role): conexão, destino e confirmação.
//
// Usa DIRECT_URL (a conexão direta, a mesma do Prisma CLI). O script SEMPRE mostra para qual banco
// vai (host e nome do banco, nunca a senha) e só grava depois de você digitar a confirmação.
import "dotenv/config";
import { createInterface } from "node:readline/promises";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";

export function connect(): { db: PrismaClient; target: string; local: boolean } {
  const url = process.env.DIRECT_URL;
  if (!url) {
    console.error("Falta DIRECT_URL (conexão direta do banco, porta 5432). Ex.: DIRECT_URL=... pnpm setup:producao");
    process.exit(1);
  }
  const parsed = new URL(url);
  const target = `${parsed.hostname}:${parsed.port || "5432"}${parsed.pathname}`;
  const local = ["localhost", "127.0.0.1"].includes(parsed.hostname);
  return { db: new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) }), target, local };
}

/** Pergunta e só segue se a resposta for exatamente `expected`. Sem terminal (pipe), recusa. */
export async function confirm(question: string, expected: string): Promise<boolean> {
  if (!process.stdin.isTTY && process.env.CLI_CONFIRM_STDIN !== "1") {
    console.error("Precisa de um terminal para confirmar. Nada foi gravado.");
    return false;
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = await rl.question(`${question} `);
    return answer.trim() === expected;
  } finally {
    rl.close();
  }
}
