// Clientes (puro): quem sumiu, quem é novo no mês e os textos curtos da lista.
// Dias como "aaaa-mm-dd" (Brasília), sem Date.now.

import { isValidDayKey } from "@/lib/dates";

/** A partir de quantos dias sem vir o cliente conta como "sumido". */
export const MISSING_DAYS = 60;

const MONTHS_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

function toUtc(key: string): number {
  if (!isValidDayKey(key)) throw new Error(`Dia inválido: ${key}`);
  const [y, m, d] = key.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Dias de `from` até `to` (negativo se `to` for antes). */
export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / 86_400_000);
}

/** Sumido: já veio alguma vez e a última visita foi há MISSING_DAYS dias ou mais. */
export function isMissing(lastVisitKey: string | null, todayKey: string, days = MISSING_DAYS): boolean {
  return lastVisitKey !== null && daysBetween(lastVisitKey, todayKey) >= days;
}

/** Novo no mês: a primeira visita foi no mês; sem visita nenhuma, o cadastro foi no mês. */
export function isNewInMonth({ firstVisitKey, createdKey }: { firstVisitKey: string | null; createdKey: string }, monthKey: string): boolean {
  return (firstVisitKey ?? createdKey).slice(0, 7) === monthKey;
}

/** "12/dez" (mesmo ano) ou "12/dez/2025". */
export function shortDayLabel(key: string, todayKey: string): string {
  toUtc(key);
  const [y, m, d] = key.split("-");
  const base = `${d}/${MONTHS_SHORT[Number(m) - 1]}`;
  return y === todayKey.slice(0, 4) ? base : `${base}/${y}`;
}

/** "Última visita hoje", "ontem", "12/dez"; sem visita: "Ainda não veio". */
export function lastVisitLabel(lastVisitKey: string | null, todayKey: string): string {
  if (lastVisitKey === null) return "Ainda não veio";
  const days = daysBetween(lastVisitKey, todayKey);
  if (days === 0) return "Última visita hoje";
  if (days === 1) return "Última visita ontem";
  return `Última visita ${shortDayLabel(lastVisitKey, todayKey)}`;
}

/** "primeira vez", "2 visitas"... (0 → "nenhuma visita"). */
export function visitsLabel(count: number): string {
  if (count <= 0) return "nenhuma visita";
  if (count === 1) return "primeira vez";
  return `${count} visitas`;
}

/** Mensagem curta para chamar o cliente no WhatsApp (só o primeiro nome). */
export function whatsAppMessage(name: string, shopName: string, missing: boolean): string {
  const first = name.trim().split(/\s+/)[0] ?? "";
  const hello = first ? `Oi, ${first}!` : "Oi!";
  return missing
    ? `${hello} Aqui é da ${shopName}. Faz tempo que você não aparece. Bora marcar um horário?`
    : `${hello} Aqui é da ${shopName}.`;
}
