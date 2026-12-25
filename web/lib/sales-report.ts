// The sales report: one short, clean report that anyone can read. The server
// adds up the numbers once (GET /orders/z-report); the page, Print, Excel and
// PDF all draw the same SalesReport, so they can never disagree.
// Amharic first (it follows the language switch). Every part has the same
// three columns (name, how many, birr) and its own colour.
import { t, tr } from "./i18n";
import { formatETB, humanize } from "./format";

/** What the server sends (the parts this report uses). */
export interface SalesReportData {
  report_date: string;
  summary: {
    total_orders: number;
    total_sales: number;
    refunds: number;
    cancelled_orders: number;
    unpaid: number;
    unpaid_orders: number;
  };
  payment_breakdown: Array<{ method: string; amount: number; count: number }>;
  employee_activity: Array<{
    employee_id: string | null;
    employee_name: string;
    orders_count: number;
    total_sales: number;
  }>;
  items: Array<{ name: string; quantity: number; amount: number }>;
}

/** One line of a part: a name, how many, and birr. */
export interface ReportLine {
  name: string;
  count: number;
  money: number;
}

export type PartKey = "paidWith" | "waiters" | "items";

export interface ReportPart {
  key: PartKey;
  title: string;
  countHead: string;
  lines: ReportLine[];
  total: { count: number; money: number };
}

export interface SalesReport {
  dates: string;
  madeOn: string;
  sales: ReportLine;
  unpaid: ReportLine;
  cancelled: ReportLine;
  parts: ReportPart[];
}

/** Solid and pale colour of each part; the same as the cards on the page. */
export const REPORT_COLORS: Record<"sales" | PartKey, { solid: string; pale: string }> = {
  sales: { solid: "#0b72d0", pale: "#e4f1fe" },
  paidWith: { solid: "#13875c", pale: "#e1f6ee" },
  waiters: { solid: "#6a4fc9", pale: "#efeafd" },
  items: { solid: "#d9601a", pale: "#fff0e4" },
};

const dayLabel = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

const part = (key: PartKey, title: string, countHead: string, lines: ReportLine[]): ReportPart => ({
  key,
  title,
  countHead,
  lines,
  total: {
    count: lines.reduce((s, l) => s + l.count, 0),
    money: lines.reduce((s, l) => s + l.money, 0),
  },
});

export function buildSalesReport(data: SalesReportData, from: string, to: string): SalesReport {
  const s = data.summary;
  return {
    dates: from === to ? dayLabel(from) : `${dayLabel(from)} – ${dayLabel(to)}`,
    madeOn: new Date(data.report_date).toLocaleString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }),
    sales: { name: t("Total sales"), count: s.total_orders, money: s.total_sales },
    unpaid: { name: t("Not paid yet"), count: s.unpaid_orders, money: s.unpaid },
    cancelled: { name: t("Cancelled"), count: s.cancelled_orders, money: s.refunds },
    parts: [
      part(
        "paidWith",
        t("How it was paid"),
        t("Payments"),
        data.payment_breakdown.map((p) => ({
          name: p.method === "not_written" ? t("Not written") : tr(humanize(p.method)),
          count: p.count,
          money: p.amount,
        })),
      ),
      part(
        "waiters",
        t("Waiters"),
        t("Orders"),
        data.employee_activity.map((e) => ({
          // Only "QR guests" and "No name" are our words; the rest are people.
          name: e.employee_id ? e.employee_name : tr(e.employee_name),
          count: e.orders_count,
          money: e.total_sales,
        })),
      ),
      part(
        "items",
        t("Items sold"),
        t("Number sold"),
        data.items.map((i) => ({ name: i.name, count: i.quantity, money: i.amount })),
      ),
    ],
  };
}

/** Numbers inside a table; its head already says "Birr". */
export const plain = (n: number) => n.toLocaleString("en-US");

/** "9,480 ብር" (or "9,480 ETB" in English). */
const birr = (n: number) => tr(formatETB(n));

const NOTE = "Birr = paid orders only. Cancelled orders are not added in.";

const fileName = (from: string, to: string, ext: string) =>
  `sales-report-${from}${to !== from ? `-to-${to}` : ""}.${ext}`;

const filled = (r: SalesReport) => r.parts.filter((p) => p.lines.length > 0);

// ---------------------------------------------------------------------------
// Excel: one sheet, three columns.
// ---------------------------------------------------------------------------

