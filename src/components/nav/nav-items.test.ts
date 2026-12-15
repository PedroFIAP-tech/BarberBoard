import assert from "node:assert/strict";
import { test } from "node:test";
import { Upload } from "lucide-react";
import { BARBER_NAV, CLIENT_NAV, isActive, matchesPath, visibleNav, type NavItem } from "./nav-items";

const item = (href: string, ready: boolean, also?: string[]): NavItem => ({ href, label: href, icon: Upload, ready, also });

test("visibleNav mostra só as telas prontas", () => {
  assert.deepEqual(visibleNav([item("/b/agenda", false), item("/b/caixa", true)]).map((i) => i.href), ["/b/caixa"]);
});

test("matchesPath casa a rota e as sub-rotas, sem falso positivo por prefixo", () => {
  assert.equal(matchesPath("/b/importar", "/b/importar"), true);
  assert.equal(matchesPath("/b/importar/abc123", "/b/importar"), true);
  assert.equal(matchesPath("/b/importarx", "/b/importar"), false);
  assert.equal(matchesPath(null, "/b/importar"), false);
});

test('"/" só fica ativo na própria Barbearia', () => {
  assert.equal(matchesPath("/", "/"), true);
  assert.equal(matchesPath("/agendar", "/"), false);
});

test("isActive considera as rotas de `also` (Despesas acende o Mais)", () => {
  const mais = BARBER_NAV.find((i) => i.href === "/b/mais")!;
  assert.equal(isActive("/b/despesas/nova", mais), true);
  assert.equal(isActive("/b/caixa", mais), false);
  const conta = CLIENT_NAV.find((i) => i.href === "/conta")!;
  assert.equal(isActive("/entrar", conta), true);
});

test("barras: 4 itens no cliente, 6 no barbeiro (cabem em 360 px, conferido no pnpm screenshots)", () => {
  assert.equal(CLIENT_NAV.length, 4);
  assert.deepEqual(BARBER_NAV.map((i) => i.label), ["Agenda", "Comandas", "Caixa", "Números", "Clientes", "Mais"]);
});

test("a comanda acende Comandas, não a Agenda", () => {
  const comandas = BARBER_NAV.find((i) => i.href === "/b/comandas")!;
  const agenda = BARBER_NAV.find((i) => i.href === "/b/agenda")!;
  assert.equal(isActive("/b/comanda/abc", comandas), true);
  assert.equal(isActive("/b/comandas", comandas), true);
  assert.equal(isActive("/b/comanda/abc", agenda), false);
});
