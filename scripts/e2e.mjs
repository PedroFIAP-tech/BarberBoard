// Teste de ponta a ponta no navegador (pnpm e2e; chamado por scripts/screenshots.sh com E2E=1, que sobe
// o banco com o seed fictício e o servidor). Nunca roda contra o Supabase: só servidor local.
//
// 1. Cliente SEM cadastro agenda um Corte → Paulo abre a comanda na Agenda → adiciona um produto → paga
//    dividido (Pix + Dinheiro) → Caixa, Números (dia) e Metas (Unidade) sobem exatamente o total da
//    comanda; Pix e Dinheiro do Caixa sobem cada um a sua parte; a gaveta sobe só o dinheiro.
// 2. Assinante do clube (cliente do DevAuth) agenda → Paulo abre a comanda → Clube "Corte N de 2" →
//    o Caixa não muda, os Números contam +1 visita de assinante e o cliente vê +1 corte usado.
// 3. A exportação .xlsx baixa um arquivo válido; /privacidade, /termos e os links no Entrar.
// 4. Agenda em grade (amanhã, aberto o dia todo neste banco): tocar num horário vazio → Novo
//    agendamento → o bloco aparece; arrastar (mouse) no mesmo barbeiro move direto, com "Avisar no
//    WhatsApp" e Desfazer (volta); arrastar para outro barbeiro pede confirmação; soltar em cima de
//    outro cliente mostra o motivo em vermelho e não move; toque longo + arrastar no celular move.
// 7. Notificações: o cliente agenda pelo app → Paulo vê o contador subir e o aviso no canto sem mexer em
//    nada; tocar na lista abre o dia na Agenda e marca como lida; "Marcar todas como lidas" zera.
//
// 8. Lista de espera: dia lotado (FULL_DAY do screenshots.sh) → quem espera liga os avisos e entra na lista
//    → outro cliente desmarca pelo app → o 1º fica com a vez, aceita e o horário aparece na Agenda.
// 0. Avisos no celular: o dono liga no Mais; os agendamentos seguintes tentam o push (que falha de
//    propósito) sem quebrar nada.
//
// Uso: node scripts/e2e.mjs http://localhost:3100

import { launchBrowser } from "./test-browser.mjs";

const [base = "http://localhost:3100"] = process.argv.slice(2);
const host = new URL(base).hostname;
if (host !== "localhost" && host !== "127.0.0.1") throw new Error("O e2e só roda contra um servidor local.");

const PAULO = "00000000-0000-4000-8000-000000000001";
const LUIZ = "00000000-0000-4000-8000-000000000002";
const CLIENTE = "00000000-0000-4000-8000-000000000003";

let failures = 0;
function check(label, actual, expected, tolerance = 0) {
  const ok = Math.abs(actual - expected) <= tolerance;
  if (!ok) failures++;
  console.log(`${ok ? "✓" : "✗"} ${label}: ${actual}${ok ? "" : ` (esperado ${expected})`}`);
}

/** "R$ 1.234,56" (com quebras e espaços entre as partes) → centavos. Sem centavos ("R$ 3.234") → reais × 100. */
function cents(match) {
  if (!match) throw new Error("valor não encontrado na tela");
  const reais = Number(match[1].replace(/\./g, ""));
  return reais * 100 + (match[2] ? Number(match[2]) : 0);
}
const MONEY = String.raw`R\$\s*([\d.]+)(?:\s*,\s*(\d{2}))?`;
const text = async (page) => (await page.locator("main").innerText()).replace(/\s+/g, " ");

async function goto(page, path) {
  const res = await page.goto(`${base}${path}`, { waitUntil: "networkidle" });
  if (!res?.ok()) throw new Error(`${path}: HTTP ${res?.status()}`);
}

async function readCaixa(page) {
  await goto(page, "/b/caixa");
  const t = await text(page);
  return {
    entrou: cents(t.match(new RegExp(`Entrou hoje\\s*${MONEY}`, "i"))),
    pix: cents(t.match(new RegExp(`Pix(?:\\s*\\d+%)?\\s*${MONEY}`))),
    dinheiro: cents(t.match(new RegExp(`Dinheiro(?:\\s*\\d+%)?\\s*${MONEY}`))),
    // A gaveta só aparece no dia com movimento (num dia vazio, como um domingo, ela some; na segunda o
    // aviso é "A barbearia fecha às segundas"): sem ela, 0.
    dinheiroGaveta: /Nenhuma comanda fechada neste dia|A barbearia fecha às segundas/.test(t) ? 0 : cents(t.match(new RegExp(`Dinheiro recebido(?: hoje)?\\s*${MONEY}`, "i"))),
  };
}
async function readNumeros(page) {
  await goto(page, "/b/numeros?periodo=dia&recorte=unidade");
  const top = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  const t = await text(page);
  const assinante = t.match(/Visitas de assinante\s*(\d+)/i);
  return { total: cents(top.match(new RegExp(`Entrou hoje\\s*${MONEY}`, "i"))), visitasClube: assinante ? Number(assinante[1]) : 0 };
}
async function readMetas(page) {
  await goto(page, "/b/metas?recorte=unidade");
  const t = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  return { feito: cents(t.match(new RegExp(`${MONEY}\\s*de R\\$`))) };
}