export async function downloadSalesExcel(r: SalesReport, from: string, to: string) {
  const XLSX = await import("xlsx");
  const rows: (string | number)[][] = [];
  const numberRows: number[] = [];
  const numbers = (l: ReportLine) => {
    numberRows.push(rows.length);
    rows.push([l.name, l.count, l.money]);
  };

  rows.push([t("Sales report")], [t("Dates"), r.dates], [t("Made on"), r.madeOn], []);
  rows.push(["", t("Orders"), t("Birr")]);
  [r.sales, r.unpaid, r.cancelled].forEach(numbers);
  for (const p of filled(r)) {
    rows.push([], [p.title, p.countHead, t("Birr")]);
    p.lines.forEach(numbers);
    numbers({ name: t("Total"), ...p.total });
  }
  rows.push([], [t(NOTE)]);

  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws["!cols"] = [{ wch: 34 }, { wch: 14 }, { wch: 18 }];
  for (const row of numberRows) {
    for (const col of [1, 2]) ws[XLSX.utils.encode_cell({ r: row, c: col })].z = "#,##0";
  }
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, t("Report").slice(0, 31));
  XLSX.writeFile(wb, fileName(from, to, "xlsx"));
}

// ---------------------------------------------------------------------------
// PDF: A4, the same colours as the page. The built-in PDF letters have no
// Amharic, so our own font goes into the file.
// ---------------------------------------------------------------------------

const FONT = "NotoEthiopic";

