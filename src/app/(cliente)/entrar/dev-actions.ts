"use server";

// Entrar e sair com o DevAuth (só quando devAuthEnabled(): variável + banco local + fora da Vercel).

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { DEV_SESSION_COOKIE, devAuthEnabled } from "@/server/auth/dev-auth";
import { DEV_USERS, type DevUserKey } from "@/server/auth/dev-users";

export async function devSignIn(formData: FormData) {
  if (!devAuthEnabled()) throw new Error("DevAuth desligado.");
  const key = formData.get("como");
  if (typeof key !== "string" || !(key in DEV_USERS)) throw new Error("Usuário de teste inválido.");
  const user = DEV_USERS[key as DevUserKey];
  (await cookies()).set(DEV_SESSION_COOKIE, user.id, { httpOnly: true, sameSite: "lax", path: "/" });
  redirect(user.role === "CLIENT" ? "/meus-horarios" : "/b/caixa");
}

export async function devSignOut() {
  (await cookies()).delete(DEV_SESSION_COOKIE);
  redirect("/");
}