/** Agenda: serviço → primeiro horário → Confirmar → Pronto. Devolve "Paulo"/"Luiz" e o horário. */
async function book(page, { service, name, whatsapp }) {
  await goto(page, "/agendar");
  await page.getByRole("link", { name: `Escolher ${service}`, exact: true }).click();
  await page.waitForURL(/servico=/);
  await page.locator("ul.grid-cols-4 a").first().click();
  await page.waitForURL(/hora=/);
  await page.getByRole("link", { name: "Continuar" }).click();
  await page.waitForURL(/\/agendar\/confirmar/);
  await page.waitForLoadState("networkidle"); // hidratado antes de digitar
  const nome = page.locator('input[name="nome"]');
  if (name) {
    await nome.waitFor();
    await nome.fill(name);
    await page.locator('input[name="whatsapp"]').fill(whatsapp);
  }
  await page.getByRole("button", { name: "Confirmar agendamento" }).click();
  try {
    await page.waitForURL(/\/agendar\/pronto|\/meus-horarios/); // com conta, vai direto para Meus horários
  } catch (e) {
    const inputs = await page.locator("form input").evaluateAll((els) => els.map((e) => `${e.name}=${e.type === "hidden" ? "(h)" : e.value} ${e.validationMessage}`));
    console.error(`Campos: ${inputs.join(" | ")}`);
    console.error(`Confirmar não foi para o Pronto. Tela: ${(await page.locator("body").innerText()).replace(/\s+/g, " ").slice(0, 600)}`);
    throw e;
  }
  await page.getByText(/(?:marcado|Agendado) com o/).first().waitFor();
  const t = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  const m = t.match(/(?:marcado|Agendado) com o (\w+) .*?às (\d{2}:\d{2})/);
  if (!m) throw new Error(`Pronto sem barbeiro e horário: ${t.slice(0, 300)}`);
  return { barber: m[1], time: m[2] };
}

/** Na Agenda do barbeiro do agendamento, abre a comanda da linha daquele horário. */
async function openComanda(page, { barber, time }) {
  await goto(page, "/b/agenda?visao=lista");
  await page.getByRole("link", { name: barber, exact: true }).click();
  await page.waitForLoadState("networkidle");
  const row = page.locator("li").filter({ hasText: time }).filter({ has: page.getByRole("button", { name: "Abrir comanda" }) });
  try {
    await row.first().getByRole("button", { name: "Abrir comanda" }).click({ timeout: 15_000 });
  } catch (e) {
    console.error(`Agenda sem "Abrir comanda" às ${time} (${page.url()}): ${(await page.locator("main").innerText()).replace(/\s+/g, " ").slice(0, 900)}`);
    throw e;
  }
  await page.waitForURL(/\/b\/comanda\//);
  await page.waitForLoadState("networkidle");
}

async function comandaTotal(page) {
  const t = await text(page);
  return cents(t.match(new RegExp(`Total\\s*${MONEY}`)));
}

// ── Agenda em grade ──────────────────────────────────────────────────────────────────────────────

const pad = (n) => String(n).padStart(2, "0");
const hhmm = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
/** Amanhã em Brasília (aaaa-mm-dd). */
const TOMORROW = (() => {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
  return new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
})();

/** Corpo da coluna do barbeiro na grade (o cabeçalho tem o nome) e o minuto do início da janela. */
async function gridColumn(page, barber) {
  const body = page.locator(`section[aria-label="${barber}"] [data-coluna]`);
  const start = Number(await page.locator("[data-agenda-grade]").getAttribute("data-inicio"));
  return { body, start };
}

/** Px por minuto na tela: 2 no celular, 2,25 no desktop do barbeiro (--agenda-scale, grid-scale.ts). */
async function ppm(page) {
  const scale = await page.locator("[data-agenda-grade]").evaluate((el) => parseFloat(getComputedStyle(el).getPropertyValue("--agenda-scale")) || 1);
  return 2 * scale;
}

/** Rola a grade até o minuto e devolve o ponto (na tela) daquele minuto na coluna do barbeiro. */
async function pointAt(page, barber, minute) {
  const { body, start } = await gridColumn(page, barber);
  const px = await ppm(page);
  // A página rola até a grade (ela tem a altura da tela, acima da barra de baixo) e a grade até o minuto.
  await page.locator("[data-agenda-grade]").evaluate((el, y) => {
    el.scrollIntoView({ block: "start" });
    el.scrollTop = Math.max(0, y - 200);
  }, (minute - start) * px);
  const box = await body.boundingBox();
  return { x: box.x + box.width / 2, y: box.y + (minute - start) * px + 4 };
}

/** Bloco de um cliente na grade: coluna (barbeiro) e horário escrito na faixa. */
async function blockOf(page, name) {
  const block = page.locator("[data-evento]").filter({ hasText: name }).first();
  await block.waitFor();
  const strip = (await block.innerText()).match(/(\d{2}:\d{2})–(\d{2}:\d{2})/);
  const barber = await block.evaluate((el) => el.closest("section[aria-label]")?.getAttribute("aria-label"));
  return { block, barber, start: strip?.[1], end: strip?.[2] };
}

/** Espera o bloco chegar ao lugar (a agenda atualiza logo depois do aviso). */
async function waitBlock(page, name, { barber, start }) {
  let r;
  for (let i = 0; i < 25; i++) {
    r = await blockOf(page, name);
    if (r.start === start && (!barber || r.barber === barber)) return r;
    await page.waitForTimeout(200);
  }
  return r;
}

async function waitToast(page, pattern) {
  const toast = page.locator('[aria-live="polite"]').filter({ hasText: pattern });
  await toast.first().waitFor({ timeout: 10_000 });
  return toast.first();
}

/** Arrasta com o mouse do meio do bloco para (dx, dy), em passos (o dnd-kit ativa depois de 6 px). */
async function mouseDrag(page, block, { dx = 0, dy = 0, toX = null }) {
  await block.scrollIntoViewIfNeeded();
  const box = await block.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + Math.min(box.height / 2, 40);
  await page.mouse.move(x, y);
  await page.mouse.down();
  const endX = toX ?? x + dx;
  for (let i = 1; i <= 12; i++) await page.mouse.move(x + ((endX - x) * i) / 12, y + (dy * i) / 12);
  await page.waitForTimeout(150);
  return async () => page.mouse.up();
}

/** Toque longo (~450 ms) e arrastar dy px, com eventos de toque de verdade (CDP). */
async function touchDrag(page, block, dy) {
  await block.scrollIntoViewIfNeeded();
  const box = await block.boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + Math.min(box.height / 2, 40));
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, py) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: py }] });
  await touch("touchStart", y);
  await page.waitForTimeout(450);
  for (let i = 1; i <= 10; i++) {
    await touch("touchMove", Math.round(y + (dy * i) / 10));
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(150);
  await touch("touchEnd", y + dy);
}

