// Tira os prints das telas (chamado por scripts/screenshots.sh, que sobe o banco e o servidor).
// Uso: node scripts/screenshots.mjs http://localhost:3100 screenshots
//
// Além dos prints, confere em 360 px que nenhuma tela tem rolagem horizontal e, em todas as
// larguras, que há UMA navegação principal visível: a barra de baixo (cliente sempre; barbeiro abaixo
// de 1024 px) ou o menu lateral (barbeiro no desktop). SHOTS_WIDTHS=1280,1440 escolhe as larguras.

import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { launchBrowser } from "./test-browser.mjs";

const [base = "http://localhost:3100", out = "screenshots"] = process.argv.slice(2);
const host = new URL(base).hostname;
if (host !== "localhost" && host !== "127.0.0.1") throw new Error("Os prints só rodam contra um servidor local.");

// Telas a fotografar. SHOTS_ONLY=caixa,mais limita a lista (prints de uma fase só).
// `as` = usuário fictício do DevAuth (src/server/auth/dev-users.ts); sem `as` = visitante.
const USERS = {
  paulo: "00000000-0000-4000-8000-000000000001",
  luiz: "00000000-0000-4000-8000-000000000002",
  cliente: "00000000-0000-4000-8000-000000000003",
  admin: "00000000-0000-4000-8000-000000000004",
};
// Dia dos prints da Agenda: hoje em Brasília, ou terça se hoje for segunda (a barbearia fecha).
const AGENDA_DAY = (() => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  const monday = new Date(`${today}T12:00:00Z`).getUTCDay() === 1;
  return monday ? new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10) : today;
})();
// Mês sem meta (uns 7 meses atrás: o seed só tem metas do mês atual e do anterior).
const EMPTY_GOALS_MONTH = new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 7);
const ALL_SCREENS = [
  { name: "cliente-barbearia", path: "/" },
  { name: "cliente-barbearia-detalhes", path: "/?aba=detalhes" },
  { name: "cliente-agendar", path: "/agendar" },
  { name: "cliente-agendar-horario", flow: "horario" },
  // `calendar`: abre o calendário da tela e fotografa só a janela (o painel fica por cima).
  { name: "cliente-agendar-calendario", flow: "horario", calendar: true },
  { name: "cliente-agendar-confirmar", flow: "confirmar" },
  { name: "cliente-agendar-pronto", flow: "pronto" },
  { name: "cliente-meus-horarios", path: "/meus-horarios", as: "cliente" },
  // Lista de espera (dia lotado e fila de exemplo do screenshots.sh / waitlist-shots.sql).
  { name: "cliente-lista-espera-agendar", flow: "lista-espera" },
  { name: "cliente-lista-espera-meus-horarios", path: "/meus-horarios", as: "cliente" },
  { name: "cliente-clube", path: "/clube", as: "cliente" },
  { name: "cliente-conta", path: "/conta", as: "cliente" },
  { name: "cliente-entrar", path: "/entrar" },
  { name: "cliente-privacidade", path: "/privacidade" },
  { name: "cliente-termos", path: "/termos" },
  { name: "barbeiro-agenda-dia", path: `/b/agenda?dia=${AGENDA_DAY}&barbeiro=todos`, as: "paulo" },
  { name: "barbeiro-agenda-calendario", path: `/b/agenda?dia=${AGENDA_DAY}&barbeiro=todos`, as: "paulo", calendar: true },
  // `sheet`: abre um painel (bottom sheet) e fotografa a janela com ele por cima.
  { name: "barbeiro-agenda-painel-novo-agendamento", path: `/b/agenda?dia=${AGENDA_DAY}&barbeiro=todos`, as: "paulo", sheet: "agenda-novo" },
  { name: "barbeiro-agenda-painel-encaixe", path: `/b/agenda?dia=${AGENDA_DAY}&barbeiro=todos`, as: "paulo", sheet: "agenda-encaixe" },
  { name: "barbeiro-agenda-painel-bloquear", path: `/b/agenda?dia=${AGENDA_DAY}&barbeiro=todos`, as: "paulo", sheet: "agenda-bloquear" },
  { name: "barbeiro-agenda-painel-agendamento", path: `/b/agenda?dia=${AGENDA_DAY}&barbeiro=todos`, as: "paulo", sheet: "agenda-evento" },
  { name: "barbeiro-agenda-lista-espera", path: `/b/agenda?dia=${process.env.FULL_DAY}&barbeiro=todos`, as: "paulo" },
  // `alert`: um cliente agenda com a tela aberta e o aviso aparece no canto; `bell`: a lista aberta.
  { name: "barbeiro-aviso-novo-agendamento", path: "/b/mais", as: "paulo", alert: true },
  { name: "barbeiro-sininho-aberto", path: "/b/mais", as: "paulo", bell: true },
  { name: "barbeiro-agenda-semana", path: `/b/agenda?dia=${AGENDA_DAY}&barbeiro=todos&visao=semana`, as: "paulo" },
  { name: "barbeiro-agenda-mes", path: `/b/agenda?dia=${AGENDA_DAY}&barbeiro=todos&visao=mes`, as: "paulo" },
  { name: "barbeiro-agenda-lista", path: `/b/agenda?dia=${AGENDA_DAY}&barbeiro=todos&visao=lista`, as: "paulo" },
  { name: "barbeiro-comanda-aberta", flow: "comanda", as: "paulo" },
  { name: "barbeiro-comanda-finalizada", flow: "comanda-finalizada", as: "paulo" },
  // Depois da comanda: ela aparece aberta na lista.
  { name: "barbeiro-comandas", path: "/b/comandas", as: "paulo" },
  { name: "barbeiro-comandas-calendario", path: "/b/comandas", as: "paulo", calendar: true },
  { name: "barbeiro-comandas-painel-nova-comanda", path: "/b/comandas", as: "paulo", sheet: "comandas-nova" },
  { name: "barbeiro-comandas-finalizadas", flow: "comandas-finalizadas", as: "paulo" },
  { name: "barbeiro-comandas-todas", path: "/b/comandas?filtro=todas&barbeiro=todos", as: "luiz" },
  { name: "barbeiro-numeros", path: "/b/numeros", as: "paulo" },
  { name: "barbeiro-numeros-luiz", path: "/b/numeros", as: "luiz" },
  { name: "barbeiro-metas", path: "/b/metas?recorte=unidade", as: "paulo" },
  { name: "barbeiro-metas-editar", path: "/b/metas/editar", as: "paulo" },
  { name: "barbeiro-metas-vazia", path: `/b/metas?mes=${EMPTY_GOALS_MONTH}`, as: "paulo" },
  { name: "barbeiro-metas-definir", path: `/b/metas/editar?mes=${EMPTY_GOALS_MONTH}`, as: "paulo" },
  { name: "barbeiro-minha-comissao", path: "/b/comissoes", as: "luiz" },
  { name: "barbeiro-comissoes", path: "/b/comissoes", as: "paulo" },
  { name: "barbeiro-comissoes-admin", path: "/b/comissoes", as: "admin" },
  { name: "barbeiro-comissoes-regra", path: "/b/comissoes/regra", as: "paulo" },
  { name: "barbeiro-mes-a-mes", path: "/b/mes-a-mes", as: "paulo" },
  { name: "barbeiro-caixa", path: "/b/caixa", as: "paulo" },
  { name: "barbeiro-lancar", path: "/b/lancar", as: "paulo" },
  { name: "barbeiro-mais", path: "/b/mais", as: "paulo" },
  { name: "barbeiro-mais-luiz", path: "/b/mais", as: "luiz" },
  { name: "barbeiro-despesas", path: "/b/despesas", as: "paulo" },
  { name: "barbeiro-despesas-nova", path: "/b/despesas/nova", as: "paulo" },
  { name: "barbeiro-catalogo-produtos", path: "/b/catalogo?aba=produtos", as: "paulo" },
  { name: "barbeiro-horarios", path: "/b/horarios", as: "paulo" },
  { name: "barbeiro-taxas", path: "/b/taxas", as: "paulo" },
  { name: "barbeiro-clube", path: "/b/clube", as: "paulo" },
  { name: "barbeiro-clube-novo", path: "/b/clube/novo", as: "paulo" },
  { name: "barbeiro-clientes", path: "/b/clientes", as: "luiz" },
  { name: "barbeiro-cliente", flow: "cliente", as: "paulo" },
  { name: "barbeiro-catalogo", path: "/b/catalogo", as: "paulo" },
  { name: "barbeiro-classificar", path: "/b/classificar", as: "paulo" },
  { name: "barbeiro-importar", path: "/b/importar", as: "paulo" },
];
// Painéis (bottom sheets): o que abre cada um, na tela já carregada.
const SHEETS = {
  "agenda-novo": (page) => page.evaluate(() => window.dispatchEvent(new CustomEvent("agenda:acao", { detail: "novo" }))),
  "agenda-encaixe": (page) => page.evaluate(() => window.dispatchEvent(new CustomEvent("agenda:acao", { detail: "encaixe" }))),
  "agenda-bloquear": (page) => page.evaluate(() => window.dispatchEvent(new CustomEvent("agenda:acao", { detail: "bloquear" }))),
  "agenda-evento": (page) => page.locator("[data-evento]").first().click(),
  "comandas-nova": (page) => page.getByRole("button", { name: "Nova comanda", exact: true }).first().click(),
};

