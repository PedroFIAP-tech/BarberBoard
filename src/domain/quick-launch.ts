// Tela Lançar (puro, sem Prisma nem React): opções de serviço, sugestão de pagamento das comandas a
// confirmar e itens de uma visita confirmada ou de clube.

import type { PaymentMethodValue } from "./payments";
import { suggestForAmount, validatePriceRule, type PriceRuleInput, type PriceRuleItemInput } from "./price-rules";

/** Pagamento escolhido no Lançar: uma das 4 formas ou Clube (assinante, visita de R$ 0). */
export type LaunchPayment = PaymentMethodValue | "CLUB";

export type LaunchService = { id: string; name: string; defaultPriceCents: number; active: boolean; sortOrder: number };

/** Botão de serviço do "Cliente sem agendamento": uma regra de valor ou um serviço sem regra. */
export type LaunchOption =
  | { kind: "RULE"; id: string; label: string; priceCents: number }
  | { kind: "SERVICE"; id: string; label: string; priceCents: number };

export const launchOptionKey = (o: Pick<LaunchOption, "kind" | "id">) => `${o.kind === "RULE" ? "rule" : "service"}:${o.id}`;

/**
 * Opções do "O que foi feito": regras de valor ativas e válidas primeiro (na ordem delas), depois os
 * serviços ativos que não são o item único de nenhuma regra ativa (ex.: Barba, que só aparece em
 * combos). Um valor com mais de uma regra ativa ainda mostra todas: aqui o barbeiro escolhe pelo nome.
 */
export function launchOptions(rules: (PriceRuleInput & { sortOrder?: number })[], services: LaunchService[]): LaunchOption[] {
  const activeRules = rules
    .filter((r) => r.active && validatePriceRule(r).length === 0)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.amountCents - b.amountCents);
  const coveredByRule = new Set(
    activeRules
      .filter((r) => r.items.length === 1 && r.items[0].quantity === 1 && r.items[0].serviceId)
      .map((r) => r.items[0].serviceId),
  );
  return [
    ...activeRules.map((r): LaunchOption => ({ kind: "RULE", id: r.id, label: r.label, priceCents: r.amountCents })),
    ...services
      .filter((s) => s.active && !coveredByRule.has(s.id))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "pt-BR"))
      .map((s): LaunchOption => ({ kind: "SERVICE", id: s.id, label: s.name, priceCents: s.defaultPriceCents })),
  ];
}

/** A Obs indica assinante do clube? ("club", sem diferenciar maiúscula). */
export const isClubHint = (notes: string | null | undefined) => !!notes && /club/i.test(notes);

/**
 * Botão sugerido (borda couro) de uma comanda a confirmar: Clube quando a Obs fala em "club";
 * senão a forma de pagamento com que ela veio Fechada; senão nenhum.
 */
export function suggestedPayment(c: { notes: string | null; paymentMethodHint: PaymentMethodValue | null }): LaunchPayment | null {
  if (isClubHint(c.notes)) return "CLUB";
  return c.paymentMethodHint;
}

export type ConfirmationPlan = {
  totalCents: number;
  subscriptionVisit: boolean;
  classification: "CLASSIFIED" | "PENDING";
  priceRuleId: string | null;
  /** Rótulo da regra usada (ex.: "Corte e barba"); null quando fica a classificar. */
  ruleLabel: string | null;
  items: PriceRuleItemInput[];
};

/**
 * O que vira a comanda confirmada. Com pagamento: total = valor da comanda, itens pela regra de
 * valor (uma regra ativa) ou "a classificar". Clube: total 0 e itens da regra a preço 0 (o ranking de
 * serviços continua certo); sem regra, fica a classificar com total 0.
 */
export function planConfirmation(valueCents: number, payment: LaunchPayment, rules: PriceRuleInput[]): ConfirmationPlan {
  if (!Number.isInteger(valueCents) || valueCents < 0) throw new Error(`Valor da comanda inválido: ${valueCents}`);
  const suggestion = suggestForAmount(valueCents, rules);
  const rule = suggestion.kind === "RULE" ? suggestion.rule : null;
  const club = payment === "CLUB";
  return {
    totalCents: club ? 0 : valueCents,
    subscriptionVisit: club,
    classification: rule ? "CLASSIFIED" : "PENDING",
    priceRuleId: rule?.id ?? null,
    ruleLabel: rule?.label ?? null,
    items: rule ? rule.items.map((i) => ({ ...i, unitPriceCents: club ? 0 : i.unitPriceCents })) : [],
  };
}

/** Itens de uma visita sem agendamento a partir da opção tocada (Clube = mesmos itens a preço 0). */
export function itemsForOption(option: LaunchOption, rules: PriceRuleInput[], club: boolean): PriceRuleItemInput[] {
  if (option.kind === "SERVICE") {
    return [{ serviceId: option.id, productId: null, quantity: 1, unitPriceCents: club ? 0 : option.priceCents }];
  }
  const rule = rules.find((r) => r.id === option.id);
  if (!rule) throw new Error("Regra não encontrada");
  return rule.items.map((i) => ({ ...i, unitPriceCents: club ? 0 : i.unitPriceCents }));
}

/** "R$ 40" quando o valor é redondo; "R$ 45,50" quando tem centavos (texto do toast). */
export function shortBRL(cents: number): string {
  const reais = Math.trunc(cents / 100);
  const rest = Math.abs(cents % 100);
  const whole = new Intl.NumberFormat("pt-BR").format(reais);
  return rest === 0 ? `R$ ${whole}` : `R$ ${whole},${String(rest).padStart(2, "0")}`;
}

const PAY_PHRASE: Record<LaunchPayment, string> = {
  PIX: "no Pix",
  CASH: "em dinheiro",
  DEBIT: "no débito",
  CREDIT: "no crédito",
  CLUB: "no clube",
};

/** Texto do toast: "Corte lançado, R$ 40 no Pix" · "Corte e barba confirmado, clube". */
export function launchedMessage(input: { label: string | null; verb: "lançado" | "confirmado"; totalCents: number; payment: LaunchPayment }): string {
  const what = input.label ? `${input.label} ${input.verb}` : input.verb === "lançado" ? "Visita lançada" : "Comanda confirmada";
  if (input.payment === "CLUB") return `${what}, clube`;
  return `${what}, ${shortBRL(input.totalCents)} ${PAY_PHRASE[input.payment]}`;
}
