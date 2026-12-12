import type { Metadata } from "next";
import { Barlow, Barlow_Condensed } from "next/font/google";
import { Suspense } from "react";
import { BottomNavView, SideNavView } from "@/components/nav/app-nav";
import { BottomNavWithBadges, SideNavWithBadges } from "@/components/nav/nav-with-badges";
import "./globals.css";

// Barlow (texto) e Barlow Condensed (números grandes e títulos de seção).
const barlow = Barlow({
  variable: "--font-barlow",
  subsets: ["latin"],
  weight: ["400", "500", "600"],
});

const barlowCondensed = Barlow_Condensed({
  variable: "--font-barlow-condensed",
  subsets: ["latin"],
  weight: ["600", "700"],
});

export const metadata: Metadata = {
  title: "BarberBoard",
  description: "Fechamento de caixa e dashboard da barbearia",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${barlow.variable} ${barlowCondensed.variable} h-full antialiased`}>
      <body className="min-h-full bg-espuma text-carvao">
        {/* Cada tela abre com o seu ScreenTop (topo carvão); não há cabeçalho fixo. A partir de
            1024 px a navegação é a barra lateral de 240 px e o conteúdo fica numa coluna de 672 px. */}
        <Suspense fallback={<SideNavView pathname={null} />}>
          <SideNavWithBadges />
        </Suspense>
        {/* --bottom-nav-h (globals.css): altura da barra inferior, 0 a partir de 1024 px */}
        <div className="lg:pl-60">
          <main className="mx-auto w-full max-w-2xl px-4 pb-[calc(var(--bottom-nav-h)+1.5rem)] lg:pb-10">{children}</main>
        </div>
        <Suspense fallback={<BottomNavView pathname={null} />}>
          <BottomNavWithBadges />
        </Suspense>
      </body>
    </html>
  );
}
