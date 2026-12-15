import { formatWhatsAppBR } from "@/domain/phone";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { Trash2 } from "lucide-react";
import { addTimeOffAction, removeTimeOffAction, saveShopSettingsAction } from "@/app/b/horarios/actions";
import { WeekEditor } from "@/components/horarios/week-editor";
import { Field, FlashNotice } from "@/components/mais/form-parts";
import { pillClass } from "@/components/ui-barber/buttons";
import { fieldClass } from "@/components/ui-barber/money-field";
import { ScreenTop, SectionTitle } from "@/components/ui-barber/screen-top";
import { Segmented } from "@/components/ui-barber/segmented";
import { SectionColumns } from "@/components/ui-barber/section-columns";
import { fromMinutes } from "@/domain/availability";
import { toDayKeyBR } from "@/lib/dates";
import { getDb } from "@/lib/db";
import { requireOwner } from "@/server/auth/session";
import { getShopSettings, getWeek, listBarbers, listTimeOff, SLOT_INTERVALS, type TimeOffRow } from "@/server/schedule";

export const metadata: Metadata = { title: "Horários · Barbearia PH" };

export default function HorariosPage({ searchParams }: PageProps<"/b/horarios">) {
  return (
    <Suspense fallback={<ScreenTop title="Horários" back={{ href: "/b/mais", label: "Mais" }} />}>
      <Schedule searchParams={searchParams} />
    </Suspense>
  );
}

const ddmm = (key: string) => `${key.slice(8, 10)}/${key.slice(5, 7)}`;

function timeOffLabel(t: TimeOffRow) {
  return t.startKey === t.endKey ? ddmm(t.startKey) : `${ddmm(t.startKey)} a ${ddmm(t.endKey)}`;
}

