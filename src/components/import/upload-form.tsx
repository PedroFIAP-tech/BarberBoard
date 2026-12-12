"use client";

import { useActionState } from "react";
import { uploadImportAction, type ActionState } from "@/app/importar/actions";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { BigActionButton } from "@/components/ui-barber/buttons";

const initialState: ActionState = { error: null };

export function UploadForm() {
  const [state, action, pending] = useActionState(uploadImportAction, initialState);

  return (
    <form action={action} className="space-y-3">
      <label className="block">
        <span className="sr-only">Arquivo .xlsx do App Barber</span>
        <input
          type="file"
          name="file"
          required
          accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          className="block w-full rounded-md border border-navalha bg-toalha text-base file:mr-3 file:h-12 file:border-0 file:border-r file:border-navalha file:bg-espuma file:px-4 file:text-base file:font-semibold file:text-carvao"
        />
      </label>
      {state.error && (
        <Alert variant="destructive">
          <AlertDescription>{state.error}</AlertDescription>
        </Alert>
      )}
      <BigActionButton type="submit" disabled={pending}>
        {pending ? "Lendo o arquivo…" : "Ver prévia"}
      </BigActionButton>
    </form>
  );
}