// Fluxo do Agendar feito por cliques (os ids do seed não são fixos): serviço → horário → confirmar → pronto.
let phoneSeq = 0;
let comandaUrl = null;
let closedComandaUrl = null;
async function runFlow(page, flow) {
  if (flow === "cliente") {
    await page.goto(`${base}/b/clientes`, { waitUntil: "networkidle" });
    await page.locator('main a[href^="/b/clientes/"]').first().click();
    await page.waitForURL(/\/b\/clientes\/[^/?]+/);
    return page.url();
  }
  if (flow === "comanda-finalizada") {
    // Abre a comanda do próximo agendamento de hoje e finaliza no Pix (uma vez; nas outras larguras reusa).
    if (!closedComandaUrl) {
      await page.goto(`${base}/b/agenda?visao=lista&barbeiro=todos`, { waitUntil: "networkidle" });
      await page.getByRole("button", { name: "Abrir comanda", exact: true }).first().click();
      await page.waitForURL(/\/b\/comanda\//);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Pix", exact: true }).first().click();
      await page.getByRole("button", { name: /^Finalizar comanda/ }).click();
      await page.getByRole("button", { name: "Desfazer finalização" }).waitFor();
      closedComandaUrl = page.url();
    } else {
      await page.goto(closedComandaUrl, { waitUntil: "networkidle" });
    }
    return page.url();
  }
  if (flow === "comandas-finalizadas") {
    await page.goto(`${base}/b/comandas?filtro=finalizadas&barbeiro=todos`, { waitUntil: "networkidle" });
    return page.url();
  }
  if (flow === "comanda") {
    // Abre a comanda do primeiro agendamento de hoje (uma vez) e reusa o endereço nas outras larguras.
    if (!comandaUrl) {
      await page.goto(`${base}/b/agenda?visao=lista`, { waitUntil: "networkidle" });
      const open = page.getByRole("button", { name: "Abrir comanda", exact: true });
      if ((await open.count()) > 0) {
        await open.first().click();
      } else {
        // Segunda (fechado) não tem agendamento hoje: abre um encaixe agora (vale em qualquer dia), pelo
        // mesmo evento que os botões da lateral da Agenda disparam.
        await page.goto(`${base}/b/agenda?barbeiro=todos`, { waitUntil: "networkidle" });
        await page.evaluate(() => window.dispatchEvent(new CustomEvent("agenda:acao", { detail: "encaixe" })));
        await page.getByRole("button", { name: "Abrir comanda agora", exact: true }).click();
      }
      await page.waitForURL(/\/b\/comanda\//);
      comandaUrl = page.url();
    } else {
      await page.goto(comandaUrl, { waitUntil: "networkidle" });
    }
    return page.url();
  }
  await page.goto(`${base}/agendar`, { waitUntil: "networkidle" });
  if (flow === "lista-espera") {
    // Corte no dia lotado: em vez dos horários, "Entrar na lista de espera deste dia".
    await page.getByRole("link", { name: "Escolher Corte", exact: true }).click();
    await page.waitForURL(/servico=/);
    await page.goto(`${page.url()}&dia=${process.env.FULL_DAY}`, { waitUntil: "networkidle" });
    await page.locator("[data-lista-espera]").waitFor();
    return page.url();
  }
  await page.locator('a[aria-label^="Escolher "]').first().click();
  await page.waitForURL(/servico=/);
  await page.locator("ul.grid-cols-4 a").first().click();
  await page.waitForURL(/hora=/);
  if (flow === "horario") return page.url();
  await page.getByRole("link", { name: "Continuar" }).click();
  await page.waitForURL(/\/agendar\/confirmar/);
  await page.waitForLoadState("networkidle");
  if (flow === "confirmar") return page.url();
  await page.locator('input[name="nome"]').fill("Cliente Print");
  await page.locator('input[name="whatsapp"]').fill(`11 98888-${String(1000 + phoneSeq++)}`);
  await page.locator('form button[type="submit"]').click();
  await page.waitForURL(/\/agendar\/pronto/);
  return page.url();
}

const only = process.env.SHOTS_ONLY?.split(",").filter(Boolean);
const SCREENS = only ? ALL_SCREENS.filter((s) => only.includes(s.name)) : ALL_SCREENS;
const WIDTHS = process.env.SHOTS_WIDTHS ? process.env.SHOTS_WIDTHS.split(",").map(Number) : [390, 1280, 1440];

mkdirSync(out, { recursive: true });
const browser = await launchBrowser();
const problems = [];

try {
  for (const width of [360, ...WIDTHS]) {
    const context = await browser.newContext({ viewport: { width, height: width < 1024 ? 844 : 900 }, deviceScaleFactor: 2, locale: "pt-BR" });
    const page = await context.newPage();
    for (const screen of SCREENS) {
      await context.clearCookies();
      if (screen.as) await context.addCookies([{ name: "bb_dev_session", value: USERS[screen.as], url: base }]);
      if (screen.flow) {
        try {
          screen.path = new URL(await runFlow(page, screen.flow)).pathname;
          await page.waitForLoadState("networkidle");
        } catch (e) {
          problems.push(`${screen.name} em ${width}px: fluxo falhou (${e.message.split("\n")[0]})`);
          continue;
        }
      } else {
        const response = await page.goto(`${base}${screen.path}`, { waitUntil: "networkidle" });
        if (!response?.ok()) {
          problems.push(`${screen.path}: HTTP ${response?.status()}`);
          continue;
        }
      }
      await page.waitForTimeout(1000); // fim da animação da barra do poste
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      if (overflow > 0) problems.push(`${screen.path} em ${width}px: rolagem horizontal de ${overflow}px`);
      // Uma navegação principal visível em TODAS as telas, inclusive nos fluxos.
      const navs = page.locator('nav[aria-label="Principal"]');
      let visible = 0;
      for (let i = 0; i < (await navs.count()); i++) if (await navs.nth(i).isVisible()) visible++;
      if (visible !== 1) problems.push(`${screen.path} em ${width}px: ${visible} navegações principais visíveis (esperado 1)`);
      // A barra de baixo é fixa: um item cortado não vira rolagem, então confere item por item.
      const cut = await page.evaluate(() =>
        [...document.querySelectorAll('nav[aria-label="Principal"] li')]
          .filter((li) => li.getClientRects().length > 0)
          .filter((li) => [li, ...li.querySelectorAll("span")].some((el) => el.getBoundingClientRect().right > window.innerWidth + 0.5))
          .map((li) => li.innerText.replace(/\s+/g, " ")),
      );
      if (cut.length > 0) problems.push(`${screen.path} em ${width}px: item da navegação cortado (${cut.join(", ")})`);
      const side = screen.path.startsWith("/b/") && width >= 1024;
      const sideOk = !side || (await page.locator('nav[aria-label="Principal"].fixed.inset-y-0').isVisible());
      if (!sideOk) problems.push(`${screen.path} em ${width}px: sem o menu lateral do desktop`);
      if (screen.sheet) {
        try {
          await SHEETS[screen.sheet](page);
          await page.locator("dialog[open]").first().waitFor();
        } catch (e) {
          problems.push(`${screen.name} em ${width}px: painel não abriu (${e.message.split("\n")[0]})`);
          continue;
        }
        await page.waitForTimeout(400);
        if (width !== 360) await page.screenshot({ path: join(out, `${screen.name}-${width}.png`) });
        await page.keyboard.press("Escape");
        continue;
      }
      if (screen.calendar) {
        await page.getByRole("button", { name: /^Abrir calendário/ }).first().click();
        await page.getByRole("dialog").waitFor();
        await page.waitForLoadState("networkidle"); // a lotação do mês
        const panel = await page.getByRole("dialog").evaluate((el) => el.scrollWidth - el.clientWidth);
        if (panel > 0) problems.push(`${screen.path} em ${width}px: calendário com rolagem horizontal de ${panel}px`);
        await page.waitForTimeout(200);
        if (width !== 360) await page.screenshot({ path: join(out, `${screen.name}-${width}.png`) });
        continue;
      }
      if (screen.alert || screen.bell) {
        if (screen.alert) {
          const visitor = await browser.newContext({ locale: "pt-BR" });
          await runFlow(await visitor.newPage(), "pronto");
          await visitor.close();
          await page.waitForTimeout(2_000);
          await page.evaluate(() => window.dispatchEvent(new Event("focus"))); // como voltar para a aba
          await page.locator("[data-aviso-novo]").waitFor();
        } else {
          await page.locator('button[aria-label^="Notificações"]:visible').first().click();
          await page.getByRole("dialog").waitFor();
        }
        await page.waitForTimeout(200);
        if (width !== 360) await page.screenshot({ path: join(out, `${screen.name}-${width}.png`) });
        continue;
      }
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
