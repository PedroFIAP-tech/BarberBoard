// POST /api/lista-espera/tick → reavalia os prazos da lista de espera (vez de 30 min vencida passa para o
// próximo; dia que passou expira). Chamado a cada 5 min pelo GitHub Actions (.github/workflows/
// waitlist-tick.yml), porque o cron da Vercel no plano Hobby roda só 1x por dia. Protegido pelo segredo
// WAITLIST_CRON_SECRET no cabeçalho Authorization: Bearer <segredo>. As telas também reavaliam ao abrir.

import { timingSafeEqual } from "node:crypto";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { processDueOffers } from "@/server/waitlist";

function authorized(header: string | null): boolean {
  const secret = process.env.WAITLIST_CRON_SECRET?.trim();
  if (!secret || secret.length < 32 || !header?.startsWith("Bearer ")) return false;
  const given = Buffer.from(header.slice("Bearer ".length).trim());
  const expected = Buffer.from(secret);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request: Request) {
  if (!authorized(request.headers.get("authorization"))) return Response.json({ error: "Não autorizado." }, { status: 401 });
  try {
    const expired = await processDueOffers(getDb(), new Date());
    return Response.json({ ok: true, expired }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    logActionError("lista-espera", "tick", error);
    return Response.json({ error: "Falhou." }, { status: 500 });
  }
}
