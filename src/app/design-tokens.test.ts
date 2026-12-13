// Garante que as cores do app vêm só dos tokens de src/app/globals.css.
// Falha se aparecer um hex (#6b1e23) ou uma cor padrão do Tailwind (bg-amber-500, text-white...)
// em qualquer outro arquivo de src/.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { test } from "node:test";

const SRC = join(import.meta.dirname, "..");
const ALLOWED = new Set(["app/globals.css", "app/design-tokens.test.ts"]);

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "generated" ? [] : sourceFiles(path);
    return /\.(tsx?|css|mjs)$/.test(entry.name) ? [path] : [];
  });
}

const files = sourceFiles(SRC)
  .map((path) => ({ path, rel: relative(SRC, path).replaceAll("\\", "/") }))
  .filter((f) => !ALLOWED.has(f.rel));

const PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const UTILITIES = "bg|text|border|border-[trblxy]|ring|ring-offset|outline|fill|stroke|from|via|to|divide|decoration|accent|caret|shadow|placeholder";
const DEFAULT_COLOR = new RegExp(`(?<![\\w-])(?:${UTILITIES})-(?:(?:${PALETTE})-\\d{2,3}|white|black)(?![\\w-])`, "g");
const HEX = /(?<![\w&])#[0-9a-f]{3,8}\b/gi;

test("nenhum hex de cor fora do globals.css", () => {
  const found = files.flatMap(({ path, rel }) =>
    [...readFileSync(path, "utf8").matchAll(HEX)].map((m) => `${rel}: ${m[0]}`),
  );
  assert.deepEqual(found, [], "Use os tokens de src/app/globals.css (ex.: bg-cartao, text-tinta-2).");
});

test("nenhuma cor padrão do Tailwind (a paleta padrão está desligada)", () => {
  const found = files.flatMap(({ path, rel }) =>
    [...readFileSync(path, "utf8").matchAll(DEFAULT_COLOR)].map((m) => `${rel}: ${m[0]}`),
  );
  assert.deepEqual(found, [], "Cores padrão do Tailwind não existem neste app: use os tokens.");
});

test("sem variante dark: (o app já é escuro; não há modo claro)", () => {
  const found = files.filter(({ path }) => /(?<![\w-])dark:/.test(readFileSync(path, "utf8"))).map((f) => f.rel);
  assert.deepEqual(found, []);
});

test("o globals.css desliga a paleta padrão e define os tokens", () => {
  const css = readFileSync(join(SRC, "app/globals.css"), "utf8");
  assert.match(css, /--color-\*:\s*initial/);
  for (const token of ["fundo", "topo", "cartao", "cartao-alto", "linha", "contorno", "campo", "tinta", "tinta-2", "tinta-topo", "acao", "acao-tinta", "branco", "ok", "alerta", "alerta-fundo", "poste-vermelho", "poste-azul", "pix", "dinheiro", "debito", "credito", "clube"]) {
    assert.match(css, new RegExp(`--color-${token}:\\s*#[0-9a-f]{6}`, "i"), token);
  }
  assert.doesNotMatch(css, /^\.dark\s*\{/m);
});

test("o detector acha cores proibidas (sanidade do próprio teste)", () => {
  assert.ok("bg-amber-500 text-white".match(DEFAULT_COLOR)?.length === 2);
  assert.equal("bg-cartao text-tinta-2 border-linha".match(DEFAULT_COLOR), null);
  assert.ok("color: #fff".match(HEX));
  assert.equal("href=/#topo &#39;".match(HEX), null);
});
