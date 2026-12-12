import type { NextConfig } from "next";

// No GitHub Codespaces, o proxy da porta encaminha a requisição com x-forwarded-host =
// <codespace>-3000.app.github.dev e reescreve o Origin para localhost:3000. Como os dois não batem,
// o Next recusa a Server Action (proteção contra CSRF). Só DENTRO de um Codespace, liberamos essas
// origens; na Vercel/produção as variáveis não existem e a verificação padrão continua valendo.
const { CODESPACES, CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: CODESPACE_DOMAIN } = process.env;
const ports = [...new Set(["3000", process.env.PORT ?? "3000"])];
const codespaceOrigins =
  CODESPACES === "true" && CODESPACE_NAME && CODESPACE_DOMAIN
    ? [
        ...ports.map((port) => `localhost:${port}`),
        // O curinga do Next substitui um rótulo inteiro do host, então listamos as portas exatas.
        ...ports.map((port) => `${CODESPACE_NAME}-${port}.${CODESPACE_DOMAIN}`),
      ]
    : [];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    serverActions: {
      // Uploads por Server Action: Histórico de Comandas do App Barber (o serviço recusa acima de
      // 4 MB; 30 dias ≈ 230 KB) e comprovante de despesa (até 5 MB, conferido no servidor).
      // Atenção: na Vercel o corpo da requisição tem limite de 4,5 MB, então lá o comprovante
      // efetivo fica abaixo disso (ver ARQUITETURA, "Comprovantes").
      bodySizeLimit: "6mb",
      allowedOrigins: codespaceOrigins,
    },
  },
  // "/" é a Barbearia (visão do cliente). As telas do barbeiro ficam em /b/*; os endereços antigos
  // redirecionam para os novos (favoritos e links salvos continuam funcionando).
  redirects() {
    return [
      { source: "/fechamento", destination: "/b/caixa", permanent: false },
      {
        source: "/:area(lancar|importar|classificar|regras|visitas|catalogo|despesas)/:rest*",
        destination: "/b/:area/:rest*",
        permanent: false,
      },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
