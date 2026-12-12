// Marca da barbearia: o logo "PH" (public/logo-ph.png, círculo preto com o monograma branco) com um
// anel discreto para não sumir no topo preto. Decorativo: o nome vem escrito ao lado.

import Image from "next/image";
import { cn } from "@/lib/utils";

export const LOGO_SRC = "/logo-ph.png";

export function BrandMark({ size = 76, className }: { size?: number; className?: string }) {
  return (
    <span style={{ width: size, height: size }} className={cn("inline-flex shrink-0 overflow-hidden rounded-full border border-contorno", className)}>
      <Image src={LOGO_SRC} alt="" width={size} height={size} priority className="size-full object-cover" />
    </span>
  );
}
