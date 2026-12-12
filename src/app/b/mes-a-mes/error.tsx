"use client";

import { RouteError } from "@/components/route-error";

export default function MesamesError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <RouteError title="Não foi possível abrir o mês a mês" description="Verifique a conexão e tente de novo." reset={reset} />;
}
