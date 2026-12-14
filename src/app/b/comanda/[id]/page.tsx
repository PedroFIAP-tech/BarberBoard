import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { ComandaBoard } from "@/components/comanda/comanda-board";
import { StatusBadge } from "@/components/ui-barber/notice";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { formatDayShortBR, formatTimeBR, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { requireStaff } from "@/server/auth/session";
import { getComandaView, type ComandaView } from "@/server/comanda";
import { FORM_COLUMN } from "@/components/ui-barber/section-columns";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Comanda · Barbearia PH" };

export default function ComandaPage({ params }: PageProps<"/b/comanda/[id]">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop title="Comanda" compact />
          <p className="mt-6 text-tinta-2">Carregando a comanda…</p>
        </>
      }
    >
      <ComandaScreen params={params} />
    </Suspense>
  );
}

const ORIGIN_TEXT: Record<ComandaView["origin"], string> = {
  CLIENT_APP: "Agendou pelo app",
  BARBER: "Marcado pelo barbeiro",
  WALK_IN: "Encaixe sem horário",
};

function statusOf(view: ComandaView): { label: string; tone: "ok" | "neutro" } {
  if (view.status === "CLOSED") return { label: view.club ? "Finalizada no clube" : "Finalizada", tone: "neutro" };
  return { label: "Em atendimento", tone: "ok" };
}

async function ComandaScreen({ params }: { params: PageProps<"/b/comanda/[id]">["params"] }) {
  await requireStaff();
  const { id } = await params;
  await connection(); // "hoje" e desfazer no mesmo dia dependem do relógio
  const now = new Date();
  const view = await getComandaView(getDb(), { id, now });
  if (!view) notFound();

  const isToday = view.dayKey === toDayKeyBR(now);
  const when = `${isToday ? "Hoje" : formatDayShortBR(view.dayKey)}, ${formatTimeBR(view.performedAt)}, com ${view.barberName}.`;
  const status = statusOf(view);
  const agendaHref = `/b/agenda?dia=${view.dayKey}&barbeiro=${view.barberId}`;

  return (
    <div className={cn("space-y-6", FORM_COLUMN)}>
      <ScreenTop
        back={{ href: agendaHref, label: "Agenda" }}
        title={view.customerName ?? "Cliente sem nome"}
        aside={<StatusBadge tone={status.tone}>{status.label}</StatusBadge>}
      >
        <div className="text-tinta-topo">
          <p>{when}</p>
          <p>
            {view.menuServiceName && <span className="font-semibold text-tinta">{view.menuServiceName}</span>}
            {view.menuServiceName && " · "}
            {ORIGIN_TEXT[view.origin]}
          </p>
          {view.subscriptionStatus && <p>Assinante do clube: {view.subscriptionStatus}</p>}
        </div>
      </ScreenTop>
      <ComandaBoard view={view} agendaHref={agendaHref} />
    </div>
  );
}
