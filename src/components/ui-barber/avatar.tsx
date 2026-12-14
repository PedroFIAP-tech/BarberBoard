// Avatar redondo do barbeiro: a inicial hoje; a foto (photoUrl) entra no MESMO círculo, sem mudar o
// layout. "Todos" usa o ícone de pessoas. Sem regra de negócio.

import { Users } from "lucide-react";
import { cn } from "@/lib/utils";

const SIZE = {
  sm: "size-8 text-base",
  md: "size-12 text-[22px]",
} as const;

export function Avatar({
  name,
  photoUrl = null,
  size = "md",
  all = false,
  dashed = false,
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
  className?: string;
}) {
  const base = cn("flex shrink-0 items-center justify-center rounded-full", SIZE[size], className);
  if (dashed) return <span aria-hidden className={cn(base, "border-2 border-dashed border-campo")} />;
  if (photoUrl) return <span aria-hidden className={cn(base, "bg-topo bg-cover bg-center")} style={{ backgroundImage: `url(${JSON.stringify(photoUrl)})` }} />;
  return (
    <span aria-hidden className={cn(base, "bg-topo font-condensed font-bold text-tinta")}>
      {all ? <Users className={size === "sm" ? "size-4" : "size-6"} /> : (name?.trim()[0] ?? "").toUpperCase()}
    </span>
  );
}
