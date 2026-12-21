// Chromium do e2e e dos prints (nunca do app de verdade).
//
// - Relógio: com BARBERBOARD_FAKE_NOW (e o scripts/fake-clock.cjs carregado neste processo), cada contexto
//   novo começa no mesmo "agora" fixo do servidor e o tempo segue andando (timers normais).
// - Avisos no celular: o Chromium headless diz sempre Notification.permission = "denied" e não tem serviço
//   de push. Aqui a permissão começa "default" (vira "granted" ao pedir) e o pushManager devolve uma
//   inscrição FALSA (endpoint https://localhost:9/..., chaves inventadas): o servidor grava e tenta enviar,
//   a criptografia falha e nada sai para a internet. O fluxo da tela (botão, convite, lista de espera) é o real.
import { chromium } from "playwright";

function fakePush() {
  if (typeof Notification === "undefined") return;
  let permission = "default";
  Object.defineProperty(Notification, "permission", { get: () => permission, configurable: true });
  Notification.requestPermission = async () => (permission = "granted");
  const KEY = "e2e-push-endpoint";
  const make = (endpoint) => ({
    endpoint,
    expirationTime: null,
    toJSON: () => ({ endpoint, expirationTime: null, keys: { p256dh: "BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U", auth: "tBHItJI5svbpez7KI4CCXg" } }),
    unsubscribe: async () => (localStorage.removeItem(KEY), true),
  });
  try {
    if (localStorage.getItem(KEY)) permission = "granted"; // já inscrito neste "aparelho"
  } catch {
    // about:blank e outras origens sem localStorage
  }
  if (typeof PushManager === "undefined") return;
  PushManager.prototype.getSubscription = async function () {
    const endpoint = localStorage.getItem(KEY);
    return endpoint ? make(endpoint) : null;
  };
  PushManager.prototype.subscribe = async function () {
    const endpoint = `https://localhost:9/e2e-push/${crypto.randomUUID()}`;
    localStorage.setItem(KEY, endpoint);
    return make(endpoint);
  };
}

export async function launchBrowser() {
  const browser = await chromium.launch();
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await newContext(options);
    await context.addInitScript(fakePush);
    if (process.env.BARBERBOARD_FAKE_NOW) await context.clock.install({ time: Date.now() });
    return context;
  };
  return browser;
}
