// The "Sales & reports" download: one short, clean report that anyone can read.
// Amharic first (it follows the language switch). Every table has the same
// three columns — name, how many, birr — so the eye never has to learn a new
// shape. Excel gets one sheet; Print gives the same report on clean paper
// (or "Save as PDF").
/* eslint-disable @typescript-eslint/no-explicit-any -- orders and payments are raw API rows */
import * as XLSX from "xlsx";
import { t, tr } from "./i18n";
import { formatETB, humanize } from "./format";
import {
  filterSourceDataByDateRange,
  getItemSubtotal,
  isVoidedOrderStatus,
  makeGetItemDepartment,
  makeGetOrderSubtotalForUnit,
  makeIsPaidOrder,
  normalizeId,
  normalizeStatus,
  orderSourceOf,
  type SourceData,
} from "./reports";

/** One line of a table: a name, how many, and birr. */
export interface ReportLine {
  name: string;
  count: number;
  money: number;
}

export interface SalesReport {
  dates: string;
  section: string;
  madeOn: string;
  summary: { paid: ReportLine; unpaid: ReportLine; cancelled: ReportLine };
  paidWith: ReportLine[];
  waiters: ReportLine[];
  /** Only when the report covers more than one day. */
  days: ReportLine[];
  items: ReportLine[];
}

const dayLabel = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

const localYmd = (iso: string) => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const num = (v: unknown) => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};

/** Adds to a name → line map, keeping first-seen names. */
function add(map: Map<string, ReportLine>, name: string, count: number, money: number) {
  const line = map.get(name) ?? { name, count: 0, money: 0 };
  line.count += count;
  line.money += money;
  map.set(name, line);
}

const byMoney = (map: Map<string, ReportLine>) =>
  [...map.values()].sort((a, b) => b.money - a.money || b.count - a.count);

export function buildSalesReport(source: SourceData, unitRaw: string, dateFrom: string, dateTo: string): SalesReport {
  const unit = String(unitRaw || "all").trim().toLowerCase() || "all";
  const { orders, payments, menuItems } = filterSourceDataByDateRange(
    source.orders,
    source.payments,
    source.menuItems,
    dateFrom,
    dateTo,
  );

  const getDept = makeGetItemDepartment(menuItems);
  const orderMoney = makeGetOrderSubtotalForUnit(getDept);
  const paidPayments = payments.filter((p) => normalizeStatus(p?.status) === "paid");
  const isPaid = makeIsPaidOrder(new Set(paidPayments.map((p) => normalizeId(p?.order_id)).filter(Boolean)));
  const moneyOf = (o: any) => orderMoney(o, unit);
  const inUnit = (o: any) => unit === "all" || moneyOf(o) > 0;

  const shown = orders.filter(inUnit);
  const shownIds = new Set(shown.map((o) => normalizeId(o?.id)));
  const cancelled = shown.filter((o) => isVoidedOrderStatus(o?.status));
  const active = shown.filter((o) => !isVoidedOrderStatus(o?.status));
  const paid = active.filter(isPaid);
  const unpaid = active.filter((o) => !isPaid(o));
  const total = (list: any[]) => list.reduce((s, o) => s + moneyOf(o), 0);

  // How it was paid: real payments for the orders in this report.
  const paidWith = new Map<string, ReportLine>();
  for (const p of paidPayments) {
    if (unit !== "all" && !shownIds.has(normalizeId(p?.order_id))) continue;
    add(paidWith, tr(humanize(p?.payment_method || "cash")), 1, num(p?.amount));
  }

  // Who sold it: the waiter or cashier on each paid order.
  const waiters = new Map<string, ReportLine>();
  for (const o of paid) {
    const name =
      String(o?.employee_name || "").trim() || (orderSourceOf(o) === "qr" ? t("QR guests") : t("No name"));
    add(waiters, name, 1, moneyOf(o));
  }

  // Each day, oldest first.
  const dayMap = new Map<string, ReportLine>();
  for (const o of paid) {
    const ymd = localYmd(o?.created_at);
    if (ymd) add(dayMap, ymd, 1, moneyOf(o));
  }
  const days = [...dayMap.values()]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((d) => ({ ...d, name: dayLabel(d.name) }));

  // What sold: items on paid orders, most money first.
  const items = new Map<string, ReportLine>();
  for (const o of paid) {
    const fallback = String(o?.type || "").trim().toLowerCase();
    const fallbackDept = fallback === "bakery" ? "cafe" : fallback || null;
    for (const it of Array.isArray(o?.items) ? o.items : []) {
      if (unit !== "all" && (getDept(it) || fallbackDept) !== unit) continue;
      const name = String(it?.menu_item_name || it?.name || "").trim() || t("Item");
      add(items, name, num(it?.quantity), getItemSubtotal(it));
    }
  }

  const dates =
    !dateFrom && !dateTo
      ? t("All days")
      : dateFrom === dateTo || !dateTo
        ? dayLabel(dateFrom || dateTo)
        : !dateFrom
          ? `… – ${dayLabel(dateTo)}`
          : `${dayLabel(dateFrom)} – ${dayLabel(dateTo)}`;

  return {
    dates,
    section: unit === "all" ? t("All sections") : tr(humanize(unit)),
    madeOn: new Date().toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
    summary: {
      paid: { name: t("Paid"), count: paid.length, money: total(paid) },
      unpaid: { name: t("Not paid yet"), count: unpaid.length, money: total(unpaid) },
      cancelled: { name: t("Cancelled"), count: cancelled.length, money: total(cancelled) },
    },
    paidWith: byMoney(paidWith),
    waiters: byMoney(waiters),
    days: days.length > 1 ? days : [],
    items: byMoney(items),
  };
}