async function fontBase64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("The letters for the PDF didn't load.");
  const bytes = new Uint8Array(await res.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export async function makeSalesPdf(r: SalesReport, fonts: { regular: string; bold: string }) {
  const [{ jsPDF }, { autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.addFileToVFS("noto.ttf", fonts.regular);
  doc.addFont("noto.ttf", FONT, "normal");
  doc.addFileToVFS("noto-bold.ttf", fonts.bold);
  doc.addFont("noto-bold.ttf", FONT, "bold");

  const left = 15;
  const width = 180;
  const ink = "#1d2733";
  const quiet = "#5b6676";
  const write = (
    text: string,
    x: number,
    y: number,
    size: number,
    color: string,
    style: "normal" | "bold" = "normal",
    align: "left" | "right" = "left",
  ) => {
    doc.setFont(FONT, style).setFontSize(size).setTextColor(color);
    doc.text(text, x, y, { align });
  };

  write(t("Sales report"), left, 21, 20, ink, "bold");
  write(r.dates, left, 29, 11, quiet);
  write(`${t("Made on")}: ${r.madeOn}`, left + width, 29, 9, quiet, "normal", "right");

  // Total sales: the big blue card.
  doc.setFillColor(REPORT_COLORS.sales.solid).roundedRect(left, 35, width, 30, 4, 4, "F");
  write(r.sales.name, left + 7, 45, 12, "#ffffff");
  write(birr(r.sales.money), left + 7, 57, 22, "#ffffff", "bold");
  write(t("{n} paid orders", { n: r.sales.count }), left + width - 7, 57, 12, "#ffffff", "normal", "right");

  // Not paid yet and Cancelled: two small quiet cards.
  [r.unpaid, r.cancelled].forEach((l, i) => {
    const x = left + i * 92;
    doc.setFillColor("#f1f5fa").roundedRect(x, 69, 88, 16, 3, 3, "F");
    write(`${l.name} (${l.count})`, x + 5, 79, 10, quiet);
    write(birr(l.money), x + 83, 79, 12, ink, "bold", "right");
  });

  let y = 93;
  for (const p of filled(r)) {
    const c = REPORT_COLORS[p.key];
    // Keep the coloured head together with its first lines.
    if (y > 250) {
      doc.addPage();
      y = 18;
    }
    autoTable(doc, {
      startY: y,
      margin: { left, right: left, top: 18, bottom: 18 },
      theme: "plain",
      head: [[p.title, p.countHead, t("Birr")]],
      body: p.lines.map((l) => [l.name, plain(l.count), plain(l.money)]),
      foot: [[t("Total"), plain(p.total.count), plain(p.total.money)]],
      showFoot: "lastPage",
      rowPageBreak: "avoid",
      styles: {
        font: FONT,
        fontSize: 10.5,
        textColor: ink,
        cellPadding: { top: 2.2, bottom: 2.2, left: 5, right: 5 },
      },
      headStyles: { fillColor: c.solid, textColor: "#ffffff", fontStyle: "bold", fontSize: 11.5 },
      footStyles: { fillColor: c.pale, textColor: ink, fontStyle: "bold" },
      bodyStyles: { lineColor: "#e9eef4", lineWidth: { bottom: 0.2 } },
      columnStyles: { 1: { halign: "right", cellWidth: 38 }, 2: { halign: "right", cellWidth: 46 } },
      didParseCell: (cell) => {
        if (cell.column.index > 0) cell.cell.styles.halign = "right";
      },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 9;
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    write(t(NOTE), left, 288, 8, quiet);
    if (pages > 1) write(`${i} / ${pages}`, left + width, 288, 8, quiet, "normal", "right");
  }
  return doc;
}

export async function downloadSalesPdf(r: SalesReport, from: string, to: string) {
  const [regular, bold] = await Promise.all([
    fontBase64("/fonts/NotoSansEthiopic-Regular.ttf"),
    fontBase64("/fonts/NotoSansEthiopic-Bold.ttf"),
  ]);
  (await makeSalesPdf(r, { regular, bold })).save(fileName(from, to, "pdf"));
}

// ---------------------------------------------------------------------------
// Print: the same report on white paper.
// ---------------------------------------------------------------------------

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function salesReportHtml(r: SalesReport): string {
  const small = (l: ReportLine) =>
    `<div class="small"><span>${esc(l.name)} (${l.count})</span><b>${esc(birr(l.money))}</b></div>`;
  const row = (l: ReportLine) =>
    `<tr><td>${esc(l.name)}</td><td class="n">${plain(l.count)}</td><td class="n">${plain(l.money)}</td></tr>`;
  const table = (p: ReportPart) => {
    const c = REPORT_COLORS[p.key];
    return `<table><thead style="background:${c.solid}"><tr><th>${esc(p.title)}</th><th class="n">${esc(p.countHead)}</th><th class="n">${esc(t("Birr"))}</th></tr></thead>
<tbody>${p.lines.map(row).join("")}</tbody>
<tbody class="total" style="background:${c.pale}">${row({ name: t("Total"), ...p.total })}</tbody></table>`;
  };

  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(t("Sales report"))} · ${esc(r.dates)}</title>
<style>
  *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact}
  body{font-family:system-ui,-apple-system,"Segoe UI","Noto Sans Ethiopic","Nyala",sans-serif;color:#1d2733;margin:32px auto;max-width:720px;padding:0 24px}
  h1{font-size:26px;margin:0}
  .sub{color:#5b6676;margin:6px 0 18px;font-size:14px;line-height:1.6}
  .sales{background:${REPORT_COLORS.sales.solid};color:#fff;border-radius:16px;padding:18px 22px;display:flex;justify-content:space-between;align-items:flex-end}
  .sales b{display:block;font-size:32px;margin-top:4px}
  .smalls{display:flex;gap:12px;margin:12px 0 26px}
  .small{flex:1;background:#f1f5fa;border-radius:12px;padding:12px 16px;display:flex;justify-content:space-between;gap:12px}
  .small span{color:#5b6676}
  table{width:100%;border-collapse:separate;border-spacing:0;font-size:15px;margin-bottom:26px;border-radius:12px;overflow:hidden}
  th{color:#fff;text-align:left;padding:10px 14px}
  td{padding:9px 14px;border-bottom:1px solid #e9eef4}
  .n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .total td{font-weight:700;border-bottom:none}
  .note{color:#5b6676;font-size:12px}
  tr{break-inside:avoid}
  @media print{body{margin:0 auto}}
</style></head><body>
<h1>${esc(t("Sales report"))}</h1>
<p class="sub">${esc(r.dates)}<br>${esc(t("Made on"))}: ${esc(r.madeOn)}</p>
<div class="sales"><div>${esc(r.sales.name)}<b>${esc(birr(r.sales.money))}</b></div><div>${esc(t("{n} paid orders", { n: r.sales.count }))}</div></div>
<div class="smalls">${small(r.unpaid)}${small(r.cancelled)}</div>
${filled(r).map(table).join("\n")}
<p class="note">${esc(t(NOTE))}</p>
<script>window.onload=function(){window.print();}</script>
</body></html>`;
}

export function printSalesReport(r: SalesReport): boolean {
  const w = window.open("", "_blank", "width=820,height=900");
  if (!w) return false;
  w.document.open();
  w.document.write(salesReportHtml(r));
  w.document.close();
  return true;
}
