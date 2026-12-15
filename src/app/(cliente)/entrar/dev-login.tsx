// Botões de entrada do DevAuth (desenvolvimento, prints e testes). Só renderiza quando o DevAuth
// está ligado; num deploy nunca aparece.

import { devAuthEnabled } from "@/server/auth/dev-auth";
import { DEV_USERS } from "@/server/auth/dev-users";
import { pillClass } from "@/components/ui-barber/buttons";
import { devSignIn } from "./dev-actions";

export function DevLogin() {
  if (!devAuthEnabled()) return null;
  return (
    <section aria-labelledby="dev-login" className="space-y-2 rounded-xl border border-contorno bg-cartao-alto p-4">
      <h2 id="dev-login" className="text-[1.375rem] leading-7 font-bold">
        Entrar para teste
      </h2>
      <p className="text-sm text-tinta-2">Só no ambiente local (DevAuth). Usuários fictícios do seed.</p>
      <div className="flex flex-wrap gap-2">
        {Object.entries(DEV_USERS).map(([key, user]) => (
          <form key={key} action={devSignIn}>
            <input type="hidden" name="como" value={key} />
            <button type="submit" className={pillClass("contorno")}>
              {user.label}
            </button>
          </form>
        ))}
      </div>
    </section>
  );
}
