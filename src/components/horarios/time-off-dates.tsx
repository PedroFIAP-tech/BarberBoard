"use client";

// Primeiro e último dia da folga: o último nunca vem antes do primeiro.

import { useState } from "react";
import { DateField } from "@/components/calendar/date-picker";

export function TimeOffDates({ today }: { today: string }) {
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState("");
  return (
    <div className="grid grid-cols-2 gap-2">
      <DateField
        label="Primeiro dia"
        name="start"
        value={start}
        min={today}
        onChange={(d) => {
          setStart(d);
          if (end && end < d) setEnd("");
        }}
      />
      <DateField label="Último dia" name="end" value={end} min={start} onChange={setEnd} clearable />
    </div>
  );
}
