"use client";

// Agenda atualiza sozinha: a cada ~30 s com a aba visível e ao voltar o foco para a aba. Pausa
// enquanto o barbeiro arrasta um bloco ou tem um painel aberto (nada some da mão dele).
// router.refresh() mantém o estado dos Client Components (formulário aberto continua preenchido).

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export const REFRESH_MS = 30_000;
/** Foco e visibilitychange chegam juntos ao voltar para a aba: um refresh só. */
const MIN_GAP_MS = 2_000;

export function useAutoRefresh(paused: boolean) {
  const router = useRouter();
  const pausedRef = useRef(paused);
  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  useEffect(() => {
    let last = Date.now();
    const refresh = () => {
      if (pausedRef.current || document.visibilityState !== "visible") return;
      if (Date.now() - last < MIN_GAP_MS) return;
      last = Date.now();
      router.refresh();
    };
    const timer = setInterval(refresh, REFRESH_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [router]);
}

/** Para as visões sem grade (Mês e Lista). */
export function AutoRefresh() {
  useAutoRefresh(false);
  return null;
}
