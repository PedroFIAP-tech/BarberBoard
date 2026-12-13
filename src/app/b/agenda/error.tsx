"use client";

import { RouteError } from "@/components/route-error";

export default function AgendaError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <RouteError
      title="Não foi possível abrir a agenda"
      description="Verifique a conexão e tente de novo."
      reset={reset}
    />
  );
}
