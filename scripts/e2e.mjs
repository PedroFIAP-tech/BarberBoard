// Teste de ponta a ponta no navegador (pnpm e2e; chamado por scripts/screenshots.sh com E2E=1, que sobe
// o banco com o seed fictício e o servidor). Nunca roda contra o Supabase: só servidor local.
//
// 1. Cliente SEM cadastro agenda um Corte → Paulo abre a comanda na Agenda → adiciona um produto → paga
//    dividido (Pix + Dinheiro) → Caixa, Números (dia) e Metas (Unidade) sobem exatamente o total da
//    comanda; Pix e Dinheiro do Caixa sobem cada um a sua parte; a gaveta sobe só o dinheiro.
// 2. Assinante do clube (cliente do DevAuth) agenda → Paulo abre a comanda → Clube "Corte N de 2" →
//    o Caixa não muda, os Números contam +1 visita de assinante e o cliente vê +1 corte usado.
// 3. A exportação .xlsx baixa um arquivo válido; /privacidade, /termos e os links no Entrar.
//
// Uso: node scripts/e2e.mjs http://localhost:3100

import { chromium } from "playwright";

const [base = "http://localhost:3100"] = process.argv.slice(2);
const host = new URL(base).hostname;
if (host !== "localhost" && host !== "127.0.0.1") throw new Error("O e2e só roda contra um servidor local.");

const PAULO = "00000000-0000-4000-8000-000000000001";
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
    // A gaveta só aparece no dia com movimento (num dia vazio, como um domingo, ela some): sem ela, 0.
    dinheiroGaveta: t.includes("Nenhuma comanda fechada neste dia") ? 0 : cents(t.match(new RegExp(`Dinheiro recebido(?: hoje)?\\s*${MONEY}`, "i"))),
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
  await goto(page, "/b/agenda");
  await page.getByRole("link", { name: barber, exact: true }).click();
  await page.waitForLoadState("networkidle");
  const row = page.locator("li").filter({ hasText: time }).filter({ has: page.getByRole("button", { name: "Abrir comanda" }) });
  await row.first().getByRole("button", { name: "Abrir comanda" }).click();
  await page.waitForURL(/\/b\/comanda\//);
  await page.waitForLoadState("networkidle");
}

async function comandaTotal(page) {
  const t = await text(page);
  return cents(t.match(new RegExp(`Total\\s*${MONEY}`)));
}

const browser = await chromium.launch();
try {
  const staff = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  await staff.addCookies([{ name: "bb_dev_session", value: PAULO, url: base }]);
  const p = await staff.newPage();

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
  await p.getByRole("button", { name: "+ Produto" }).click();
  await p.locator("ul.grid-cols-2 button").first().click();
  await p.waitForLoadState("networkidle");
  await p.waitForTimeout(500);
  const total = await comandaTotal(p);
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
} finally {
  await browser.close();
}

if (failures > 0) {
  console.error(`\n${failures} verificação(ões) falharam.`);
  process.exit(1);
}
console.log("\nPonta a ponta: tudo bate.");
