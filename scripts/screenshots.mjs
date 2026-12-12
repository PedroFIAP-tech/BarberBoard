// Tira os prints das telas (chamado por scripts/screenshots.sh, que sobe o banco e o servidor).
// Uso: node scripts/screenshots.mjs http://localhost:3100 screenshots
//
// Além dos prints, confere em 360 px que nenhuma tela tem rolagem horizontal.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";

const [base = "http://localhost:3100", out = "screenshots"] = process.argv.slice(2);
const host = new URL(base).hostname;
if (host !== "localhost" && host !== "127.0.0.1") throw new Error("Os prints só rodam contra um servidor local.");

const SCREENS = [
  { name: "fechamento", path: "/fechamento" },
  { name: "lancar", path: "/lancar" },
  { name: "classificar", path: "/classificar" },
  { name: "importar", path: "/importar" },
];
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
      if (width === 360) continue;
      const file = join(out, `${screen.name}-${width}.png`);
      await page.screenshot({ path: file, fullPage: true });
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
