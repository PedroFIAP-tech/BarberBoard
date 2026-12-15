// Peças de formulário das telas de entrada (Despesas, Catálogo, Horários, Taxas, Clube, Clientes).
// Só visual: chave liga/desliga, campo com rótulo, pílula de escolha e o aviso de ok/erro da URL.

import type { ComponentProps, ReactNode } from "react";
import { Notice } from "@/components/ui-barber/notice";
import { cn } from "@/lib/utils";

/** Chave liga/desliga (checkbox nativo com role="switch": funciona sem JavaScript). */
export const switchClass = cn(
  "relative h-7 w-12 shrink-0 cursor-pointer appearance-none rounded-full border border-campo bg-cartao transition-colors",
  "checked:border-acao checked:bg-acao disabled:cursor-not-allowed disabled:opacity-50",
  "before:absolute before:top-0.5 before:left-0.5 before:size-5.5 before:rounded-full before:bg-tinta-2 before:transition-transform",
  "checked:before:translate-x-5 checked:before:bg-acao-tinta",
);

export function Switch(props: Omit<ComponentProps<"input">, "type" | "role">) {
  return <input type="checkbox" role="switch" {...props} className={cn(switchClass, props.className)} />;
}

/** Linha "título + apoio ... chave", com toque de 44 px. */
export function SwitchRow({ title, hint, className, ...props }: { title: ReactNode; hint?: ReactNode } & Omit<ComponentProps<"input">, "type" | "role" | "title">) {
  return (
    <label className={cn("flex min-h-11 cursor-pointer items-center justify-between gap-3", className)}>
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
        {hint && <span className="block text-sm text-tinta-2">{hint}</span>}
      </span>
      <Switch {...props} />
    </label>
  );
}

/** Campo com rótulo em cima (e "(opcional)" em tinta-2). */
export function Field({ label, optional = false, hint, children, className }: { label: string; optional?: boolean; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn("block space-y-1.5", className)}>
      <span className="block font-semibold">
        {label} {optional && <span className="font-normal text-tinta-2">(opcional)</span>}
      </span>
      {children}
      {hint && <span className="block text-sm text-tinta-2">{hint}</span>}
    </label>
  );
}

/** Pílula de escolha de 44 px: escolhida = clara; senão contorno. */
export const chipClass = (selected: boolean, className?: string) =>
  cn(
    "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-full px-4 text-[0.9375rem] transition-colors",
    selected ? "bg-acao font-semibold text-acao-tinta" : "border border-campo text-tinta hover:bg-cartao",
    className,
  );

/** Aviso de ok/erro que as actions mandam pela URL (?ok= / ?erro= / ?aviso=). */
export function FlashNotice({ ok, erro, aviso }: { ok?: string | string[]; erro?: string | string[]; aviso?: string | string[] }) {
  const text = (v?: string | string[]) => (typeof v === "string" && v ? v : null);
  return (
    <>
      {text(ok) && <Notice>{text(ok)}</Notice>}
      {text(aviso) && <Notice tone="aviso">{text(aviso)}</Notice>}
      {text(erro) && <Notice tone="erro">{text(erro)}</Notice>}
    </>
  );
}
