// Aviso em faixa: latão (atenção), couro (falta/erro) ou neutro (orientação).

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type NoticeTone = "latao" | "couro" | "neutro";

const TONE: Record<NoticeTone, string> = {
  latao: "border-latao bg-latao-claro text-latao-texto",
  couro: "border-couro bg-couro-claro text-couro",
  neutro: "border-linha bg-toalha text-carvao",
};

export function Notice({
  tone = "neutro",
  title,
  children,
  action,
  className,
}: {
  tone?: NoticeTone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div role={tone === "couro" ? "alert" : "status"} className={cn("space-y-2 rounded-md border-l-4 px-4 py-3", TONE[tone], className)}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={cn("text-base", tone === "neutro" && "text-navalha-texto")}>{children}</div>}
      {action}
    </div>
  );
}