/** Deslizar sem segurar (toque e já arrastar): rola a grade, não pega o bloco. */
async function touchSwipe(page, block, dy) {
  const box = await block.boundingBox();
  const x = Math.round(box.x + box.width / 2);
  const y = Math.round(box.y + Math.min(box.height / 2, 40));
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, py) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y: py }] });
  await touch("touchStart", y);
  for (let i = 1; i <= 10; i++) {
    await touch("touchMove", Math.round(y + (dy * i) / 10));
    await page.waitForTimeout(10);
  }
  await touch("touchEnd", y + dy);
  await page.waitForTimeout(600);
}

const browser = await launchBrowser();
try {
  const staff = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  await staff.addCookies([{ name: "bb_dev_session", value: PAULO, url: base }]);
  const p = await staff.newPage();

  // ── 0. Avisos no celular: o dono liga no Mais (inscrição falsa do test-browser.mjs; o envio falha na
  // criptografia e nada sai para a internet). Daqui em diante todo agendamento do cliente tenta o push,
  // e o resto do teste prova que a falha do push não quebra nada.
  await goto(p, "/b/mais");
  await p.getByRole("button", { name: "Receber avisos no celular" }).click();
  await p.getByText("Avisos ligados neste aparelho").waitFor();
  await goto(p, "/b/mais");
  await p.getByText("Avisos ligados neste aparelho").waitFor();
  check("Avisos: o dono liga no Mais e continua ligado ao voltar à tela", 1, 1);

  // ── 1. Cliente sem cadastro, produto e pagamento dividido ─────────────────────────────────────
  const visitor = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  const v = await visitor.newPage();
  // Preço do Corte (R$ 50) e economia do clube calculada dele: 2 × 50 − 89 = R$ 11.
  await goto(v, "/agendar");
  const corteRow = (await v.locator("li").filter({ has: v.getByRole("link", { name: "Escolher Corte", exact: true }) }).first().innerText()).replace(/\s+/g, " ");
  check("Agendar: Corte custa R$ 50", cents(corteRow.match(new RegExp(MONEY))), 5000);
  await goto(v, "/clube");
  const club = await text(v);
  check("Clube: avulso sairia R$ 100", cents(club.match(new RegExp(`Avulso sairia\\s*${MONEY}`))), 10000);
  check("Clube: você economiza R$ 11", cents(club.match(new RegExp(`economiza\\s*${MONEY}`))), 1100);
  await goto(v, "/");
  check("Barbearia: botão Chamar no WhatsApp", (await v.getByRole("link", { name: "Chamar no WhatsApp" }).getAttribute("href"))?.startsWith("https://wa.me/5511943266755") ? 1 : 0, 1);
  const booking = await book(v, { service: "Corte", name: "Cliente Ponta a Ponta", whatsapp: "11 97777-1234" });
  console.log(`Agendado sem cadastro: ${booking.barber}, ${booking.time}`);
  await goto(v, "/meus-horarios");
  check("Meus horários (sem conta) mostra o agendamento", (await text(v)).includes(booking.time) ? 1 : 0, 1);

  const caixa0 = await readCaixa(p);
  const num0 = await readNumeros(p);
  const metas0 = await readMetas(p);

  await openComanda(p, booking);
  // Aba Comandas: a comanda aberta aparece em Abertas (padrão) e o toque abre a mesma comanda.
  const comandaPath = new URL(p.url()).pathname;
  await goto(p, "/b/comandas?barbeiro=todos");
  const listed = p.locator(`a[href^="${comandaPath}?de=comandas"]`);
  check("Comandas: aberta aparece em Abertas", await listed.count(), 1);
  await listed.click();
  await p.waitForURL((u) => u.pathname === comandaPath);
  await p.waitForLoadState("networkidle");
  check("Comandas: o toque abre a mesma comanda", new URL(p.url()).pathname === comandaPath ? 1 : 0, 1);
  await p.getByRole("button", { name: "+ Produto" }).waitFor(); // a comanda chega por streaming
  const semProduto = await comandaTotal(p);
  await p.getByRole("button", { name: "+ Produto" }).click();
  await p.locator("ul.grid-cols-2 button").first().click();
  // Espera o total subir (e não um tempo fixo): com o servidor lento, o total lido seria o antigo.
  let total = semProduto;
  for (let i = 0; i < 150 && total === semProduto; i++) {
    await p.waitForTimeout(100);
    total = await comandaTotal(p);
  }
  if (total === semProduto) throw new Error(`O produto não entrou no total da comanda (${total} centavos).`);
  const pix = Math.floor(total / 2 / 100) * 100; // Pix em reais inteiros; o resto no dinheiro
  const dinheiro = total - pix;
  await p.getByRole("button", { name: "Dividir em duas formas ou mais" }).click();
  await p.getByLabel("Valor em Pix").fill((pix / 100).toFixed(2).replace(".", ","));
  await p.getByLabel("Valor em Dinheiro").fill((dinheiro / 100).toFixed(2).replace(".", ","));
  await p.getByRole("button", { name: /^Finalizar comanda, .* em 2 formas$/ }).click();
  await p.getByRole("button", { name: "Desfazer finalização" }).waitFor();
  console.log(`Comanda finalizada: total ${total} centavos (Pix ${pix} + Dinheiro ${dinheiro})`);

  const caixa1 = await readCaixa(p);
  const num1 = await readNumeros(p);
  const metas1 = await readMetas(p);
  check("Caixa: Entrou hoje sobe o total", caixa1.entrou - caixa0.entrou, total);
  check("Caixa: Pix sobe a parte do Pix", caixa1.pix - caixa0.pix, pix);
  check("Caixa: Dinheiro sobe a parte do dinheiro", caixa1.dinheiro - caixa0.dinheiro, dinheiro);
  check("Caixa: gaveta (dinheiro recebido) sobe só o dinheiro", caixa1.dinheiroGaveta - caixa0.dinheiroGaveta, dinheiro);
  check("Números (dia): total sobe o total", num1.total - num0.total, total);
  check("Caixa e Números contam o mesmo do dia (sem recorrência hoje)", caixa1.entrou - caixa0.entrou, num1.total - num0.total);
  check("Metas (Unidade): feito sobe o total (em reais, ±R$ 1)", metas1.feito - metas0.feito, total, 100);

  // ── 2. Assinante do clube consome 1 dos 2 cortes ───────────────────────────────────────────────
  const member = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  await member.addCookies([{ name: "bb_dev_session", value: CLIENTE, url: base }]);
  const m = await member.newPage();
  await goto(m, "/clube");
  const usados0 = Number(((await text(m)).match(/(\d+)\s*cortes? usados?/i) ?? [0, NaN])[1]);
  const memberBooking = await book(m, { service: "Corte" });
  console.log(`Assinante agendou: ${memberBooking.barber}, ${memberBooking.time} (cortes usados antes: ${usados0})`);

  await openComanda(p, memberBooking);
  const clube = p.getByRole("button", { name: /^Clube \(assinante\)/ });
  const label = (await clube.innerText()).replace(/\s+/g, " ");
  check(`Comanda oferece o clube (${label})`, label.includes(`Corte ${usados0 + 1} de 2`) ? 1 : 0, 1);
  await clube.click();
  await p.getByRole("button", { name: /^Finalizar no clube/ }).click();
  await p.getByRole("button", { name: "Desfazer finalização" }).waitFor();

  const caixa2 = await readCaixa(p);
  const num2 = await readNumeros(p);
  check("Caixa: visita de clube não muda o Entrou", caixa2.entrou - caixa1.entrou, 0);
  check("Números: +1 visita de assinante", num2.visitasClube - num1.visitasClube, 1);
  await goto(m, "/clube");
  const usados1 = Number(((await text(m)).match(/(\d+)\s*cortes? usados?/i) ?? [0, NaN])[1]);
  check("Clube do cliente: +1 corte usado", usados1 - usados0, 1);
  check("Clube do cliente: no máximo 2 cortes no ciclo", usados1 <= 2 ? 1 : 0, 1);

  // ── 3. Exportação .xlsx (exceljs fora do bundle) e páginas legais ──────────────────────────────
  const xlsx = await p.request.get(`${base}/b/numeros/exportar?periodo=mes`);
  const body = await xlsx.body();
  check("Exportar .xlsx: 200 e arquivo zip (PK)", xlsx.status() === 200 && body.subarray(0, 2).toString() === "PK" ? 1 : 0, 1);
  for (const [path, title] of [["/privacidade", "Privacidade"], ["/termos", "Termos de uso"]]) {
    await goto(v, path);
    check(`${path}: abre com o contato da barbearia`, (await v.getByRole("heading", { name: title, level: 1 }).count()) === 1 && (await text(v)).includes("(11) 94326-6755") ? 1 : 0, 1);
  }
  await goto(v, "/entrar");
  check("Entrar: links de termos e privacidade", (await v.locator('main a[href="/termos"], main a[href="/privacidade"]').count()) === 2 ? 1 : 0, 1);

  // ── 3b. Login: /entrar sem "Sou da barbearia"; Sair limpa a sessão e volta para /entrar ─────────
  const entrar = await text(v);
  check("Entrar: \"É da barbearia? Entre com seu Google acima.\"", entrar.includes("É da barbearia? Entre com seu Google acima.") ? 1 : 0, 1);
  check("Entrar: sem \"Sou da barbearia\" nem \"Sou cliente\"", /Sou da barbearia|Sou cliente/.test(entrar) ? 1 : 0, 0);
  const leaving = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  await leaving.addCookies([
    { name: "bb_dev_session", value: PAULO, url: base },
    { name: "sb-local-auth-token", value: "x", url: base },
  ]);
  const l = await leaving.newPage();
  await goto(l, "/b/mais");
  await l.locator('form[action="/sair"] button').first().click();
  await l.waitForURL(/\/entrar$/);
  check("Sair: volta para /entrar", new URL(l.url()).pathname === "/entrar" ? 1 : 0, 1);
  const left = (await leaving.cookies(base)).map((c) => c.name).filter((n) => n === "bb_dev_session" || n.startsWith("sb-"));
  check("Sair: cookies da sessão apagados (DevAuth e sb-*)", left.length, 0);
  await l.goto(`${base}/b/agenda`, { waitUntil: "networkidle" });
  check("Sair: a área do barbeiro pede login de novo", new URL(l.url()).pathname === "/entrar" ? 1 : 0, 1);
  await leaving.close();

  // ── 3c. Comissão: Luiz vê a dele; o dono vê Comissões e nunca tem comissão ───────────────────
  const luizCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  await luizCtx.addCookies([{ name: "bb_dev_session", value: LUIZ, url: base }]);
  const lz = await luizCtx.newPage();
  await goto(lz, "/b/comissoes");
  check("Comissão: Luiz abre \"Minha comissão do mês\"", await lz.getByRole("heading", { name: "Minha comissão do mês", level: 1 }).count(), 1);
  await goto(lz, "/b/comissoes/regra");
  check("Comissão: Luiz não edita a regra", new URL(lz.url()).pathname === "/b/comissoes/regra" ? 0 : 1, 1);
  await luizCtx.close();
  await goto(p, "/b/comissoes");
  check("Comissões: o dono vê a lista", await p.getByRole("heading", { name: "Comissões", level: 1 }).count(), 1);
  check("Comissões: o dono (Paulo) aparece sem comissão", (await text(p)).includes("Dono: sem comissão") ? 1 : 0, 1);
  check("Comissões: Luiz com pendente tem \"Registrar pagamento\"", (await text(p)).includes("Registrar pagamento") ? 1 : 0, 1);

  // ── 3d. Metas: mês sem meta mostra "Definir metas" ─────────────────────────────────────────────
  const emptyMonth = new Date(Date.now() - 200 * 86_400_000).toISOString().slice(0, 7);
  await goto(p, `/b/metas?mes=${emptyMonth}`);
  check("Metas vazia: botão Definir metas", await p.getByRole("link", { name: "Definir metas" }).count(), 1);

  // ── 4. Agenda em grade: tocar no vazio, agendar, arrastar, conflito e desfazer ────────────────
  const desk = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: "pt-BR" });
  await desk.addCookies([{ name: "bb_dev_session", value: PAULO, url: base }]);
  const d = await desk.newPage();
  const agenda = `/b/agenda?dia=${TOMORROW}&barbeiro=todos`;
  await goto(d, agenda);

  // Tocar num horário vazio (20:00 do Paulo) → Novo agendamento, com barbeiro e hora preenchidos.
  const at20 = await pointAt(d, "Paulo", 20 * 60);
  await d.mouse.click(at20.x, at20.y);
  await d.getByRole("dialog").getByRole("button", { name: "Novo agendamento" }).click();
  check("Novo agendamento: horário já vem preenchido (20:00)", (await d.locator('select[name="horario"]').inputValue()) === String(20 * 60) ? 1 : 0, 1);
  await d.locator('input[name="nome"]').fill("Remarcar Teste");
  await d.locator('input[name="whatsapp"]').fill("11 96666-1234");
  await d.getByRole("dialog").getByRole("button", { name: "Marcar na agenda" }).click();
  await waitToast(d, /Marcado: Remarcar/);
  let r = await blockOf(d, "Remarcar Teste");
  check("Tocar no vazio e agendar: bloco aparece no Paulo às 20:00", r.barber === "Paulo" && r.start === "20:00" ? 1 : 0, 1);
  const duration = (Number(r.end.slice(0, 2)) * 60 + Number(r.end.slice(3))) - 20 * 60;

  // Outro cliente às 22:00 (para o conflito).
  const at22 = await pointAt(d, "Paulo", 22 * 60);
  await d.mouse.click(at22.x, at22.y);
  await d.getByRole("dialog").getByRole("button", { name: "Novo agendamento" }).click();
  await d.locator('input[name="nome"]').fill("Conflito Teste");
  await d.getByRole("dialog").getByRole("button", { name: "Marcar na agenda" }).click();
  await waitToast(d, /Marcado: Conflito/);

  // Arrastar no mesmo barbeiro e dia: move direto (sem confirmação), com WhatsApp e Desfazer.
  r = await blockOf(d, "Remarcar Teste");
  let drop = await mouseDrag(d, r.block, { dy: 60 * (await ppm(d)) });
  await drop();
  const moved = await waitToast(d, /Remarcado: Remarcar, amanhã 21:00/);
  check("Arrastar (mesmo barbeiro): sem confirmação", (await d.getByRole("heading", { name: "Remarcar?" }).count()) === 0 ? 1 : 0, 1);
  const wa = await moved.getByRole("link", { name: "Avisar no WhatsApp" }).getAttribute("href");
  check(
    "Avisar no WhatsApp: wa.me do cliente com a mensagem pronta",
    wa?.startsWith("https://wa.me/5511966661234?text=") && decodeURIComponent(wa.split("text=")[1]).includes("seu horário na Barbearia PH mudou para amanhã 21:00 com o Paulo") ? 1 : 0,
    1,
  );
  r = await waitBlock(d, "Remarcar Teste", { start: "21:00" });
  check("Arrastar: bloco às 21:00", r.start === "21:00" ? 1 : 0, 1);
  await moved.getByRole("button", { name: "Desfazer" }).click();
  await waitToast(d, /Voltou para amanhã 20:00/);
  r = await waitBlock(d, "Remarcar Teste", { start: "20:00" });
  check("Desfazer: bloco volta para 20:00", r.start === "20:00" ? 1 : 0, 1);

  // Soltar em cima de outro cliente: prévia vermelha com o motivo e não move.
  drop = await mouseDrag(d, r.block, { dy: 2 * 60 * (await ppm(d)) });
  const ghost = await d.locator("main").innerText();
  check("Conflito: prévia mostra o motivo enquanto arrasta", ghost.includes(`Choca com Conflito (22:00–${hhmm(22 * 60 + duration)})`) ? 1 : 0, 1);
  await drop();
  await waitToast(d, /Não dá para soltar aí: Choca com Conflito/);
  r = await blockOf(d, "Remarcar Teste");
  check("Conflito: bloco continua às 20:00", r.start === "20:00" ? 1 : 0, 1);

  // Outro barbeiro: pede confirmação e move para a coluna do Luiz.
  const luizBox = await d.locator('section[aria-label="Luiz"] [data-coluna]').boundingBox();
  drop = await mouseDrag(d, r.block, { toX: luizBox.x + luizBox.width / 2 });
  await drop();
  await d.getByRole("heading", { name: "Remarcar?" }).waitFor();
  // O dnd-kit segura os cliques por 50 ms depois de soltar (para o soltar não virar clique).
  await d.waitForTimeout(150);
  await d.getByRole("dialog").getByRole("button", { name: "Remarcar", exact: true }).click();
  await waitToast(d, /Remarcado: Remarcar, amanhã 20:00 com Luiz/);
  r = await waitBlock(d, "Remarcar Teste", { barber: "Luiz", start: "20:00" });
  check("Outro barbeiro: confirmou e foi para o Luiz", r.barber === "Luiz" && r.start === "20:00" ? 1 : 0, 1);

  // Celular: toque longo e arrastar meia hora para baixo.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, locale: "pt-BR" });
  await phone.addCookies([{ name: "bb_dev_session", value: PAULO, url: base }]);
  const t = await phone.newPage();
  await goto(t, agenda);
  r = await blockOf(t, "Remarcar Teste");
  await touchDrag(t, r.block, 30 * (await ppm(t)));
  await waitToast(t, /Remarcado: Remarcar, amanhã 20:30/);
  r = await waitBlock(t, "Remarcar Teste", { start: "20:30" });
  check("Celular: toque longo + arrastar move para 20:30", r.start === "20:30" ? 1 : 0, 1);
  const grid = t.locator("[data-agenda-grade]");
  const scrollBefore = await grid.evaluate((el) => el.scrollTop);
  await touchSwipe(t, r.block, -160);
  const scrollAfter = await grid.evaluate((el) => el.scrollTop);
  r = await blockOf(t, "Remarcar Teste");
  check("Celular: deslizar sem segurar rola a grade e não move o bloco", scrollAfter > scrollBefore && r.start === "20:30" ? 1 : 0, 1);

  // ── 5. Calendário (DatePicker): cliente, limites, teclado, mês e Bloquear em outro dia ─────────
  await goto(v, "/agendar");
  await v.locator('a[aria-label^="Escolher "]').first().click();
  await v.waitForURL(/servico=/);
  await v.getByRole("button", { name: "Abrir calendário" }).click();
  const cal = v.getByRole("dialog");
  const focusedDay = () => v.evaluate(() => document.activeElement?.getAttribute("data-dia"));
  check("Calendário do cliente: abre com o foco no dia escolhido", /^\d{4}-/.test((await focusedDay()) ?? "") ? 1 : 0, 1);
  const before = v.url();
  const off = cal.locator('button[data-dia][aria-disabled="true"]');
  if ((await off.count()) > 0) await off.first().click({ force: true });
  check("Calendário do cliente: dia indisponível não navega", (await cal.isVisible()) && v.url() === before ? 1 : 0, 1);
  await v.keyboard.press("Escape");
  await cal.waitFor({ state: "hidden" });
  check("Calendário: Esc fecha e o foco volta ao botão", (await v.evaluate(() => document.activeElement?.getAttribute("aria-label"))) === "Abrir calendário" ? 1 : 0, 1);
  await v.getByRole("button", { name: "Abrir calendário" }).click();
  if ((await cal.locator(`button[data-dia="${TOMORROW}"]`).count()) === 0) await cal.getByRole("button", { name: "Próximo mês" }).click();
  await cal.locator(`button[data-dia="${TOMORROW}"]`).click();
  await v.waitForURL(new RegExp(`dia=${TOMORROW}`));
  await v.locator("ul.grid-cols-4 a").first().waitFor();
  check("Calendário do cliente: escolher amanhã mostra os horários dele", 1, 1);

  await goto(d, "/b/caixa");
  await d.getByRole("button", { name: /^Abrir calendário/ }).click();
  const start = await d.evaluate(() => document.activeElement?.getAttribute("data-dia"));
  await d.keyboard.press("ArrowRight"); // hoje é o máximo do Caixa: não sai do lugar
  check("Caixa: o calendário para em hoje", (await d.evaluate(() => document.activeElement?.getAttribute("data-dia"))) === start ? 1 : 0, 1);
  await d.keyboard.press("ArrowLeft");
  await d.keyboard.press("Enter");
  await d.waitForURL(/\/b\/caixa\?dia=/);
  check("Caixa: teclado escolhe ontem", new URL(d.url()).searchParams.get("dia") < start ? 1 : 0, 1);

  await goto(d, "/b/numeros?periodo=dia&recorte=unidade");
  await d.getByRole("button", { name: /^Escolher o mês/ }).click();
  await d.getByRole("dialog").getByRole("button", { name: "Ano anterior" }).click();
  await d.getByRole("dialog").locator('button[data-mes$="-03"]').click();
  await d.waitForURL(/periodo=mes/);
  check("Números: o calendário escolhe o mês", /data=\d{4}-03-01/.test(d.url()) ? 1 : 0, 1);

  // Bloquear a partir de amanhã e trocar o dia para hoje (que não está na grade).
  await goto(d, agenda);
  const at10 = await pointAt(d, "Paulo", 10 * 60);
  await d.mouse.click(at10.x, at10.y);
  await d.getByRole("dialog").getByRole("button", { name: /^Bloquear/ }).click();
  await d.getByRole("button", { name: /^Dia: / }).click();
  await d.getByRole("dialog").last().getByRole("button", { name: "Hoje", exact: true }).click();
  await d.locator('select[name="de"]').waitFor();
  await d.getByRole("dialog").getByRole("button", { name: "Bloquear", exact: true }).click();
  await waitToast(d, /Bloqueado das/);
  check("Bloquear: escolhe outro dia no calendário e grava", 1, 1);

  // ── 6. Mês no desktop: criar pelo dia, arrastar para outro dia, desfazer e dia fechado ─────────
  // Mês que vem: todos os dias são futuros e quase vazios.
  const nextMonth = (() => {
    const [y, m] = TOMORROW.split("-").map(Number);
    return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
  })();
  await goto(d, `/b/agenda?dia=${nextMonth}-01&barbeiro=todos&visao=mes`);
  const dayCells = await d.locator("[data-dia-mes]").evaluateAll((els) =>
    els.map((el) => ({ day: el.dataset.diaMes, closed: el.classList.contains("hachurado"), chips: el.querySelectorAll("[data-evento]").length })),
  );
  const [dayA, dayB] = dayCells.filter((c) => c.day.startsWith(nextMonth) && !c.closed && c.chips === 0).map((c) => c.day);
  const closedDay = dayCells.find((c) => c.day.startsWith(nextMonth) && c.closed && c.day > dayA).day;
  const cell = (day) => d.locator(`[data-dia-mes="${day}"]`);
  const chipIn = (day) => cell(day).locator("[data-evento]").filter({ hasText: "Mensal Teste" });
  const dragChip = async (from, to) => {
    await cell(from).scrollIntoViewIfNeeded();
    const a = await chipIn(from).boundingBox();
    const b = await cell(to).boundingBox();
    return mouseDrag(d, chipIn(from), { toX: b.x + b.width / 2, dy: b.y + b.height / 2 - (a.y + a.height / 2) });
  };

  await cell(dayA).click({ position: { x: 60, y: 100 } });
  await d.getByRole("dialog").getByRole("button", { name: "Novo agendamento" }).click();
  await d.locator('input[name="nome"]').fill("Mensal Teste");
  await d.locator('select[name="horario"]').selectOption(String(14 * 60));
  await d.getByRole("dialog").getByRole("button", { name: "Marcar na agenda" }).click();
  await chipIn(dayA).waitFor();
  check("Mês: tocar no vazio do dia e agendar mostra o atendimento às 14:00", (await chipIn(dayA).innerText()).includes("14:00") ? 1 : 0, 1);

  drop = await dragChip(dayA, dayB);
  await drop();
  await d.getByRole("heading", { name: "Remarcar?" }).waitFor();
  await d.waitForTimeout(150);
  await d.getByRole("dialog").getByRole("button", { name: "Remarcar", exact: true }).click();
  const monthToast = await waitToast(d, /Remarcado: Mensal/);
  await chipIn(dayB).waitFor();
  check("Mês: arrastar para outro dia mantém a hora", (await chipIn(dayB).innerText()).includes("14:00") && (await chipIn(dayA).count()) === 0 ? 1 : 0, 1);
  await monthToast.getByRole("button", { name: "Desfazer" }).click();
  await chipIn(dayA).waitFor();
  check("Mês: Desfazer volta para o dia de antes", (await chipIn(dayB).count()) === 0 ? 1 : 0, 1);

  drop = await dragChip(dayA, closedDay);
  await drop();
  await waitToast(d, /Não dá para soltar aí: (Fechado|Não atende)/);
  check("Mês: dia fechado mostra o motivo e não move", await chipIn(dayA).count(), 1);
  await d.waitForTimeout(450); // o clique logo depois de soltar é ignorado
  await chipIn(dayA).click();
  check("Mês: tocar no atendimento abre os detalhes", (await d.getByRole("dialog").innerText()).includes("14:00–") ? 1 : 0, 1);

  // ── 7. Notificações ────────────────────────────────────────────────────────────────────────────
  const unreadOf = async (page) => Number((await page.getByRole("button", { name: /^Notificações/ }).first().getAttribute("aria-label")).match(/\d+/)?.[0] ?? 0);
  await goto(d, "/b/mais"); // uma tela qualquer: não depende da Agenda
  const unread0 = await unreadOf(d);
  const noticed = await book(v, { service: "Corte", name: "Cliente do Aviso", whatsapp: "11 97777-0909" });
  const corner = d.locator("[data-aviso-novo]");
  await corner.waitFor({ timeout: 40_000 }); // a leitura de ~30 s, sem tocar em nada
  const cornerText = (await corner.innerText()).replace(/\s+/g, " ");
  check("Notificações: aviso no canto", cornerText.includes("Novo agendamento pelo cliente") && cornerText.includes(`Cliente do Aviso reservou Corte com ${noticed.barber} para`) && cornerText.includes(noticed.time) ? 1 : 0, 1);
  check("Notificações: contador sobe 1", (await unreadOf(d)) - unread0, 1);
  await d.getByRole("button", { name: /^Notificações/ }).first().click();
  await d.getByRole("dialog").getByRole("link", { name: /Cliente do Aviso/ }).click();
  await d.waitForURL(/\/b\/agenda\?dia=/);
  const noticedBlock = d.locator("[data-evento]").filter({ hasText: "Cliente do Aviso" });
  await noticedBlock.first().waitFor({ timeout: 10_000 }).catch(() => {});
  check("Notificações: tocar abre o dia na Agenda", await noticedBlock.count(), 1);
  await d.reload({ waitUntil: "networkidle" });
  check("Notificações: tocada fica lida (no banco)", await unreadOf(d), unread0);
  await d.getByRole("button", { name: /^Notificações/ }).first().click();
  const readAll = d.getByRole("button", { name: "Marcar todas como lidas" });
  if (unread0 > 0) {
    await readAll.click();
    await readAll.waitFor({ state: "detached" });
    await d.waitForLoadState("networkidle");
  }
  await d.reload({ waitUntil: "networkidle" });
  check("Notificações: marcar todas zera o contador", await unreadOf(d), 0);

  // ── 8. Lista de espera: dia lotado → entra na lista → outro desmarca → o 1º aceita → Agenda ─────
  const fullDay = process.env.FULL_DAY;
  if (!fullDay) throw new Error("FULL_DAY ausente (rode pelo pnpm e2e).");
  const corteOnFullDay = async (page) => {
    await goto(page, "/agendar");
    await page.getByRole("link", { name: "Escolher Corte", exact: true }).click();
    await page.waitForURL(/servico=/);
    const url = new URL(page.url());
    await goto(page, `${url.pathname}${url.search}&dia=${fullDay}`);
  };
  // Quem vai desmarcar ocupa a única vaga do dia pelo app.
  const leaverCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  const lv = await leaverCtx.newPage();
  await corteOnFullDay(lv);
  await lv.locator("ul.grid-cols-4 a").first().click();
  await lv.waitForURL(/hora=/);
  await lv.getByRole("link", { name: "Continuar" }).click();
  await lv.waitForURL(/\/agendar\/confirmar/);
  await lv.waitForLoadState("networkidle");
  await lv.locator('input[name="nome"]').fill("Quem Desmarca");
  await lv.locator('input[name="whatsapp"]').fill("11 97777-0808");
  await lv.getByRole("button", { name: "Confirmar agendamento" }).click();
  await lv.waitForURL(/\/agendar\/pronto/);
  await lv.getByText(/Agendado com o/).first().waitFor();
  const freed = ((await lv.locator("body").innerText()).replace(/\s+/g, " ").match(/às (\d{2}:\d{2})/) ?? [])[1];
  console.log(`Última vaga de ${fullDay}: ${freed}`);

  // Quem espera: o dia está lotado, liga os avisos e entra na lista.
  const waiterCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  const wt = await waiterCtx.newPage();
  await corteOnFullDay(wt);
  const join = wt.locator("[data-lista-espera]");
  await join.waitFor();
  check("Lista de espera: dia lotado oferece a lista", (await wt.locator("ul.grid-cols-4 a").count()) === 0 ? 1 : 0, 1);
  await join.getByRole("button", { name: "Receber avisos no celular" }).click();
  await join.getByText("Avisos ligados neste aparelho").waitFor();
  await join.locator('input[name="nome"]').fill("Cliente da Fila");
  await join.locator('input[name="whatsapp"]').fill("11 97777-0707");
  await join.getByRole("button", { name: "Entrar na lista de espera deste dia" }).click();
  await wt.waitForURL(/\/meus-horarios\?lista=entrou/);
  await wt.getByText(/Você é o \dº da fila/).first().waitFor();
  const joined = await text(wt);
  if (!joined.includes("Você é o 1º da fila")) console.error(`Meus horários depois de entrar: ${joined.slice(0, 600)}`);
  check("Lista de espera: entrou e é o 1º da fila", joined.includes("Você é o 1º da fila") ? 1 : 0, 1);

  // A outra pessoa desmarca pelo app: o horário vaga.
  await goto(lv, "/meus-horarios");
  await lv.getByRole("link", { name: "Cancelar", exact: true }).first().click();
  await lv.getByRole("button", { name: "Sim, cancelar" }).click();
  await lv.waitForURL(/cancelado=/);

  // O 1º da fila fica com a vez e aceita: o agendamento nasce na hora.
  await goto(wt, "/meus-horarios");
  check("Lista de espera: o 1º tem a vez por 30 min", (await text(wt)).includes("Sua vez! Você tem 30 min para aceitar") ? 1 : 0, 1);
  await wt.getByRole("button", { name: "Aceitar", exact: true }).click();
  await wt.waitForURL(/agendado=/);
  await wt.getByText(/Agendado com o/).first().waitFor();
  const accepted = await text(wt);
  check(`Lista de espera: aceitou e ficou agendado às ${freed}`, accepted.includes(`com o Luiz`) && accepted.includes(`às ${freed}`) && !accepted.includes("Lista de espera Você") ? 1 : 0, 1);

  // A Agenda do dia mostra o cliente da fila no horário que vagou.
  await goto(d, `/b/agenda?dia=${fullDay}&barbeiro=todos&visao=lista`);
  const agendaRow = d.locator("li").filter({ hasText: "Cliente da Fila" }).filter({ hasText: freed });
  check("Lista de espera: o horário aceito aparece na Agenda", await agendaRow.count(), 1);
} catch (error) {
  // E2E_DEBUG_DIR=/pasta: print de cada página aberta no momento da falha.
  const dir = process.env.E2E_DEBUG_DIR;
  if (dir) {
    let i = 0;
    for (const context of browser.contexts()) for (const page of context.pages()) await page.screenshot({ path: `${dir}/falha-${i++}.png` }).catch(() => {});
    console.error(`Prints da falha em ${dir}`);
  }
  throw error;
} finally {
  await browser.close();
}

if (failures > 0) {
  console.error(`\n${failures} verificação(ões) falharam.`);
  process.exit(1);
}
console.log("\nPonta a ponta: tudo bate.");
