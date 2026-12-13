"use client";

// Toast escuro no rodapé, com "Desfazer" (~6 s). Anunciado ao leitor de tela (aria-live).

import { useEffect } from "react";

export const TOAST_MS = 6000;

export function Toast({
  message,
  onUndo,
  onClose,
  undoing = false,
}: {
  message: string | null;
  onUndo?: () => void;
  onClose: () => void;
  undoing?: boolean;
}) {
  useEffect(() => {
    if (!message || undoing) return;
    const timer = setTimeout(onClose, TOAST_MS);
    return () => clearTimeout(timer);
  }, [message, onClose, undoing]);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--bottom-nav-h)+0.75rem)] z-30 flex justify-center px-4 lg:left-60"
    >
      {message && (
        <div data-surface="topo" className="pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-xl border border-contorno bg-cartao-alto py-2 pr-2 pl-4 text-tinta">
          <p className="min-w-0 flex-1 text-base">{message}</p>
          {onUndo && (
            <button
              type="button"
              onClick={onUndo}
              disabled={undoing}
              className="min-h-11 shrink-0 rounded-full px-4 font-semibold text-tinta underline underline-offset-4 hover:bg-tinta/10 disabled:opacity-60"
            >
              {undoing ? "Desfazendo…" : "Desfazer"}
            </button>
          )}
          <button type="button" onClick={onClose} aria-label="Fechar aviso" className="min-h-11 min-w-11 shrink-0 rounded-full text-tinta-topo hover:bg-tinta/10">
            ×
          </button>
        </div>
      )}
    </div>
  );
}
