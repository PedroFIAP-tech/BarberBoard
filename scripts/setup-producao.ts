// pnpm setup:producao: cadastros iniciais da produção. Cria SÓ o que falta, nunca apaga nem altera.
// Mostra o plano e o banco de destino e pede confirmação antes de gravar. Lógica em
// src/server/setup/production-setup.ts (testada contra Postgres local).
//
//   DIRECT_URL="postgresql://...:5432/postgres" pnpm setup:producao
import { applyProductionSetup, formatSetupPlan, pendingSteps, planProductionSetup } from "../src/server/setup/production-setup";
import { confirm, connect } from "./cli-db";

async function main() {
  const { db, target, local } = connect();
  try {
    console.log(`\nBanco de destino: ${target}${local ? " (local)" : ""}`);
    const steps = await planProductionSetup(db);
    console.log(formatSetupPlan(steps));
    const todo = pendingSteps(steps);
    if (todo.length === 0) {
      console.log("\nNada a criar: está tudo cadastrado.");
    } else {
      console.log(`\n${todo.length} ${todo.length === 1 ? "item será criado ou completado" : "itens serão criados ou completados"}. Nada será apagado nem alterado.`);
      if (await confirm(`Digite CRIAR para gravar em ${target}:`, "CRIAR")) {
        const done = await applyProductionSetup(db);
        console.log(`\nPronto: ${done.length} ${done.length === 1 ? "item gravado" : "itens gravados"}.`);
        console.log("Próximo passo: depois que o Paulo e o Luiz entrarem uma vez no app, rode pnpm set-role para cada um.");
      } else {
        console.log("Cancelado. Nada foi gravado.");
      }
    }
  } finally {
    await db.$disconnect();
  }
}

void main();
