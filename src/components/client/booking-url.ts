// Endereços do fluxo de agendar: tudo pela URL (?servico=&barbeiro=&dia=&hora=&remarcar=), para
// funcionar sem JavaScript e com o "voltar" do celular.

export type BookingParams = { servico?: string; barbeiro?: string; dia?: string; hora?: string; remarcar?: string; erro?: string };

export function bookingHref(path: "/agendar" | "/agendar/confirmar", params: BookingParams): string {
  const q = new URLSearchParams();
  for (const key of ["servico", "barbeiro", "dia", "hora", "remarcar", "erro"] as const) {
    const v = params[key];
    if (v && !(key === "barbeiro" && v === "any")) q.set(key, v);
  }
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/** Primeiro valor de um parâmetro de busca. */
export const one = (v: string | string[] | undefined): string | undefined => (Array.isArray(v) ? v[0] : v);
