import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { deleteRuleAction, saveRuleAction } from "@/app/b/comissoes/actions";
import { Field, FlashNotice, SwitchRow } from "@/components/mais/form-parts";
import { RecorteNav } from "@/components/numeros/parts";
import { bigActionClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { Notice } from "@/components/ui-barber/notice";
import { ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { FORM_COLUMN } from "@/components/ui-barber/section-columns";
import { ruleForMonth } from "@/domain/commission";
import { formatMonthLongBR, shiftMonthKey, toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { formatBps, formatBpsForInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { requireOwner } from "@/server/auth/session";
import { listBarberRules } from "@/server/commissions";

export const metadata: Metadata = { title: "Editar comissão · Barbearia PH" };

export default function RegraPage({ searchParams }: PageProps<"/b/comissoes/regra">) {
  return (
    <Suspense fallback={<ScreenTop title="Comissão" back={{ href: "/b/comissoes", label: "Comissões" }} compact />}>
      <RuleEditor searchParams={searchParams} />
    </Suspense>
  );
}

async function RuleEditor({ searchParams }: { searchParams: PageProps<"/b/comissoes/regra">["searchParams"] }) {
  await requireOwner();
  const sp = await searchParams;
  await connection();
  const today = toDayKeyBR(new Date());
  const currentMonth = today.slice(0, 7);
  const barbers = await listBarberRules(getDb());
  const barber = barbers.find((b) => b.id === sp.recorte) ?? barbers.find((b) => !b.neverEarns) ?? barbers[0];
  const back = { href: `/b/comissoes${barber ? `?recorte=${barber.id}` : ""}`, label: "Comissões" };
  if (!barber) {
    return (
      <div className="space-y-6">
        <ScreenTop title="Comissão" back={back} compact />
        <Notice tone="neutro">Nenhum barbeiro ativo.</Notice>
      </div>
    );
  }
  const current = ruleForMonth(barber.rules, currentMonth);
  // Vale a partir de: 6 meses para trás (corrigir) até 3 para frente (combinar antes).
  const months = Array.from({ length: 10 }, (_, i) => shiftMonthKey(currentMonth, i - 6));

  return (
    <div className={cn("space-y-6", FORM_COLUMN)}>
      <ScreenTop title={`Comissão de ${barber.name}`} back={back}>
        {barbers.length > 1 && <RecorteNav basePath="/b/comissoes/regra" params={{}} barbers={barbers} selected={barber.id} withUnit={false} />}
      </ScreenTop>
      <FlashNotice ok={sp.ok} erro={sp.erro} />

      {barber.neverEarns ? (
        <Notice tone="neutro" title={`${barber.name} é dono da barbearia`}>
          Dono e administrador nunca têm comissão.
        </Notice>
      ) : (
        <>
          <form action={saveRuleAction} className="space-y-4">
            <input type="hidden" name="barberId" value={barber.id} />
            <Field label="Vale a partir de" hint="Até mudar de novo. Gravar de novo no mesmo mês troca a % desse mês: o que já foi calculado não muda.">
              <select name="month" defaultValue={currentMonth} className={fieldClass}>
                {months.map((m) => (
                  <option key={m} value={m}>
                    {formatMonthLongBR(m)}
                  </option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Serviços (%)" hint="Corte, barba, extras e combos">
                <input name="service" inputMode="decimal" required defaultValue={current ? formatBpsForInput(current.serviceBps).replace(/,00$/, "") : ""} placeholder="60" className={fieldClass} />
              </Field>
              <Field label="Produtos (%)" hint="Uma % para todos">
                <input name="product" inputMode="decimal" required defaultValue={current ? formatBpsForInput(current.productBps).replace(/,00$/, "") : ""} placeholder="10" className={fieldClass} />
              </Field>
            </div>
            <SwitchRow
              name="deductProductCost"
              defaultChecked={current?.deductProductCost ?? true}
              title="Descontar o custo do produto"
              hint="A base do produto fica: valor cobrado − taxa − custo. [a confirmar com o Paulo]"
            />
            <p className="text-sm text-tinta-2">
              A base é o valor líquido: o cobrado (com desconto) menos a taxa da maquininha. No clube, a % de serviços vale sobre a mensalidade dos assinantes de que {barber.name} é o responsável.
            </p>
            <button type="submit" className={bigActionClass("primaria")}>
              Salvar comissão
            </button>
          </form>

          <section aria-labelledby="vigencias" className="space-y-2">
            <SectionTitle id="vigencias">Vigências</SectionTitle>
            {barber.rules.length === 0 ? (
              <p className="text-tinta-2">Sem regra: {barber.name} não tem comissão.</p>
            ) : (
              <ul className="border-t border-linha">
                {[...barber.rules].reverse().map((r) => (
                  <li key={r.id} className="flex items-center justify-between gap-3 border-b border-linha py-2.5">
                    <span className="min-w-0">
                      <span className="block font-semibold">Desde {formatMonthLongBR(r.validFromMonth)}</span>
                      <span className="block text-sm text-tinta-2">
                        {formatBps(r.serviceBps)} serviços · {formatBps(r.productBps)} produtos{r.deductProductCost ? " · desconta o custo" : ""}
                      </span>
                    </span>
                    <form action={deleteRuleAction.bind(null, r.id, barber.id)}>
                      <button type="submit" className="min-h-11 px-2 text-sm text-tinta-2 underline underline-offset-4">
                        Apagar
                      </button>
                    </form>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
