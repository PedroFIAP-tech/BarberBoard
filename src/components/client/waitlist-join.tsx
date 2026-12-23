"use client";

// "Entrar na lista de espera deste dia" (Agendar, dia sem horário livre). A lista exige os avisos no
// celular ligados neste aparelho (é por eles que avisamos quando liberar) e nome + WhatsApp (com conta,
// vêm do cadastro). Funciona com o mesmo botão de avisos das outras telas.

import { useActionState, useState } from "react";
import { useFormStatus } from "react-dom";
import { joinWaitlistAction, type JoinWaitlistState } from "@/app/(cliente)/lista-espera/actions";
import { PushToggle, type PushStatus } from "@/components/push/push-toggle";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { Notice } from "@/components/ui-barber/notice";
import { cn } from "@/lib/utils";

function Submit({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending || disabled} className={bigActionClass("primaria")}>
      {pending ? "Entrando…" : "Entrar na lista de espera deste dia"}
    </button>
  );
}

export function WaitlistJoin({
  dayLabel,
  serviceId,
  barberId,
  dayKey,
  account,
}: {
  dayLabel: string;
  serviceId: string;
  /** "" = qualquer barbeiro. */
  barberId: string;
  dayKey: string;
  /** Com conta: nome e WhatsApp do cadastro (a lista usa o cadastro da conta). */
  account: { name: string; whatsappDisplay: string | null } | null;
}) {
  const [state, action] = useActionState<JoinWaitlistState, FormData>(joinWaitlistAction, {});
  const [push, setPush] = useState<PushStatus>({ on: false, endpoint: null });
  const v = state.values;

  return (
    <section aria-labelledby="lista-espera" data-lista-espera className="space-y-4 rounded-xl border border-contorno bg-cartao p-4">
      <div className="space-y-1">
        <h3 id="lista-espera" className="text-lg font-semibold">
          Lista de espera de {dayLabel}
        </h3>
        <p className="text-tinta-2">
          Se alguém desmarcar, avisamos no seu celular. Quem entrou antes tem a vez: 30 min para aceitar, senão passa para o próximo.
        </p>
      </div>

      <PushToggle audience="cliente" title="Primeiro, ligue os avisos no celular" onStatus={setPush} />

      <form action={action} className={cn("space-y-4", !push.on && "opacity-60")}>
        <input type="hidden" name="servico" value={serviceId} />
        <input type="hidden" name="barbeiro" value={barberId} />
        <input type="hidden" name="dia" value={dayKey} />
        <input type="hidden" name="endpoint" value={push.endpoint ?? ""} />
        {!account && (
          <label className="block">
            <span className="mb-1.5 block font-semibold">Nome</span>
            <input name="nome" required minLength={2} maxLength={80} autoComplete="name" defaultValue={v?.nome} disabled={!push.on} className={cn(fieldClass, "h-[52px] text-[17px]")} />
          </label>
        )}
        {!account && (
          <label className="block">
            <span className="mb-1.5 block font-semibold">WhatsApp</span>
            <input
              name="whatsapp"
              required
              inputMode="tel"
              autoComplete="tel"
              placeholder="(11) 98765-4321"
              defaultValue={v?.whatsapp}
              disabled={!push.on}
              className={cn(fieldClass, "h-[52px] text-[17px]")}
            />
          </label>
        )}
        {account && (
          <p className="text-tinta-2">
            Na lista como {account.name}
            {account.whatsappDisplay ? `, WhatsApp ${account.whatsappDisplay}` : ""}.
          </p>
        )}
        {state.error && <Notice tone="erro">{state.error}</Notice>}
        <Submit disabled={!push.on} />
        {!push.on && <p className="text-center text-sm text-tinta-2">Ligue os avisos acima para entrar na lista.</p>}
      </form>
    </section>
  );
}
