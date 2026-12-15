"use client";

// "Nova comanda" da tela Comandas: o mesmo encaixe agora da Agenda (abre a comanda na hora e vai para
// ela), num painel. Só hoje: em outro dia a tela mostra o link para hoje no lugar.

import { Plus } from "lucide-react";
import { useState } from "react";
import { WalkInNowForm } from "@/components/agenda/quick-forms";
import { BigActionButton } from "@/components/ui-barber/buttons";
import { Sheet } from "@/components/ui-barber/sheet";
import type { AgendaService } from "@/server/agenda";

export function NewComandaButton(props: { dayKey: string; barbers: { id: string; name: string }[]; barberId: string; services: AgendaService[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <BigActionButton onClick={() => setOpen(true)}>
        <Plus aria-hidden className="size-5" />
        Nova comanda
      </BigActionButton>
      <Sheet open={open} onClose={() => setOpen(false)} title="Nova comanda (encaixe agora)">
        {open && <WalkInNowForm {...props} onCancel={() => setOpen(false)} />}
      </Sheet>
    </>
  );
}
