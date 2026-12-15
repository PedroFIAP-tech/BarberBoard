// Aviso em caixa: aviso (atenção), erro (falta/erro) ou neutro (orientação).

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type NoticeTone = "aviso" | "erro" | "neutro";

const TONE: Record<NoticeTone, string> = {
  aviso: "border-contorno bg-cartao-alto text-tinta",
  erro: "border-alerta bg-alerta-fundo text-tinta",
  neutro: "border-linha bg-cartao text-tinta",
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
    <div role={tone === "erro" ? "alert" : "status"} className={cn("space-y-2 rounded-xl border px-4 py-3", TONE[tone], className)}>
      {title && <p className="font-semibold">{title}</p>}
      {children && <div className={cn("text-base", tone === "neutro" && "text-tinta-2")}>{children}</div>}
      {action}
    </div>
  );
}

/** Selo de situação (ex.: "Em dia", "Vence em 2 dias", "Atrasado"). */
export function StatusBadge({ tone = "neutro", children, className }: { tone?: "neutro" | "ok" | "alerta"; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.8125rem] font-semibold whitespace-nowrap",
        tone === "alerta" ? "border-alerta bg-alerta-fundo text-tinta" : tone === "ok" ? "border-linha bg-linha text-tinta" : "border-contorno text-tinta-2",
        className,
      )}
    >
      {children}
    </span>
  );
}
