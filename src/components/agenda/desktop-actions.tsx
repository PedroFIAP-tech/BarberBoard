"use client";

// Lateral do desktop: Novo agendamento · Encaixe agora · Bloquear (no celular é o botão +). Abre o
// mesmo painel da grade, por um evento da janela.

import { BigActionButton } from "@/components/ui-barber/buttons";
import { AGENDA_ACTION_EVENT, type AgendaActionKind } from "./agenda-panel";

const ACTIONS: { kind: AgendaActionKind; label: string; tone: "primaria" | "escura" | "contorno" }[] = [
  { kind: "novo", label: "Novo agendamento", tone: "primaria" },
  { kind: "encaixe", label: "Encaixe agora", tone: "escura" },
  { kind: "bloquear", label: "Bloquear", tone: "contorno" },
];

export function DesktopActions() {
  return (
    <div className="space-y-2">
      {ACTIONS.map((a) => (
        <BigActionButton key={a.kind} tone={a.tone} onClick={() => window.dispatchEvent(new CustomEvent(AGENDA_ACTION_EVENT, { detail: a.kind }))}>
          {a.label}
        </BigActionButton>
      ))}
    </div>
  );
}
