import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { LaunchBoard } from "@/components/launch/launch-board";
import { DayStepper } from "@/components/ui-barber/day-stepper";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { Notice } from "@/components/ui-barber/notice";
import { PoleBar } from "@/components/ui-barber/pole-bar";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { Segmented } from "@/components/ui-barber/segmented";
import { poleSegments } from "@/domain/pole";
import { isValidDayKey, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { plural } from "@/lib/labels";
import { getLaunchView } from "@/server/launch";

export const metadata: Metadata = { title: "Lançar · BarberBoard" };

export default function LancarPage({ searchParams }: PageProps<"/b/lancar">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop title="Lançar" />
          <p className="mt-6 text-tinta-2">Carregando…</p>
        </>
      }
    >
      <Launch searchParams={searchParams} />
    </Suspense>
  );
}

async function Launch({ searchParams }: { searchParams: PageProps<"/b/lancar">["searchParams"] }) {
  const { dia, barbeiro } = await searchParams;
  await connection(); // "hoje" depende do relógio da requisição
  const today = toDayKeyBR(new Date());
  const dayKey = isValidDayKey(dia) && dia <= today ? dia : today;
  const view = await getLaunchView(getDb(), { dayKey, barberId: typeof barbeiro === "string" ? barbeiro : undefined });

  if (!view) {
    return (
      <div className="space-y-6">
        <ScreenTop title="Lançar" />
        <Notice title="Nenhum barbeiro ativo">Cadastre ou reative um barbeiro antes de lançar visitas.</Notice>
      </div>
    );
  }

  const isToday = dayKey === today;
  const { summary, barber } = view;
  const segments = poleSegments(summary.byPayment.map((p) => ({ method: p.method, cents: p.grossCents })));

  return (
    <div className="space-y-6">
      <ScreenTop title="Lançar">
        <DayStepper basePath="/b/lancar" dayKey={dayKey} today={today} max={today} params={{ barbeiro: barber.id }} />
        {view.barbers.length > 1 && (
          <Segmented
            label="Barbeiro"
            options={view.barbers.map((b) => ({
              href: `/b/lancar?dia=${dayKey}&barbeiro=${b.id}`,
              label: b.name,
              active: b.id === barber.id,
            }))}
          />
        )}
        <p className="text-lg">
          {barber.name} {isToday ? "hoje" : "no dia"} <MoneyValue cents={summary.groups.grossCents} size="md" className="font-semibold" /> em{" "}
          {plural(summary.visitCount, "cliente")}
        </p>
        <PoleBar segments={segments} size="mini" />
      </ScreenTop>

      <LaunchBoard
        key={`${dayKey}-${barber.id}`}
        dayKey={dayKey}
        isToday={isToday}
        barberId={barber.id}
        barberName={barber.name}
        pending={view.pending}
        options={view.options}
        launched={view.launched}
      />
    </div>
  );
}
