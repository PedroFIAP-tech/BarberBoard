// Exportação dos Números em .xlsx (exceljs): abas "Indicadores" (as linhas da tela), "Mês a mês"
// (a tabela do ano do período) e "Comandas" (uma linha por comanda fechada do período).
// Privacidade: nenhuma coluna de cliente, WhatsApp ou Obs (a Obs pode ter nome de pessoa).
// Valores em reais com o formato de moeda; o Excel em pt-BR mostra "R$ 1.234,56".

import ExcelJS from "exceljs";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { MONTHLY_LINES, type MonthlyValues } from "@/domain/monthly";
import { entrouLabel, periodFileKey, periodLabel, type Period } from "@/domain/periods";
import { formatTimeBR } from "@/lib/dates";
import { PAYMENT_METHOD_LABELS } from "@/lib/labels";
import { formatBRL } from "@/lib/money";
import { getMonthlyView, getNumbersView, loadPeriodDataset, monthsForTable } from "./numbers";

type Db = PrismaClient | Prisma.TransactionClient;

/** Código de formato do Excel (gravado no padrão en-US; o Excel em pt-BR mostra R$ 1.234,56). */
export const MONEY_FORMAT = '"R$" #,##0.00';
const PERCENT_FORMAT = "0%";
const DATE_FORMAT = "dd/mm/yyyy";

const MONTH_SHORT = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

const reais = (cents: number) => cents / 100;

/** Nome de arquivo sem acento nem espaço: "barbearia-ph-numeros-2026-12-paulo.xlsx". */
export function exportFileName(period: Period, recorteName: string | null): string {
  const slug = (text: string) =>
    text
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "");
  return `barbearia-ph-numeros-${periodFileKey(period)}${recorteName ? `-${slug(recorteName)}` : ""}.xlsx`;
}

type Row = { label: string; value: number | null; previous?: number | null; kind: "money" | "count" | "percent" | "text"; text?: string };

function styleHeader(row: ExcelJS.Row) {
  row.font = { bold: true };
}

