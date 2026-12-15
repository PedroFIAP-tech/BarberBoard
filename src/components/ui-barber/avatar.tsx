// Avatar redondo do barbeiro: a inicial hoje; a foto (photoUrl) entra no MESMO círculo, sem mudar o
// layout. "Todos" usa o ícone de pessoas. Sem regra de negócio.

import { Users } from "lucide-react";
import { cn } from "@/lib/utils";

const SIZE = {
  xs: "size-5 text-xs",
  sm: "size-8 text-base",
  md: "size-12 text-[1.375rem]",
} as const;

export function Avatar({
  name,
  photoUrl = null,
  size = "md",
  all = false,
  dashed = false,
  raised = false,
  className,
}: {
  /** Nome do barbeiro (a inicial vem dele). */
  name?: string;
  /** Foto do barbeiro (fica para depois; o círculo já tem o tamanho certo). */
  photoUrl?: string | null;
  size?: keyof typeof SIZE;
  /** "Todos" os barbeiros. */
  all?: boolean;
  dashed?: boolean;
  /** Círculo visível sobre o topo preto ou o fundo (cinza com contorno), como fica com a foto. */
  raised?: boolean;
  className?: string;
}) {
  const base = cn("flex shrink-0 items-center justify-center rounded-full", SIZE[size], raised && "border border-contorno", className);
  const fill = raised ? "bg-linha" : "bg-topo";
  if (dashed) return <span aria-hidden className={cn(base, "border-2 border-dashed border-campo")} />;
  if (photoUrl) return <span aria-hidden className={cn(base, fill, "bg-cover bg-center")} style={{ backgroundImage: `url(${JSON.stringify(photoUrl)})` }} />;
  return (
    <span aria-hidden className={cn(base, fill, "font-condensed font-bold text-tinta")}>
      {all ? <Users className={size === "md" ? "size-6" : "size-4"} /> : (name?.trim()[0] ?? "").toUpperCase()}
    </span>
  );
}
