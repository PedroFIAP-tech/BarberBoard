// GET /b/numeros/exportar?periodo=&data=&recorte= → .xlsx dos Números (só o dono).
// Sem sessão: 401; sessão que não é OWNER: 403 (o proxy já manda quem não tem cookie para /entrar).

import type { NextRequest } from "next/server";
import { periodFromParams } from "@/domain/periods";
import { toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { hasOwnerAccess } from "@/domain/roles";
import { getSession } from "@/server/auth/session";
import { ensureRecurringExpenses } from "@/server/expenses";
import { buildNumbersWorkbook } from "@/server/export-xlsx";
import { listActiveBarbers } from "@/server/numbers";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return new Response("Entre para exportar.", { status: 401 });
  if (!hasOwnerAccess(session.role)) return new Response("Só o dono exporta os números.", { status: 403 });

  const params = request.nextUrl.searchParams;
  const today = toDayKeyBR(new Date());
  const period = periodFromParams({ periodo: params.get("periodo") ?? undefined, data: params.get("data") ?? undefined }, today);
  try {
    const db = getDb();
    const barbers = await listActiveBarbers(db);
    const barberId = barbers.find((b) => b.id === params.get("recorte"))?.id ?? null;
    await ensureRecurringExpenses(db, today);
    const { buffer, fileName } = await buildNumbersWorkbook(db, { period, barberId, today });
    return new Response(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${fileName}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    logActionError("numeros", "exportar xlsx", error);
    return new Response("Não foi possível gerar a planilha agora. Tente de novo.", { status: 500 });
  }
}
