import { Suspense } from "react";
import { AreaShell } from "@/components/nav/area-shell";
import { BottomNav, BottomNavView } from "@/components/nav/bottom-nav";

// Visão do cliente (pública): Barbearia · Agendar · Meus horários · Conta.
export default function ClientLayout({ children }: LayoutProps<"/">) {
  return (
    <AreaShell
      nav={
        <Suspense fallback={<BottomNavView area="cliente" pathname={null} />}>
          <BottomNav area="cliente" />
        </Suspense>
      }
    >
      {children}
    </AreaShell>
  );
}
