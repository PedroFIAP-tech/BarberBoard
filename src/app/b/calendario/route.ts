// GET /b/calendario?mes=aaaa-mm&barbeiro=<id>|todos → { days: { "aaaa-mm-dd": lotação } }.
// A lotação que o calendário do barbeiro mostra em cada mês aberto (a mesma da Agenda). Só a equipe.

import type { NextRequest } from "next/server";
import { ALL_BARBERS } from "@/components/agenda/agenda-url";
import { isValidMonthKey } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { logActionError } from "@/lib/log";
import { getDaysLoad, loadDayKeys } from "@/server/agenda";
import { getSession, isStaff } from "@/server/auth/session";

export async function GET(request: NextRequest) {
  if (!isStaff(await getSession())) return Response.json({ error: "Só a equipe." }, { status: 403 });
  const month = request.nextUrl.searchParams.get("mes");
  if (!isValidMonthKey(month)) return Response.json({ error: "Mês inválido." }, { status: 400 });
  const wanted = request.nextUrl.searchParams.get("barbeiro") ?? ALL_BARBERS;
  try {
    const db = getDb();
    const barbers = await db.barber.findMany({ where: { active: true, ...(wanted === ALL_BARBERS ? {} : { id: wanted }) }, select: { id: true } });
    const days = await getDaysLoad(db, { dayKeys: loadDayKeys(month), barberIds: barbers.map((b) => b.id), now: new Date() });
    return Response.json({ days }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    logActionError("agenda", "lotação do calendário", error);
    return Response.json({ error: "Não foi possível ler a lotação." }, { status: 500 });
  }
}
