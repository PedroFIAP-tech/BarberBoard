// "O que mudou" no Mês a mês (puro): uma frase curta comparando o mês com o anterior, a partir
// dos valores que a tabela já mostra (monthly.monthlyTable). Sem opinião: só fatos dos números.

import type { MonthlyValues } from "./monthly";

/** "R$ 52" (reais inteiros, arredondados). */
function reais(cents: number): string {
  return `R$ ${Math.round(cents / 100).toLocaleString("pt-BR")}`;
}

/**
 * Frases sobre o mês `current` comparado ao `previous` (null = sem mês anterior na tabela).
 * Vazio quando o mês não tem movimento.
 */
export function monthChangeNotes(current: MonthlyValues, previous: MonthlyValues | null): string[] {
  if (current.totalCents === 0 && current.clients === 0) return [];
  const notes: string[] = [];

  if (previous && previous.totalCents > 0) {
    const pct = Math.round(((current.totalCents - previous.totalCents) * 100) / previous.totalCents);
    notes.push(pct === 0 ? "Entrou o mesmo que no mês anterior." : `Entrou ${Math.abs(pct)}% a ${pct > 0 ? "mais" : "menos"} que no mês anterior.`);
  }

  if (current.recurrenceCents > 0 && current.totalCents > 0) {
    const share = Math.round((current.recurrenceCents * 100) / current.totalCents);
    notes.push(`A recorrência do clube é ${share}% do que entrou.`);
  }

  if (previous && previous.clients > 0 && current.clients > 0) {
    const [before, now] = [Math.round(previous.tmGeneralCents / 100), Math.round(current.tmGeneralCents / 100)];
    if (now > before) notes.push(`O ticket geral subiu de ${reais(previous.tmGeneralCents)} pra ${reais(current.tmGeneralCents)}.`);
    else if (now < before) notes.push(`O ticket geral caiu de ${reais(previous.tmGeneralCents)} pra ${reais(current.tmGeneralCents)}.`);
    else notes.push(`O ticket geral ficou em ${reais(current.tmGeneralCents)}.`);
  }
  return notes;
}
