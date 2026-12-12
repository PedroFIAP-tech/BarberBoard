"use client";

// Roda uma action da Agenda: guarda o erro para mostrar e, quando a action abre uma comanda, vai
// para ela. Os botões ficam desabilitados enquanto salva (toque duplo não repete o envio).

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { AgendaActionResult } from "@/app/b/agenda/actions";

export function useAgendaAction() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  function run(fn: () => Promise<AgendaActionResult>, onOk?: () => void) {
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const r = await fn();
      if (!r.ok) {
        setError(r.error);
        return;
      }
      onOk?.();
      if (r.comandaId) router.push(`/b/comanda/${r.comandaId}`);
      else setMessage(r.message);
    });
  }

  return { pending, error, message, run, clear: () => setError(null) };
}
