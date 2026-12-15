"use client";

// Formulário "Seus dados" do Confirmar. Funciona sem JavaScript (Server Action com useActionState);
// com JavaScript, o botão trava enquanto envia (o requestId impede dois agendamentos mesmo assim).

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { createBookingAction, type ConfirmState } from "@/app/(cliente)/agendar/actions";
import { LegalLinks } from "@/components/client/legal";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { Notice } from "@/components/ui-barber/notice";
import { cn } from "@/lib/utils";

export type ConfirmHidden = { requestId: string; chave: string; servico: string; barbeiro: string; tantoFaz: boolean; dia: string; hora: string };

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={bigActionClass("primaria")}>
      {pending ? "Agendando…" : "Confirmar agendamento"}
    </button>
  );
}

export function ConfirmForm({
  hidden,
  account,
}: {
  hidden: ConfirmHidden;
  /** Cliente logado: nome e WhatsApp do cadastro (WhatsApp vazio = pede aqui). */
  account: { name: string; whatsappDisplay: string | null } | null;
}) {
  const [state, action] = useActionState<ConfirmState, FormData>(createBookingAction, {});
  const v = state.values;
  return (
    <form action={action} className="space-y-6">
      {Object.entries({ ...hidden, tantoFaz: hidden.tantoFaz ? "1" : "" }).map(([k, val]) => (
        <input key={k} type="hidden" name={k} value={val} />
      ))}

      <section aria-labelledby="seus-dados" className="space-y-3.5">
        <h2 id="seus-dados" className="text-2xl font-bold">
          Seus dados
        </h2>
        {account ? (
          <div className="rounded-md border border-linha bg-cartao p-4">
            <div className="font-semibold">{account.name}</div>
            {account.whatsappDisplay && <div className="text-tinta-2">{account.whatsappDisplay}</div>}
            <p className="mt-1 text-sm text-tinta-2">Do seu cadastro. Para mudar, vá em Conta.</p>
          </div>
        ) : (
          <label className="block">
            <span className="mb-1.5 block font-semibold">Nome</span>
            <input name="nome" required minLength={2} maxLength={80} autoComplete="name" defaultValue={v?.nome} className={cn(fieldClass, "h-[52px] text-[1.0625rem]")} />
          </label>
        )}
        {(!account || !account.whatsappDisplay) && (
          <label className="block">
            <span className="mb-1.5 block font-semibold">WhatsApp</span>
            <input
              name="whatsapp"
              required
              inputMode="tel"
              autoComplete="tel"
              placeholder="(11) 98765-4321"
              defaultValue={v?.whatsapp}
              aria-describedby="zap-dica"
              className={cn(fieldClass, "h-[52px] text-[1.0625rem]")}
            />
            <span id="zap-dica" className="mt-1.5 block text-sm text-tinta-2">
              {account ? "Para a barbearia falar com você sobre o horário." : "Sem cadastro: só nome e WhatsApp. A gente te lembra do horário por aqui."}
            </span>
          </label>
        )}
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" name="lembrar" value="1" defaultChecked={v ? v.lembrar : true} className="size-[22px] accent-acao" />
          <span>Me lembrar 1 hora antes</span>
        </label>
      </section>

      {state.error && <Notice tone="erro">{state.error}</Notice>}

      <div className="space-y-2.5">
        <Submit />
        <p className="text-center text-sm text-tinta-2">Dá pra cancelar ou remarcar depois, em Meus horários.</p>
        <LegalLinks lead="Ao confirmar, você concorda com os termos de uso e a política de privacidade." />
      </div>
    </form>
  );
}
