// Relógio deslocado SÓ para o e2e e os prints (pnpm e2e / pnpm screenshots): carregado com
// NODE_OPTIONS="--require scripts/fake-clock.cjs" no seed, no `next start` e no runner do Playwright.
// Com BARBERBOARD_FAKE_NOW (ISO, ex. 2026-12-22T17:00:00Z), "agora" passa a ser esse instante no
// começo do processo e continua andando normalmente. Assim o teste não depende da hora nem do dia da
// semana em que roda (sempre uma terça às 14:00 de Brasília, ver scripts/screenshots.sh).
//
// Trava: só liga com DevAuth e banco local (os mesmos limites do login de teste). Em qualquer outro
// lugar, não faz nada.
"use strict";

const fake = process.env.BARBERBOARD_FAKE_NOW;
const local = (() => {
  try {
    return ["localhost", "127.0.0.1"].includes(new URL(process.env.DATABASE_URL || "").hostname);
  } catch {
    return false;
  }
})();

if (fake && process.env.BARBERBOARD_DEV_AUTH === "1" && local && !process.env.VERCEL) {
  const target = Date.parse(fake);
  if (Number.isNaN(target)) throw new Error(`BARBERBOARD_FAKE_NOW inválido: ${fake}`);
  const RealDate = Date;
  const realNow = RealDate.now.bind(RealDate);
  const offset = target - realNow();
  // Proxy (e não subclasse): as datas continuam sendo Date de verdade (fuso, formatação, instanceof e
  // subclasses como TZDate funcionam igual); só "new Date()" sem argumento e Date.now() andam deslocados.
  RealDate.now = () => realNow() + offset;
  globalThis.Date = new Proxy(RealDate, {
    construct(Target, args, newTarget) {
      return Reflect.construct(Target, args.length === 0 ? [realNow() + offset] : args, newTarget);
    },
    apply() {
      return new RealDate(realNow() + offset).toString();
    },
  });
}
