import assert from "node:assert/strict";
import { test } from "node:test";
import type { PriceRuleInput } from "./price-rules";
import {
  isClubHint,
  itemsForOption,
  launchedMessage,
  launchOptions,
  planConfirmation,
  shortBRL,
  suggestedPayment,
  type LaunchService,
} from "./quick-launch";

const item = (serviceId: string, unitPriceCents: number) => ({ serviceId, productId: null, quantity: 1, unitPriceCents });
const rule = (id: string, label: string, amountCents: number, items: ReturnType<typeof item>[], extra: Partial<PriceRuleInput> = {}) => ({
  id,
  label,
  amountCents,
  active: true,
  items,
  ...extra,
});

const RULES: (PriceRuleInput & { sortOrder: number })[] = [
  { ...rule("r-corte", "Corte", 4000, [item("corte", 4000)]), sortOrder: 0 },
  { ...rule("r-cs", "Corte e sobrancelha", 5000, [item("corte", 4000), item("sobrancelha", 1000)]), sortOrder: 1 },
  { ...rule("r-cb", "Corte e barba", 8000, [item("corte", 4000), item("barba", 4000)]), sortOrder: 2 },
  { ...rule("r-sob", "Sobrancelha", 1000, [item("sobrancelha", 1000)]), sortOrder: 3 },
  { ...rule("r-off", "Desativada", 7000, [item("corte", 7000)], { active: false }), sortOrder: 4 },
  { ...rule("r-bad", "Inválida", 9900, [item("corte", 4000)]), sortOrder: 5 },
];

const SERVICES: LaunchService[] = [
  { id: "corte", name: "Corte", defaultPriceCents: 4000, active: true, sortOrder: 0 },
  { id: "barba", name: "Barba", defaultPriceCents: 4000, active: true, sortOrder: 1 },
  { id: "sobrancelha", name: "Sobrancelha", defaultPriceCents: 1000, active: true, sortOrder: 2 },
  { id: "velho", name: "Serviço antigo", defaultPriceCents: 2000, active: false, sortOrder: 3 },
];

test("opções: regras ativas e válidas primeiro, depois serviços sem regra de item único", () => {
  const options = launchOptions(RULES, SERVICES);
  assert.deepEqual(
    options.map((o) => [o.kind, o.label, o.priceCents]),
    [
      ["RULE", "Corte", 4000],
      ["RULE", "Corte e sobrancelha", 5000],
      ["RULE", "Corte e barba", 8000],
      ["RULE", "Sobrancelha", 1000],
      ["SERVICE", "Barba", 4000],
    ],
  );
});

test("Clube sugerido quando a Obs fala em club (sem diferenciar maiúscula)", () => {
  assert.equal(isClubHint("CLUB"), true);
  assert.equal(isClubHint("assinante clube"), true); // mesma regra da importação: contém "club"
  assert.equal(isClubHint("Corte"), false);
  assert.equal(isClubHint("Club do corte"), true);
  assert.equal(isClubHint(null), false);
  assert.equal(suggestedPayment({ notes: "club", paymentMethodHint: "PIX" }), "CLUB");
  assert.equal(suggestedPayment({ notes: null, paymentMethodHint: "CASH" }), "CASH");
  assert.equal(suggestedPayment({ notes: "", paymentMethodHint: null }), null);
});

test("confirmar com pagamento: total da comanda e itens pela regra", () => {
  const plan = planConfirmation(8000, "PIX", RULES);
  assert.deepEqual(plan, {
    totalCents: 8000,
    subscriptionVisit: false,
    classification: "CLASSIFIED",
    priceRuleId: "r-cb",
    ruleLabel: "Corte e barba",
    items: [item("corte", 4000), item("barba", 4000)],
  });
});

test("confirmar sem regra: fica a classificar, sem itens", () => {
  const plan = planConfirmation(6500, "DEBIT", RULES);
  assert.deepEqual([plan.totalCents, plan.classification, plan.priceRuleId, plan.items], [6500, "PENDING", null, []]);
});

test("clube: total 0 e itens da regra a preço 0", () => {
  const plan = planConfirmation(5000, "CLUB", RULES);
  assert.deepEqual(plan, {
    totalCents: 0,
    subscriptionVisit: true,
    classification: "CLASSIFIED",
    priceRuleId: "r-cs",
    ruleLabel: "Corte e sobrancelha",
    items: [item("corte", 0), item("sobrancelha", 0)],
  });
  assert.equal(planConfirmation(6500, "CLUB", RULES).classification, "PENDING");
});

test("itens da opção tocada (regra ou serviço; clube = preço 0)", () => {
  const options = launchOptions(RULES, SERVICES);
  const cb = options.find((o) => o.label === "Corte e barba")!;
  const barba = options.find((o) => o.label === "Barba")!;
  assert.deepEqual(itemsForOption(cb, RULES, false), [item("corte", 4000), item("barba", 4000)]);
  assert.deepEqual(itemsForOption(barba, RULES, false), [item("barba", 4000)]);
  assert.deepEqual(itemsForOption(barba, RULES, true), [item("barba", 0)]);
});

test("texto do toast", () => {
  assert.equal(shortBRL(4000), "R$ 40");
  assert.equal(shortBRL(4550), "R$ 45,50");
  assert.equal(shortBRL(123400), "R$ 1.234");
  assert.equal(launchedMessage({ label: "Corte", verb: "lançado", totalCents: 4000, payment: "PIX" }), "Corte lançado, R$ 40 no Pix");
  assert.equal(launchedMessage({ label: "Corte e barba", verb: "confirmado", totalCents: 0, payment: "CLUB" }), "Corte e barba confirmado, clube");
  assert.equal(launchedMessage({ label: null, verb: "confirmado", totalCents: 6500, payment: "CASH" }), "Comanda confirmada, R$ 65 em dinheiro");
});