const sum = (lines: ReportLine[]) => ({
  count: lines.reduce((s, l) => s + l.count, 0),
  money: lines.reduce((s, l) => s + l.money, 0),
});

/** The report's tables, in reading order. Empty tables are left out. */
function tables(r: SalesReport) {
  return [
    { title: t("How it was paid"), head: t("Way of paying"), countHead: t("Payments"), lines: r.paidWith },
    { title: t("Waiters"), head: t("Name"), countHead: t("Orders"), lines: r.waiters },
    { title: t("Every day"), head: t("Day"), countHead: t("Orders"), lines: r.days },
    { title: t("What sold"), head: t("Item"), countHead: t("Number sold"), lines: r.items },
  ].filter((tb) => tb.lines.length > 0);
}

const fileName = (from: string, to: string, ext: string) =>
  `sales-report-${from || "all"}${to && to !== from ? `-to-${to}` : ""}.${ext}`;

// ---------------------------------------------------------------------------
// Excel: one sheet, three columns.
// ---------------------------------------------------------------------------

export function downloadSalesExcel(r: SalesReport, dateFrom: string, dateTo: string) {
  type Cell = string | number | null;
  const rows: Cell[][] = [];
  const moneyRows: number[] = [];
  const countRows: number[] = [];
  const line = (cells: Cell[], kind: "plain" | "numbers" = "plain") => {
    if (kind === "numbers") {
      countRows.push(rows.length);
      moneyRows.push(rows.length);
    }
    rows.push(cells);
  };

  line([t("Sales report")]);
  line([t("Dates"), r.dates]);
  line([t("Section"), r.section]);
  line([t("Made on"), r.madeOn]);
  line([]);

  const s = r.summary;
  line([t("Summary"), t("Orders"), t("Birr")]);
  for (const l of [s.paid, s.unpaid, s.cancelled]) line([l.name, l.count, round(l.money)], "numbers");

  for (const tb of tables(r)) {
    line([]);
    line([tb.title]);
    line([tb.head, tb.countHead, t("Birr")]);
    for (const l of tb.lines) line([l.name, l.count, round(l.money)], "numbers");
    const tot = sum(tb.lines);
    line([t("Total"), tot.count, round(tot.money)], "numbers");
  }

  line([]);
  line([t("Birr = paid orders only. Cancelled orders are not added in.")]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 34 }, { wch: 14 }, { wch: 18 }];
  for (const i of countRows) setFormat(ws, i, 1, "#,##0");
  for (const i of moneyRows) setFormat(ws, i, 2, "#,##0.00");

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, t("Report").slice(0, 31));
  XLSX.writeFile(wb, fileName(dateFrom, dateTo, "xlsx"));
}