async function Schedule({ searchParams }: { searchParams: PageProps<"/b/horarios">["searchParams"] }) {
  const session = await requireOwner();
  const sp = await searchParams;
  await connection();
  const db = getDb();
  const all = await listBarbers(db);
  // O barbeiro de quem está logado primeiro (Paulo, Luiz).
  const barbers = [...all].sort((a, b) => Number(b.id === session.barberId) - Number(a.id === session.barberId));
  const barber = barbers.find((b) => b.id === sp.barbeiro) ?? barbers[0];
  if (!barber) {
    return (
      <>
        <ScreenTop title="Horários" back={{ href: "/b/mais", label: "Mais" }} />
        <p className="pt-5 text-tinta-2">Nenhum barbeiro ativo.</p>
      </>
    );
  }
  const now = new Date();
  const today = toDayKeyBR(now);
  const [week, settings, timeOff] = await Promise.all([getWeek(db, barber.id), getShopSettings(db), listTimeOff(db, { barberId: barber.id, now })]);
  const weekText = week.map((d) => ({ weekday: d.weekday, ranges: d.ranges.map((r) => ({ start: fromMinutes(r.start), end: fromMinutes(r.end) })) }));

  return (
    <div className="space-y-6">
      <ScreenTop title="Horários" back={{ href: "/b/mais", label: "Mais" }}>
        {barbers.length > 1 && (
          <Segmented label="Barbeiro" options={barbers.map((b) => ({ href: `/b/horarios?barbeiro=${b.id}`, label: b.name, active: b.id === barber.id }))} />
        )}
      </ScreenTop>

      <FlashNotice ok={sp.ok} erro={sp.erro} />

      <p className="rounded-md border border-linha bg-cartao px-3.5 py-3 text-tinta-2">
        Esses horários definem os horários que o cliente vê no app, os dias de trabalho das metas e a ocupação da agenda.
      </p>

      <SectionColumns>
        <section aria-labelledby="semana" className="space-y-1.5">
          <SectionTitle id="semana" action={<span className="text-sm text-tinta-2">{barber.name}</span>}>
            Semana
          </SectionTitle>
          {/* key: depois de salvar, o editor recomeça do que ficou gravado. */}
          <WeekEditor key={`${barber.id}-${JSON.stringify(weekText)}`} barberId={barber.id} week={weekText} />
        </section>

        <section aria-labelledby="folgas" className="space-y-1.5">
          <SectionTitle id="folgas">Folgas e férias</SectionTitle>
          <ul className="border-t border-linha">
            {timeOff.map((t) => (
              <li key={t.id} className="flex min-h-14 items-center gap-3 border-b border-linha py-1.5">
                <span className="min-w-0 flex-1">
                  <span className="font-semibold">{timeOffLabel(t)}</span>
                  {t.reason && <span className="text-tinta-2"> {t.reason}</span>}
                  <span className="block text-sm text-tinta-2">{t.barberName ?? "Barbearia toda"}</span>
                </span>
                <form action={removeTimeOffAction.bind(null, barber.id, t.id)}>
                  <button
                    type="submit"
                    aria-label={`Tirar folga de ${timeOffLabel(t)}`}
                    className="inline-flex size-11 items-center justify-center rounded-full text-tinta-2 hover:bg-cartao"
                  >
                    <Trash2 aria-hidden className="size-5" />
                  </button>
                </form>
              </li>
            ))}
            {timeOff.length === 0 && <li className="border-b border-linha py-3 text-tinta-2">Nenhuma folga marcada.</li>}
          </ul>
          <details className="group pt-2.5">
            <summary className="flex min-h-12 cursor-pointer list-none items-center justify-center rounded-full border border-dashed border-campo font-medium [&::-webkit-details-marker]:hidden">
              Adicionar folga
            </summary>
            <form action={addTimeOffAction.bind(null, barber.id)} className="mt-3 space-y-3 rounded-md border border-linha bg-cartao p-4">
              <Field label="De quem">
                <select name="who" defaultValue={barber.id} className={fieldClass}>
                  {barbers.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                  <option value="shop">Barbearia toda</option>
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Primeiro dia">
                  <input type="date" name="start" required min={today} defaultValue={today} className={fieldClass} />
                </Field>
                <Field label="Último dia">
                  <input type="date" name="end" min={today} className={fieldClass} />
                </Field>
              </div>
              <Field label="Motivo" optional>
                <input name="reason" maxLength={80} placeholder="Ex.: Natal, férias" className={fieldClass} />
              </Field>
              <p className="text-sm text-tinta-2">Dias inteiros. Sem o último dia, a folga é só de um dia.</p>
              <button type="submit" className={pillClass("primaria", "w-full min-h-[52px]")}>
                Salvar folga
              </button>
            </form>
          </details>
        </section>

        <section aria-labelledby="agenda" className="space-y-3">
          <SectionTitle id="agenda">Agenda do app</SectionTitle>
          <form action={saveShopSettingsAction.bind(null, barber.id)} className="space-y-4">
            <Field label="Intervalo dos horários" hint={`Os horários livres no app andam de ${settings.slotIntervalMin} em ${settings.slotIntervalMin} minutos.`}>
              <select name="slotIntervalMin" defaultValue={settings.slotIntervalMin} className={fieldClass}>
                {SLOT_INTERVALS.map((m) => (
                  <option key={m} value={m}>
                    {m} min
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Até quantos dias à frente o cliente agenda">
              <input name="bookingHorizonDays" required inputMode="numeric" defaultValue={settings.bookingHorizonDays} className={fieldClass} />
            </Field>
            <Field label="Nome da barbearia">
              <input name="name" required maxLength={60} defaultValue={settings.name} className={fieldClass} />
            </Field>
            <Field label="Endereço" optional>
              <input name="address" maxLength={200} defaultValue={settings.address ?? ""} className={fieldClass} />
            </Field>
            <Field label="WhatsApp da barbearia" optional hint="Aparece no botão “Chamar no WhatsApp” da tela Barbearia.">
              <input
                name="whatsapp"
                type="tel"
                inputMode="tel"
                maxLength={30}
                placeholder="11 94326-6755"
                defaultValue={settings.whatsapp ? formatWhatsAppBR(`+${settings.whatsapp}`) : ""}
                className={fieldClass}
              />
            </Field>
            <Field label="Instagram" optional>
              <input name="instagram" maxLength={40} placeholder="@barbearia" defaultValue={settings.instagram ? `@${settings.instagram}` : ""} className={fieldClass} />
            </Field>
            <button type="submit" className={pillClass("contorno", "w-full min-h-[52px]")}>
              Salvar configuração da agenda
            </button>
          </form>
        </section>
      </SectionColumns>
    </div>
  );
}
