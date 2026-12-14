"use client";

// Painel por cima da tela (embaixo no celular, centralizado no desktop), com o <dialog> nativo:
// foco preso dentro, Esc fecha, fundo escurecido e o foco volta para quem abriu. Sem regra de negócio.

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Sheet({ open, onClose, title, children, className }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        // Toque no fundo escurecido (fora do conteúdo) fecha.
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        "m-0 mt-auto w-full max-w-none rounded-t-xl border border-contorno bg-cartao p-0 text-tinta backdrop:bg-topo/70",
        "sm:m-auto sm:max-w-md sm:rounded-xl",
        className,
      )}
    >
      {open && (
        <div className="max-h-[85dvh] overflow-y-auto px-4 pt-3 pb-[calc(env(safe-area-inset-bottom)+1rem)]">
          <div className="mb-3 flex items-start gap-2">
            <h2 id={titleId} className="min-w-0 flex-1 pt-2 text-titulo font-bold">
              {title}
            </h2>
            <button type="button" onClick={onClose} aria-label="Fechar" className="-mr-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-tinta-2 hover:bg-tinta/10">
              <X aria-hidden className="size-5" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
  );
}
