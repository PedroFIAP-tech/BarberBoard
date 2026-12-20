import type { Metadata, Viewport } from "next";
import { Barlow, Barlow_Condensed } from "next/font/google";
import "./globals.css";

// Barlow (texto) e Barlow Condensed (títulos em caixa alta e números grandes).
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
  title: "Barbearia PH",
  description: "Agende seu horário na Barbearia PH",
  // "Adicionar à Tela de Início" do iPhone: nome fixo embaixo do ícone (o ícone é src/app/apple-icon.png).
  // capable: abre em tela cheia pelo ícone (sem a barra do Safari): é o que permite os avisos no celular no iPhone.
  appleWebApp: { title: "Barbearia PH", capable: true, statusBarStyle: "black" },
};

export const viewport: Viewport = {
  themeColor: "black",
};

// Cada área tem o seu layout com a barra de baixo: (cliente) e b/ (barbeiro).
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR" className={`${barlow.variable} ${barlowCondensed.variable} h-full antialiased`}>
      <body className="min-h-full bg-fundo text-tinta">{children}</body>
    </html>
  );
}
