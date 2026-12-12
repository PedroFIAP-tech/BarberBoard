// Tira os prints das telas (chamado por scripts/screenshots.sh, que sobe o banco e o servidor).
// Uso: node scripts/screenshots.mjs http://localhost:3100 screenshots
//
// Além dos prints, confere em 360 px que nenhuma tela tem rolagem horizontal e, em todas as
// larguras, que a barra de navegação de baixo está na tela.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const [base = "http://localhost:3100", out = "screenshots"] = process.argv.slice(2);
const host = new URL(base).hostname;
if (host !== "localhost" && host !== "127.0.0.1") throw new Error("Os prints só rodam contra um servidor local.");

// Telas a fotografar. SHOTS_ONLY=caixa,mais limita a lista (prints de uma fase só).
const ALL_SCREENS = [
  { name: "cliente-barbearia", path: "/" },
  { name: "barbeiro-caixa", path: "/b/caixa" },
  { name: "barbeiro-lancar", path: "/b/lancar" },
  { name: "barbeiro-mais", path: "/b/mais" },
  { name: "barbeiro-despesas", path: "/b/despesas" },
  { name: "barbeiro-catalogo", path: "/b/catalogo" },
  { name: "barbeiro-classificar", path: "/b/classificar" },
  { name: "barbeiro-importar", path: "/b/importar" },
];
const only = process.env.SHOTS_ONLY?.split(",").filter(Boolean);
const SCREENS = only ? ALL_SCREENS.filter((s) => only.includes(s.name)) : ALL_SCREENS;
const WIDTHS = [390, 1280];

mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const problems = [];

try {
  for (const width of [360, ...WIDTHS]) {
    const context = await browser.newContext({ viewport: { width, height: width < 1024 ? 844 : 900 }, deviceScaleFactor: 2, locale: "pt-BR" });
    const page = await context.newPage();
    for (const screen of SCREENS) {
      const response = await page.goto(`${base}${screen.path}`, { waitUntil: "networkidle" });
      if (!response?.ok()) {
        problems.push(`${screen.path}: HTTP ${response?.status()}`);
        continue;
      }
      await page.waitForTimeout(1000); // fim da animação da barra do poste
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) problems.push(`${screen.path} em ${width}px: rolagem horizontal de ${overflow}px`);
      // A barra de navegação de baixo aparece em TODAS as telas, inclusive nos fluxos.
      const nav = page.locator('nav[aria-label="Principal"]');
      const navOk = (await nav.count()) === 1 && (await nav.isVisible());
      if (!navOk) problems.push(`${screen.path} em ${width}px: sem a barra de navegação de baixo`);
      if (width === 360) continue;
      const file = join(out, `${screen.name}-${width}.png`);
      // Página inteira com a barra fixa no fim: a janela cresce até a altura do documento (no
      // fullPage do Playwright a barra fixa ficaria no meio da imagem).
      const height = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.setViewportSize({ width, height: Math.max(height, width < 1024 ? 844 : 900) });
      await page.waitForTimeout(150);
      await page.screenshot({ path: file });
      await page.setViewportSize({ width, height: width < 1024 ? 844 : 900 });
      console.log(`✓ ${file}`);
    }
    await context.close();
  }
} finally {
  await browser.close();
}

if (problems.length > 0) {
  console.error(`\nProblemas:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
