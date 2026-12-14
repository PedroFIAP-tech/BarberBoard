// pnpm set-role <email> <OWNER|BARBER|ADMIN|CLIENT> [Paulo|Luiz]: muda o papel de quem JÁ entrou no app.
// ADMIN (administrador do sistema) e CLIENT vão sem barbeiro.
// Mostra o antes e o depois e pede confirmação. Lógica em src/server/setup/set-role.ts.
//
//   DIRECT_URL="postgresql://...:5432/postgres" pnpm set-role paulo@exemplo.com OWNER Paulo
//   DIRECT_URL="postgresql://...:5432/postgres" pnpm set-role dev@exemplo.com ADMIN
import { applySetRole, planSetRole, SetRoleError } from "../src/server/setup/set-role";
import { confirm, connect } from "./cli-db";

const [email, role, barberName] = process.argv.slice(2);
if (!email || !role) {
  console.error("Uso: pnpm set-role <email> <OWNER|BARBER|ADMIN|CLIENT> [Paulo|Luiz]  (ADMIN e CLIENT sem barbeiro)");
  process.exit(1);
}

async function main() {
  const { db, target } = connect();
  try {
    console.log(`\nBanco de destino: ${target}`);
    const plan = await planSetRole(db, { email, role, barberName });
    const show = (r: { role: string; barberName: string | null }) => `${r.role}${r.barberName ? ` (barbeiro ${r.barberName})` : ""}`;
    console.log(`Conta: ${plan.email}\nAntes:  ${show(plan.from)}\nDepois: ${show(plan.to)}`);
    for (const w of plan.warnings) console.log(`Atenção: ${w}`);
    if (plan.unchanged) {
      console.log("Nada muda.");
    } else if (await confirm("Digite SIM para gravar:", "SIM")) {
      await applySetRole(db, { email, role, barberName });
      console.log("Pronto. A pessoa vê a mudança no próximo carregamento da página.");
    } else {
      console.log("Cancelado. Nada foi gravado.");
    }
  } catch (error) {
    if (error instanceof SetRoleError) {
      console.error(`Erro: ${error.message}`);
      process.exitCode = 1;
    } else {
      throw error;
    }
  } finally {
    await db.$disconnect();
  }
}

void main();
