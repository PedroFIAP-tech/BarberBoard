"use client";

// Nome e WhatsApp do cliente (tela Conta). Funciona sem JavaScript (useActionState).

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { saveAccountAction, type AccountState } from "@/app/(cliente)/conta/actions";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { Notice } from "@/components/ui-barber/notice";
import { cn } from "@/lib/utils";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={bigActionClass("primaria")}>
      {pending ? "Salvando…" : "Salvar"}
    </button>
  );
}

export function AccountForm({ name, whatsapp }: { name: string; whatsapp: string }) {
  const [state, action] = useActionState<AccountState, FormData>(saveAccountAction, {});
  return (
    <form action={action} className="space-y-4">
      <label className="block">
        <span className="mb-1.5 block font-semibold">Nome</span>
        <input name="nome" required minLength={2} maxLength={80} autoComplete="name" defaultValue={state.values?.nome ?? name} className={cn(fieldClass, "h-[52px] text-[1.0625rem]")} />
      </label>
      <label className="block">
        <span className="mb-1.5 block font-semibold">WhatsApp</span>
        <input
          name="whatsapp"
          required
          inputMode="tel"
          autoComplete="tel"
          placeholder="(11) 98765-4321"
          defaultValue={state.values?.whatsapp ?? whatsapp}
          className={cn(fieldClass, "h-[52px] text-[1.0625rem]")}
        />
        <span className="mt-1.5 block text-sm text-tinta-2">Para a barbearia falar com você sobre os horários.</span>
      </label>
      {state.error && <Notice tone="erro">{state.error}</Notice>}
      {state.saved && <Notice>Dados salvos.</Notice>}
      <Submit />
    </form>
  );
}
