// GET /b/notificacoes → as notificações de quem está logado (contador e as mais novas). Lido a cada ~30 s
// pelo sininho, sem recarregar a tela. Só a equipe.

import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { getSession, isStaff } from "@/server/auth/session";
import { getNotificationFeed } from "@/server/notifications";

export async function GET() {
  const session = await getSession();
  if (!isStaff(session)) return Response.json({ error: "Só a equipe." }, { status: 403 });
  try {
    const feed = await getNotificationFeed(getDb(), session.userId, new Date());
    return Response.json(feed, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    logActionError("notificacoes", "ler", error);
    return Response.json({ error: "Não foi possível ler as notificações." }, { status: 500 });
  }
}
