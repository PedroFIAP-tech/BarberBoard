import { Suspense, type ReactNode } from "react";
import { AreaShell } from "@/components/nav/area-shell";
import { BarberNav, BarberNavFallback } from "@/components/nav/nav-with-badges";
import { requireStaff } from "@/server/auth/session";

// Visão do barbeiro: Agenda · Caixa · Números · Clientes · Mais (barra embaixo no celular, menu
// lateral no desktop). Só BARBER, OWNER e ADMIN entram (requireStaff no servidor; o proxy só adianta
// o redirecionamento de quem não tem sessão).
export default function BarberLayout({ children }: LayoutProps<"/b">) {
  return (
    <AreaShell
      area="barbeiro"
      nav={
        <Suspense fallback={<BarberNavFallback />}>
          <BarberNav />
        </Suspense>
      }
    >
      <Suspense fallback={<p className="pt-10 text-tinta-2">Carregando…</p>}>
        <StaffGate>{children}</StaffGate>
      </Suspense>
    </AreaShell>
  );
}

async function StaffGate({ children }: { children: ReactNode }) {
  await requireStaff();
  return children;
}