export async function buildNumbersWorkbook(
  db: Db,
  input: { period: Period; barberId: string | null; today: string },
): Promise<{ buffer: Buffer; fileName: string }> {
  const { period, barberId, today } = input;
  const year = Number(period.start.slice(0, 4));
  const [view, monthly, data] = await Promise.all([
    getNumbersView(db, { period, barberId, today }),
    getMonthlyView(db, { months: monthsForTable({ year, currentMonthKey: today.slice(0, 7) }), barberId, today }),
    loadPeriodDataset(db, { start: period.start, end: period.end, today }),
  ]);
  const recorteName = barberId === null ? null : (view.barbers.find((b) => b.id === barberId)?.name ?? null);
  const names = data.barberNames;
  const c = view.current;
  const p = view.previous;

  const wb = new ExcelJS.Workbook();
  wb.creator = "BarberBoard";
  wb.created = new Date();

  // ── Indicadores ──
  const ind = wb.addWorksheet("Indicadores");
  ind.columns = [{ width: 34 }, { width: 16 }, { width: 18 }, { width: 12 }];
  ind.addRow(["Barbearia PH · Números"]).font = { bold: true, size: 14 };
  ind.addRow(["Período", periodLabel(period, today)]);
  ind.addRow(["Recorte", recorteName ?? "Unidade"]);
  ind.addRow(["Comparado com", `${view.comparison.start.split("-").reverse().join("/")} a ${view.comparison.end.split("-").reverse().join("/")}`]);
  ind.addRow([]);
  styleHeader(ind.addRow(["Indicador", entrouLabel(period, today).replace(/^Entrou /, "Valor "), "Período anterior", "Variação"]));

  const rows: Row[] = [
    { label: "Serviço avulso", value: c.avulsoCents, previous: p.avulsoCents, kind: "money" },
    { label: "Recorrência (clube)", value: c.recurrenceCents, previous: p.recurrenceCents, kind: "money" },
    { label: "Extra", value: c.extraCents, previous: p.extraCents, kind: "money" },
    { label: "Produto", value: c.productCents, previous: p.productCents, kind: "money" },
    { label: "A classificar", value: c.unclassifiedCents, previous: p.unclassifiedCents, kind: "money" },
    { label: "Total (entrou)", value: c.totalCents, previous: p.totalCents, kind: "money" },
    { label: "Clientes", value: c.clients, previous: p.clients, kind: "count" },
    { label: "Visitas de clube", value: c.clubVisits, previous: p.clubVisits, kind: "count" },
    { label: "Comandas pagas", value: c.paid.count, previous: p.paid.count, kind: "count" },
    { label: "Agenda ocupada", value: c.occupancyBps, previous: p.occupancyBps, kind: "percent" },
    { label: "TM geral", value: c.tm.generalCents, previous: p.tm.generalCents, kind: "money" },
    { label: "TM serviços (avulso + clube)", value: c.tm.servicesCents, previous: p.tm.servicesCents, kind: "money" },
    { label: "TM extra", value: c.tm.extraCents, previous: p.tm.extraCents, kind: "money" },
    { label: "TM produto", value: c.tm.productCents, previous: p.tm.productCents, kind: "money" },
    { label: "Mediana das comandas pagas", value: c.paid.medianCents, previous: p.paid.medianCents, kind: "money" },
    { label: "Menor comanda paga", value: c.paid.minCents, previous: p.paid.minCents, kind: "money" },
    { label: "Maior comanda paga", value: c.paid.maxCents, previous: p.paid.maxCents, kind: "money" },
    { label: "Taxas da maquininha", value: c.feesCents, previous: p.feesCents, kind: "money" },
    { label: "Custo dos produtos vendidos", value: c.productCostCents, previous: p.productCostCents, kind: "money" },
  ];
  if (c.expensesCents !== null) rows.push({ label: "Despesas", value: c.expensesCents, previous: p.expensesCents, kind: "money" });
  if (c.commissionsCents !== null) rows.push({ label: "Comissões", value: c.commissionsCents, previous: p.commissionsCents, kind: "money" });
  if (c.profitCents !== null) rows.push({ label: "Lucro", value: c.profitCents, previous: p.profitCents, kind: "money" });

  for (const r of rows) {
    const toCell = (v: number | null | undefined) =>
      v === null || v === undefined ? null : r.kind === "money" ? reais(v) : r.kind === "percent" ? v / 10000 : v;
    const prev = r.previous ?? null;
    const change = r.value !== null && prev !== null && prev !== 0 ? (r.value - prev) / Math.abs(prev) : null;
    const row = ind.addRow([r.label, toCell(r.value), toCell(prev), change]);
    const fmt = r.kind === "money" ? MONEY_FORMAT : r.kind === "percent" ? PERCENT_FORMAT : "0";
    row.getCell(2).numFmt = fmt;
    row.getCell(3).numFmt = fmt;
    row.getCell(4).numFmt = PERCENT_FORMAT;
    if (r.label === "Total (entrou)" || r.label === "Lucro") row.font = { bold: true };
  }

  if (view.perBarber.length > 0) {
    ind.addRow([]);
    styleHeader(ind.addRow(["Por barbeiro", "Total", "Clientes", "Ocupação"]));
    for (const b of view.perBarber) {
      const row = ind.addRow([b.name, reais(b.totalCents), b.clients, b.occupancyPercent === null ? null : b.occupancyPercent / 100]);
      row.getCell(2).numFmt = MONEY_FORMAT;
      row.getCell(4).numFmt = PERCENT_FORMAT;
    }
  }
  if (c.extrasByType.length > 0) {
    ind.addRow([]);
    styleHeader(ind.addRow(["Extras feitos", "Quantidade"]));
    for (const e of c.extrasByType) ind.addRow([e.name, e.count]);
  }
  if (c.topMenuItems.length > 0) {
    ind.addRow([]);
    styleHeader(ind.addRow(["Mais pedidos", "Comandas"]));
    for (const m of c.topMenuItems) ind.addRow([m.name, m.count]);
  }
  ind.addRow([]);
  styleHeader(ind.addRow(["Clientes por dia da semana", "Clientes"]));
  c.weekdays.forEach((n, w) => ind.addRow([WEEKDAYS[w], n]));

  // ── Mês a mês ──
  const mm = wb.addWorksheet("Mês a mês");
  const { table } = monthly;
  mm.columns = [{ width: 16 }, ...table.months.map(() => ({ width: 13 })), { width: 13 }];
  styleHeader(
    mm.addRow([
      `Ano ${year}`,
      ...table.months.map((m) => `${MONTH_SHORT[Number(m.monthKey.slice(5, 7)) - 1]}/${m.monthKey.slice(2, 4)}${m.closed ? "" : " (em andamento)"}`),
      "Média (meses fechados)",
    ]),
  );
  for (const line of MONTHLY_LINES) {
    const cell = (v: MonthlyValues | null) => {
      const value = v?.[line.key] ?? null;
      if (value === null) return null;
      return line.unit === "cents" ? reais(value) : line.unit === "percent" ? value / 100 : value;
    };
    const row = mm.addRow([line.label, ...table.months.map((m) => cell(m)), cell(table.average)]);
    const fmt = line.unit === "cents" ? MONEY_FORMAT : line.unit === "percent" ? PERCENT_FORMAT : "0";
    for (let i = 2; i <= table.months.length + 2; i++) row.getCell(i).numFmt = fmt;
    if (line.key === "totalCents") row.font = { bold: true };
  }

  // ── Comandas ──
  const cmd = wb.addWorksheet("Comandas");
  cmd.columns = [
    { header: "Data", width: 12 },
    { header: "Hora", width: 8 },
    { header: "Barbeiro", width: 14 },
    { header: "Total", width: 13 },
    { header: "Desconto", width: 12 },
    { header: "Formas de pagamento", width: 34 },
    { header: "Taxas", width: 11 },
    { header: "Clube", width: 8 },
    { header: "Itens", width: 40 },
  ];
  styleHeader(cmd.getRow(1));
  for (const d of data.details.filter((x) => barberId === null || x.barberId === barberId)) {
    const [y, m, day] = d.dayKey.split("-").map(Number);
    const payments =
      d.payments.length === 0
        ? d.subscriptionVisit
          ? "Clube"
          : "—"
        : d.payments
            .map((x) => `${PAYMENT_METHOD_LABELS[x.method]}${x.installments > 1 ? ` ${x.installments}x` : ""}${d.payments.length > 1 ? ` ${formatBRL(x.amountCents)}` : ""}`)
            .join(" + ");
    const row = cmd.addRow([
      new Date(Date.UTC(y, m - 1, day)),
      formatTimeBR(d.performedAt),
      names[d.barberId] ?? "—",
      reais(d.totalCents),
      reais(d.discountCents),
      payments,
      reais(d.feeCents),
      d.subscriptionVisit ? "Sim" : "Não",
      d.unclassified ? "A classificar" : (d.itemsLabel ?? ""),
    ]);
    row.getCell(1).numFmt = DATE_FORMAT;
    for (const i of [4, 5, 7]) row.getCell(i).numFmt = MONEY_FORMAT;
  }
  cmd.views = [{ state: "frozen", ySplit: 1 }];

  const buffer = Buffer.from(await wb.xlsx.writeBuffer());
  return { buffer, fileName: exportFileName(period, recorteName) };
}
