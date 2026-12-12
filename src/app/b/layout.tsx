import { Suspense } from "react";
import { AreaShell } from "@/components/nav/area-shell";
import { BottomNavView } from "@/components/nav/bottom-nav";
import { BarberBottomNav } from "@/components/nav/nav-with-badges";

// Visão do barbeiro: Agenda · Caixa · Números · Clientes · Mais.
export default function BarberLayout({ children }: LayoutProps<"/b">) {
  return (
    <AreaShell
      nav={
        <Suspense fallback={<BottomNavView area="barbeiro" pathname={null} />}>
          <BarberBottomNav />
        </Suspense>
      }
    >
      {children}
    </AreaShell>
  );
}
