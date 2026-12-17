// Gaveta e caixa do dia (puro): quanto deveria ter em dinheiro, conferência e ticket de quem pagou.

export type DrawerInput = {
  /** Fundo de troco no começo do dia. */
  openingCashCents: number;
  /** Pagamentos recebidos em dinheiro no dia. */
  cashPaymentsCents: number;
  /** Despesas pagas com dinheiro da gaveta no dia. */
  cashExpensesCents: number;
};

export type DrawerCheckStatus = "OK" | "SHORT" | "OVER";

export type DrawerCheck = {
  expectedCents: number;
  /** Contado − esperado: negativo = falta dinheiro, positivo = sobra. */
  differenceCents: number;
  status: DrawerCheckStatus;
};

function assertNonNegativeInt(value: number, name: string) {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} deve ser um inteiro >= 0 (recebido: ${value})`);
  }
}

/** Esperado na gaveta = troco + pagamentos em dinheiro − despesas pagas em dinheiro (pode dar negativo). */
export function drawerExpected({ openingCashCents, cashPaymentsCents, cashExpensesCents }: DrawerInput): number {
  assertNonNegativeInt(openingCashCents, "openingCashCents");
  assertNonNegativeInt(cashPaymentsCents, "cashPaymentsCents");
  assertNonNegativeInt(cashExpensesCents, "cashExpensesCents");
  return openingCashCents + cashPaymentsCents - cashExpensesCents;
}

/** Conferência da gaveta: diferença entre o contado e o esperado. */
export function drawerCheck(input: DrawerInput & { countedCashCents: number }): DrawerCheck {
  const expectedCents = drawerExpected(input);
  assertNonNegativeInt(input.countedCashCents, "countedCashCents");
  const differenceCents = input.countedCashCents - expectedCents;
  const status: DrawerCheckStatus = differenceCents === 0 ? "OK" : differenceCents < 0 ? "SHORT" : "OVER";
  return { expectedCents, differenceCents, status };
}

/**
 * Fundo de troco sugerido para o dia (a gaveta não é esvaziada de um dia para o outro): o que foi CONTADO
 * no último fechamento + o dinheiro que entrou − as despesas pagas em dinheiro nos dias entre ele e hoje
 * (dias sem fechamento). Sem fechamento anterior, 0. Nunca negativo. É só sugestão: o campo é editável.
 */
export function carriedOpeningCents(input: { lastCountedCents: number | null; cashSinceCents: number; cashExpensesSinceCents: number }): number {
  if (input.lastCountedCents === null) return 0;
  assertNonNegativeInt(input.lastCountedCents, "lastCountedCents");
  assertNonNegativeInt(input.cashSinceCents, "cashSinceCents");
  assertNonNegativeInt(input.cashExpensesSinceCents, "cashExpensesSinceCents");
  return Math.max(0, input.lastCountedCents + input.cashSinceCents - input.cashExpensesSinceCents);
}

/**
 * "Ticket de quem pagou": o que entrou ÷ clientes que pagaram (visita de clube fica fora),
 * arredondado ao centavo. 0 sem clientes pagantes.
 */
export function paidTicket(entrouCents: number, paidClients: number): number {
  assertNonNegativeInt(entrouCents, "entrouCents");
  assertNonNegativeInt(paidClients, "paidClients");
  return paidClients === 0 ? 0 : Math.round(entrouCents / paidClients);
}
