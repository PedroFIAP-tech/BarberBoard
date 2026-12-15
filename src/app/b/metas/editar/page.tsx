import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { GoalForm } from "@/components/metas/goal-form";
import { MonthNav, RecorteNav } from "@/components/numeros/parts";
import { Notice } from "@/components/ui-barber/notice";
import { ScreenTop } from "@/components/ui-barber/screen-top";
import { monthName, workDaysExplanation } from "@/domain/periods";
import { isValidMonthKey, shiftMonthKey, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { requireOwner } from "@/server/auth/session";
import { getGoalEditView } from "@/server/goals";
import { FORM_COLUMN } from "@/components/ui-barber/section-columns";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Editar metas · Barbearia PH" };

export default function EditarMetasPage({ searchParams }: PageProps<"/b/metas/editar">) {
  return (
    <Suspense
      fallback={
        <>
          <ScreenTop title="Metas" back={{ href: "/b/metas", label: "Metas" }} />
          <p className="mt-6 text-tinta-2">Carregando…</p>
        </>
      }
    >
      <EditGoals searchParams={searchParams} />
    </Suspense>
  );
}

async function EditGoals({ searchParams }: { searchParams: PageProps<"/b/metas/editar">["searchParams"] }) {
  const session = await requireOwner();
  const params = await searchParams;
  await connection();
  const today = toDayKeyBR(new Date());
  // Dá para planejar o mês seguinte também.
  const maxMonth = shiftMonthKey(today.slice(0, 7), 1);
  const monthKey = isValidMonthKey(params.mes) && params.mes <= maxMonth ? params.mes : today.slice(0, 7);
  const requested = typeof params.barbeiro === "string" ? params.barbeiro : (session.barberId ?? null);
  const view = await getGoalEditView(getDb(), { monthKey, barberId: requested, today });
  const name = monthName(monthKey, today);
  const back = { href: `/b/metas?mes=${monthKey}${view ? `&recorte=${view.barber.id}` : ""}`, label: "Metas" };

  if (!view) {
    return (
      <div className="space-y-6">
        <ScreenTop title={`Metas de ${name}`} back={back} />
        <Notice tone="neutro" title="Nenhum barbeiro ativo">Cadastre os barbeiros para definir as metas.</Notice>
      </div>
    );
  }

  return (
    <div className={cn("space-y-6", FORM_COLUMN)}>
      <ScreenTop title={`Metas de ${name}`} back={back}>
        <MonthNav
          basePath="/b/metas/editar"
          monthKey={monthKey}
          label={monthName(monthKey)}
          prevMonth={shiftMonthKey(monthKey, -1)}
          nextMonth={monthKey < maxMonth ? shiftMonthKey(monthKey, 1) : null}
          maxMonth={maxMonth}
          params={{ barbeiro: view.barber.id }}
        />
        <RecorteNav basePath="/b/metas/editar" params={{ mes: monthKey }} barbers={view.barbers} selected={view.barber.id} withUnit={false} />
      </ScreenTop>
      <p className="text-tinta-2">A meta da Unidade é a soma das metas dos barbeiros.</p>
      <GoalForm
        // Trocar de barbeiro ou de mês recomeça o formulário com os valores dele.
        key={`${view.barber.id}-${monthKey}`}
        barberId={view.barber.id}
        monthKey={monthKey}
        monthLabel={name}
        initial={view.goal}
        previous={view.previous}
        previousLabel={monthName(shiftMonthKey(monthKey, -1), today)}
        workDaysTotal={view.workDaysTotal}
        explanation={workDaysExplanation({ monthKey, openWeekdays: view.calendar.openWeekdays, offDays: view.calendar.offDays, today })}
      />
    </div>
  );
}
