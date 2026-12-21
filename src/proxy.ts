// Proxy (antigo middleware do Next):
// 1. renova a sessão do Supabase Auth nos cookies (quando o Supabase está configurado);
// 2. quem abre /b/* sem nenhum cookie de sessão vai para /entrar.
// É só atalho: a verificação de papel (BARBER/OWNER/ADMIN) é feita no servidor, em requireStaff() no
// layout de /b e em cada Server Action.

import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (url && key) {
    const supabase = createServerClient(url, key, {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list) => {
          for (const { name, value } of list) request.cookies.set(name, value);
          response = NextResponse.next({ request });
          for (const { name, value, options } of list) response.cookies.set(name, value, options);
        },
      },
    });
    await supabase.auth.getUser(); // renova o token, se preciso
  }

  if (request.nextUrl.pathname === "/b" || request.nextUrl.pathname.startsWith("/b/")) {
    const hasSession = request.cookies.getAll().some((c) => c.name === "bb_dev_session" || (c.name.startsWith("sb-") && c.name.includes("auth-token")));
    if (!hasSession) {
      const login = request.nextUrl.clone();
      login.pathname = "/entrar";
      login.search = "?area=barbeiro";
      return NextResponse.redirect(login);
    }
  }
  return response;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.webmanifest|.*\\.(?:png|jpg|svg|webp|ico)$).*)"] };
