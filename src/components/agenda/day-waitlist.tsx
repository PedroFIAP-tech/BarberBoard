// Lista de espera do dia na Agenda (visão Dia e Lista): posição, cliente, serviço, barbeiro pedido e
// quem está com a vez (até que horas). Só leitura: quem mexe na lista é o cliente.

import { Notice, StatusBadge } from "@/components/ui-barber/notice";
import { SectionTitle } from "@/components/ui-barber/screen-top";
import { formatTimeBR } from "@/lib/dates";
import type { DayWaitlistItem } from "@/server/waitlist";

export function DayWaitlist({ items }: { items: DayWaitlistItem[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-labelledby="lista-espera-dia" data-lista-espera-dia className="space-y-2">
      <SectionTitle id="lista-espera-dia">Lista de espera ({items.length})</SectionTitle>
      <ol className="border-t border-linha">
        {items.map((w) => (
          <li key={w.id} className="flex items-start gap-3 border-b border-linha py-3">
            <span className="w-7 shrink-0 font-condensed text-2xl leading-none font-bold tabular-nums">{w.position}º</span>
            <div className="min-w-0 flex-1">
              <p className="font-semibold wrap-anywhere">{w.customerName}</p>
              <p className="text-tinta-2">
                {w.serviceName}, {w.barberName ? `com ${w.barberName}` : "qualquer barbeiro"}
              </p>
              {w.offer && (
                <p className="mt-1">
                  {w.offer.mode === "QUEUE"
                    ? `Com a vez: ${w.offer.time} com ${w.offer.barberName}, responde até ${formatTimeBR(w.offer.deadline)}`
                    : `Oferecido ${w.offer.time} com ${w.offer.barberName}: o primeiro que aceitar leva`}
                </p>
              )}
            </div>
            <StatusBadge tone={w.offer ? "alerta" : "neutro"} className="shrink-0">
              {w.statusLabel}
            </StatusBadge>
          </li>
        ))}
      </ol>
      <Notice tone="neutro">Quando um horário deste dia vagar, quem está na fila recebe o aviso no celular e o primeiro tem 30 min para aceitar.</Notice>
    </section>
  );
}
