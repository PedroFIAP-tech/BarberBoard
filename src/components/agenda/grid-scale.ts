// Escala da grade da Agenda. As contas são em "px de base" (2 por minuto, o tamanho do celular) e viram
// CSS com bp(), que multiplica pela variável --agenda-scale do globals.css: 1px no celular e 1.125px no
// desktop do barbeiro, a mesma proporção da letra (os limites como "bloco curto" continuam valendo).
// Assim o servidor já desenha no tamanho certo, sem pulo ao hidratar. Gestos (toque, arrastar, rolar)
// leem a escala da tela na hora com agendaScale().

/** Altura de 1 minuto, em px de base. */
export const PX_PER_MIN = 2;

/** Medida em px de base → CSS na escala da tela. */
export const bp = (basePx: number): string => `calc(${basePx} * var(--agenda-scale))`;

/** Escala atual da grade (1 no celular, 1.125 no desktop do barbeiro). Só no navegador. */
export function agendaScale(): number {
  const el = document.querySelector("[data-agenda-grade]") ?? document.documentElement;
  return parseFloat(getComputedStyle(el).getPropertyValue("--agenda-scale")) || 1;
}

/** Px por minuto na tela agora (para converter a posição do ponteiro em minuto). */
export const screenPxPerMin = (): number => PX_PER_MIN * agendaScale();