const round = (n: number) => Math.round(n * 100) / 100;

function setFormat(ws: XLSX.WorkSheet, row: number, col: number, z: string) {
  const cell = ws[XLSX.utils.encode_cell({ r: row, c: col })];
  if (cell && typeof cell.v === "number") cell.z = z;
}

// ---------------------------------------------------------------------------
// Print: the same report on clean white paper (or Save as PDF).
// ---------------------------------------------------------------------------

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function printSalesReport(r: SalesReport): boolean {
  const s = r.summary;
  const card = (l: ReportLine, cls: string) =>
    `<div class="card ${cls}"><div class="label">${esc(l.name)}</div><div class="money">${esc(formatETB(l.money))}</div><div class="count">${esc(
      t("{n} orders", { n: l.count }),
    )}</div></div>`;

  const table = (tb: ReturnType<typeof tables>[number]) => {
    const tot = sum(tb.lines);
    return `<h2>${esc(tb.title)}</h2>
<table><thead><tr><th>${esc(tb.head)}</th><th class="n">${esc(tb.countHead)}</th><th class="n">${esc(t("Birr"))}</th></tr></thead><tbody>
${tb.lines
  .map((l) => `<tr><td translate="no">${esc(l.name)}</td><td class="n">${l.count.toLocaleString()}</td><td class="n">${esc(formatETB(l.money))}</td></tr>`)
  .join("")}
<tr class="total"><td>${esc(t("Total"))}</td><td class="n">${tot.count.toLocaleString()}</td><td class="n">${esc(formatETB(tot.money))}</td></tr>
</tbody></table>`;
  };

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(t("Sales report"))} · ${esc(r.dates)}</title>
<style>
  *{box-sizing:border-box}
  body{font-family:system-ui,-apple-system,"Segoe UI","Noto Sans Ethiopic","Nyala",sans-serif;color:#1d2733;margin:32px auto;max-width:720px;padding:0 24px}
  h1{font-size:26px;margin:0}
  .sub{color:#5b6676;margin:6px 0 22px;font-size:14px;line-height:1.6}
  .cards{display:flex;gap:12px;margin-bottom:8px}
  .card{flex:1;border-radius:14px;padding:14px 16px;background:#f1f5fa}
  .card.paid{background:#e7f1fc}
  .label{font-size:14px;color:#5b6676}
  .money{font-size:22px;font-weight:700;margin:4px 0 2px;font-variant-numeric:tabular-nums}
  .paid .money{color:#0b72d0;font-size:26px}
  .count{font-size:13px;color:#5b6676}
  h2{font-size:17px;margin:28px 0 6px}
  table{width:100%;border-collapse:collapse;font-size:15px}
  th{font-size:13px;color:#5b6676;font-weight:600;text-align:left;padding:6px 4px;border-bottom:2px solid #dde3ea}
  td{padding:8px 4px;border-bottom:1px solid #eef1f5}
  .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .total td{font-weight:700;border-top:2px solid #1d2733;border-bottom:none}
  .note{color:#5b6676;font-size:12px;margin-top:26px}
  h2,table tr{break-inside:avoid}
  @media print{body{margin:0 auto}.card{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<h1>${esc(t("Sales report"))}</h1>
<p class="sub">${esc(r.dates)} · ${esc(r.section)}<br>${esc(t("Made on"))}: ${esc(r.madeOn)}</p>
<div class="cards">${card(s.paid, "paid")}${card(s.unpaid, "")}${card(s.cancelled, "")}</div>
${tables(r).map(table).join("\n")}
<p class="note">${esc(t("Birr = paid orders only. Cancelled orders are not added in."))}</p>
<script>window.onload=function(){window.print();}</script>
</body></html>`;

  const w = window.open("", "_blank", "width=820,height=900");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}
