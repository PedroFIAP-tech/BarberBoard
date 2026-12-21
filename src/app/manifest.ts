import type { MetadataRoute } from "next";

// Manifesto do app instalado (Tela de Início). No iPhone, os avisos no celular só funcionam no app
// aberto pelo ícone, em tela cheia (display standalone).
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Barbearia PH",
    short_name: "Barbearia PH",
    description: "Agende seu horário na Barbearia PH",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "black",
    theme_color: "black",
    lang: "pt-BR",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
