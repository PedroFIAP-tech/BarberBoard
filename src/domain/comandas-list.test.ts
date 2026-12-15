import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { comandaOrigin, comandaTotals, filterComandas, itemsSummary, ORIGIN_LABELS, parseComandaFilter, type ComandaListRow } from "./comandas-list";

const at = (h: number) => new Date(Date.UTC(2026, 11, 15, h + 3));
const row = (id: string, status: ComandaListRow["status"], h: number, totalCents: number, extra: Partial<ComandaListRow> = {}): ComandaListRow => ({
  id,
  status,
  startsAt: at(h),
  customerName: null,
  barberId: "b1",
  barberName: "Luiz",
  items: ["Corte"],
  totalCents,
  origin: "CLIENT_APP",
  club: false,
  payments: [],
  ...extra,
});

const ROWS = [
  row("f1", "finalizada", 9, 5000, { payments: ["PIX"] }),
  row("a1", "aberta", 11, 9000, { origin: "WALK_IN" }),
  row("n1", "nao-veio", 10, 5000),
  row("f2", "finalizada", 12, 5000, { club: true }),
  row("a2", "aberta", 8, 4000, { origin: "BARBER" }),
];

describe("comandaOrigin", () => {
  it("lê só o campo do agendamento", () => {
    assert.equal(comandaOrigin("CLIENT_APP"), "CLIENT_APP");
    assert.equal(comandaOrigin("BARBER"), "BARBER");
    assert.equal(comandaOrigin("WALK_IN"), "WALK_IN");
  });
  it("sem agendamento é encaixe", () => {
    assert.equal(comandaOrigin(null), "WALK_IN");
    assert.equal(ORIGIN_LABELS[comandaOrigin(null)], "Encaixe");
  });
});

describe("parseComandaFilter", () => {
  it("padrão abertas", () => {
    assert.equal(parseComandaFilter(undefined), "abertas");
    assert.equal(parseComandaFilter("xyz"), "abertas");
    assert.equal(parseComandaFilter("nao-veio"), "nao-veio");
    assert.equal(parseComandaFilter("todas"), "todas");
  });
});

describe("filterComandas", () => {
  const ids = (f: Parameters<typeof filterComandas>[1]) => filterComandas(ROWS, f).map((r) => r.id);
  it("cada filtro, pela hora", () => {
    assert.deepEqual(ids("abertas"), ["a2", "a1"]);
    assert.deepEqual(ids("finalizadas"), ["f1", "f2"]);
    assert.deepEqual(ids("nao-veio"), ["n1"]);
    assert.deepEqual(ids("todas"), ["a2", "f1", "n1", "a1", "f2"]);
  });
});

describe("comandaTotals", () => {
  it("abertas em aberto; finalizadas com clube a R$ 0; não veio fora do dinheiro", () => {
    assert.deepEqual(comandaTotals(ROWS), { open: { count: 2, cents: 13000 }, closed: { count: 2, cents: 5000 }, noShow: 1 });
  });
  it("dia vazio", () => {
    assert.deepEqual(comandaTotals([]), { open: { count: 0, cents: 0 }, closed: { count: 0, cents: 0 }, noShow: 0 });
  });
});

describe("itemsSummary", () => {
  it("resume os itens", () => {
    assert.equal(itemsSummary([]), "Sem itens");
    assert.equal(itemsSummary(["Corte"]), "Corte");
    assert.equal(itemsSummary(["Corte", "Sobrancelha"]), "Corte + Sobrancelha");
    assert.equal(itemsSummary(["Corte", "Barba", "Sobrancelha", "Pomada"]), "Corte + Barba +2");
  });
});
