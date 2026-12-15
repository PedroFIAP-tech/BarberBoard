"use client";

// Agenda atualiza sozinha: a cada ~30 s com a aba visível e ao voltar o foco para a aba. Pausa
// enquanto o barbeiro arrasta um bloco ou tem um painel aberto (nada some da mão dele).
// router.refresh() mantém o estado dos Client Components (formulário aberto continua preenchido).

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";

export const REFRESH_MS = 30_000;
/** Foco e visibilitychange chegam juntos ao voltar para a aba: um refresh só. */
const MIN_GAP_MS = 2_000;

/**
 * Chama `onTick` a cada ~30 s com a aba visível e ao voltar para ela, fora das pausas. É o relógio da
 * Agenda e das notificações (components/notifications).
 */
export function useTick(onTick: () => void, paused = false) {
  const latest = useRef({ onTick, paused });
  useEffect(() => {
    latest.current = { onTick, paused };
  }, [onTick, paused]);

  useEffect(() => {
    let last = Date.now();
    const tick = () => {
      if (latest.current.paused || document.visibilityState !== "visible") return;
      if (Date.now() - last < MIN_GAP_MS) return;
      last = Date.now();
      latest.current.onTick();
    };
    const timer = setInterval(tick, REFRESH_MS);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
}

export function useAutoRefresh(paused: boolean) {
  const router = useRouter();
  useTick(() => router.refresh(), paused);
}

/** Para as visões sem grade (Mês e Lista). */
export function AutoRefresh() {
  useAutoRefresh(false);
  return null;
}
