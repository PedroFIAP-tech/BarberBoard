"use client";

// Editor de combo: nome, duração e as partes (serviço + preço no combo). O preço do combo é a soma,
// mostrada ao vivo. Envia campos repetidos (componentServiceId / componentPrice) para saveComboAction.

import { useState } from "react";
import { X } from "lucide-react";
import { saveComboAction } from "@/app/b/catalogo/actions";
import { Field } from "@/components/mais/form-parts";
import { pillClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { MoneyValue } from "@/components/ui-barber/money-value";
import { formatCentsForInput, parseBRLToCents } from "@/lib/money";

export type ComboOption = { id: string; name: string; category: "MAIN" | "EXTRA"; defaultPriceCents: number };
type Part = { key: number; serviceId: string; price: string };

export function ComboEditor({
  combo,
  services,
}: {
  combo?: { id: string; name: string; durationMin: number | null; components: { serviceId: string; priceCents: number }[] };
  services: ComboOption[];
}) {
  const [parts, setParts] = useState<Part[]>(() =>
    combo
      ? combo.components.map((c, i) => ({ key: i, serviceId: c.serviceId, price: formatCentsForInput(c.priceCents) }))
      : [
          { key: 0, serviceId: "", price: "" },
          { key: 1, serviceId: "", price: "" },
        ],
  );
  const [nextKey, setNextKey] = useState(parts.length);
  const total = parts.reduce((sum, p) => sum + (parseBRLToCents(p.price) ?? 0), 0);

  const update = (key: number, change: Partial<Part>) => setParts((list) => list.map((p) => (p.key === key ? { ...p, ...change } : p)));

  return (
    <form action={saveComboAction} className="space-y-3">
      {combo && <input type="hidden" name="id" value={combo.id} />}
      <Field label="Nome">
        <input name="name" required maxLength={60} defaultValue={combo?.name ?? ""} placeholder="Ex.: Corte e barba" className={fieldClass} />
      </Field>
      <Field label="Duração (min)" optional hint="Sem duração o cliente não consegue agendar.">
        <input name="duration" inputMode="numeric" defaultValue={combo?.durationMin ?? ""} className={fieldClass} />
      </Field>
      <fieldset className="space-y-2">
        <legend className="mb-1 font-semibold">Partes do combo</legend>
        {parts.map((p, i) => (
          <div key={p.key} className="grid grid-cols-[minmax(0,1fr)_6.5rem_2.75rem] items-end gap-2">
            <label className="block space-y-1">
              <span className="sr-only">Serviço da parte {i + 1}</span>
              <select
                name="componentServiceId"
                required
                value={p.serviceId}
                onChange={(e) => {
                  const service = services.find((s) => s.id === e.target.value);
                  update(p.key, { serviceId: e.target.value, price: p.price || (service ? formatCentsForInput(service.defaultPriceCents) : "") });
                }}
                className={fieldClass}
              >
                <option value="" disabled>
                  Serviço…
                </option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.category === "MAIN" ? "principal" : "extra"})
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="sr-only">Preço da parte {i + 1} no combo (R$)</span>
              <input
                name="componentPrice"
                required
                inputMode="decimal"
                placeholder="0,00"
                value={p.price}
                onChange={(e) => update(p.key, { price: e.target.value })}
                className={fieldClass}
              />
            </label>
            <button
              type="button"
              aria-label={`Tirar a parte ${i + 1}`}
              disabled={parts.length <= 2}
              onClick={() => setParts((list) => list.filter((x) => x.key !== p.key))}
              className="inline-flex size-11 items-center justify-center rounded-full text-tinta-2 hover:bg-cartao disabled:opacity-30"
            >
              <X aria-hidden className="size-5" />
            </button>
          </div>
        ))}
        <button
          type="button"
          onClick={() => {
            setParts((list) => [...list, { key: nextKey, serviceId: "", price: "" }]);
            setNextKey((k) => k + 1);
          }}
          className={pillClass("contorno")}
        >
          + Parte
        </button>
      </fieldset>
      <div className="flex items-baseline justify-between border-y border-linha py-2.5">
        <span className="text-tinta-2">Preço do combo (soma das partes)</span>
        <MoneyValue cents={total} size="md" className="font-bold" />
      </div>
      <p className="text-sm text-tinta-2">Na comanda o combo vira as partes: principal e extra continuam separados nos números.</p>
      <button type="submit" className={pillClass("primaria", "w-full min-h-[52px]")}>
        Salvar combo
      </button>
    </form>
  );
}
