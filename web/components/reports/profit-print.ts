import { tr } from "@/lib/i18n";
// Print and download for the Profit page. Print opens a plain white page with
// only the report (no menus), so the paper looks clean.
import { formatETB } from "@/lib/format";
import type { ProfitReport } from "@/lib/profit";

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** "Tue 9 Dec 2026" */
export function longDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Profit margin: profit as a percent of total sales (0 when no sales). */
export const margin = (profit: number, sales: number) => (sales > 0 ? Math.round((profit / sales) * 10000) / 100 : 0);

/** Days to show: none after today (they have no sales yet). */
export const shownDays = (r: ProfitReport) => r.days.filter((d) => d.date <= r.today);

export function printProfit(report: ProfitReport, title: string, business: string) {
  const t = report.totals;
  const days = shownDays(report);
  const row = (label: string, value: string, cls = "") =>
    `<tr class="${cls}"><td>${esc(label)}</td><td class="n">${esc(value)}</td></tr>`;

  const summary = [
    row(tr("Total sales"), formatETB(t.sales), "big"),
    ...t.costs.map((c) => row(`${c.name} ${c.percent}%`, `− ${formatETB(c.amount)}`)),
    t.written_expenses > 0 ? row(tr("Other money spent (written down)"), `− ${formatETB(t.written_expenses)}`) : "",
    row(tr("Total expenses"), `− ${formatETB(t.percent_costs + t.written_expenses)}`),
    row(tr("Profit"), formatETB(t.profit), "big total"),
    row(tr("Profit margin"), `${margin(t.profit, t.sales)}%`, "big"),
  ].join("");

  const dayRows =
    days.length > 0
      ? `<h2>${tr("Every day")}</h2>
        <table class="days"><thead><tr><th>${tr("Day")}</th><th class="n">${tr("Orders")}</th><th class="n">${tr("Total sales")}</th><th class="n">${tr("Expenses")}</th><th class="n">${tr("Profit")}</th><th class="n">${tr("Margin")}</th></tr></thead><tbody>
        ${days
          .map(
            (d) =>
              `<tr><td>${esc(longDay(d.date))}</td><td class="n">${d.orders}</td><td class="n">${esc(formatETB(d.sales))}</td><td class="n">${esc(
                formatETB(d.percent_costs + d.written_expenses),
              )}</td><td class="n"><b>${esc(formatETB(d.profit))}</b></td><td class="n">${margin(d.profit, d.sales)}%</td></tr>`,
          )
          .join("")}
        <tr class="total"><td>${tr("Total")}</td><td class="n">${t.orders}</td><td class="n">${esc(formatETB(t.sales))}</td><td class="n">${esc(
          formatETB(t.percent_costs + t.written_expenses),
        )}</td><td class="n">${esc(formatETB(t.profit))}</td><td class="n">${margin(t.profit, t.sales)}%</td></tr>
        </tbody></table>`
      : "";

  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(tr(`Profit · ${title}`))}</title>
<style>
  body{font-family:system-ui,-apple-system,"Segoe UI","Noto Sans Ethiopic",sans-serif;color:#1d2733;margin:32px;}
  h1{font-size:22px;margin:0} h2{font-size:16px;margin:28px 0 8px}
  .sub{color:#667;margin:4px 0 20px;font-size:13px}
  table{width:100%;border-collapse:collapse;font-size:14px}
  td,th{padding:7px 4px;border-bottom:1px solid #e6e9ee;text-align:left}
  th{font-size:12px;color:#667;font-weight:600}
  .n{text-align:right;font-variant-numeric:tabular-nums}
  .big td{font-size:17px;font-weight:700}
  .total td{font-weight:700;border-top:2px solid #1d2733;border-bottom:none}
  .note{color:#667;font-size:12px;margin-top:18px}
</style></head><body>
<h1>${tr("Profit")}</h1>
<p class="sub">${esc(business ? `${business} · ` : "")}${esc(title)}</p>
<table>${summary}</table>
${dayRows}
<p class="note">${tr("Total sales = orders paid and not cancelled. Expenses are the percents you set, taken from each day's total sales. Profit margin = profit ÷ total sales.")}${
    t.unpaid > 0 ? ` ${esc(tr(`Not paid yet (not counted): ${formatETB(t.unpaid)}.`))}` : ""
  } ${esc(tr(`Printed ${new Date().toLocaleString("en-GB")}.`))}</p>
<script>window.onload=function(){window.print();}</script>
</body></html>`;

  const w = window.open("", "_blank", "width=820,height=900");
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  return true;
}

/** A CSV file that opens in Excel: one line per day, then the total. */
export function downloadProfitCsv(report: ProfitReport) {
  const days = shownDays(report);
  // Every cost name that appears in these days, in first-seen order.
  const names: string[] = [];
  for (const d of days) for (const c of d.costs) if (!names.includes(c.name)) names.push(c.name);

  const cell = (v: string | number) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const money = (n: number) => (Math.round(n * 100) / 100).toFixed(2);

  const header = [tr("Day"), tr("Orders"), tr("Total sales"), ...names.map(tr), tr("Written-down expenses"), tr("Total expenses"), tr("Profit"), tr("Profit margin %")];
  const lines = days.map((d) => [
    d.date,
    d.orders,
    money(d.sales),
    ...names.map((n) => money(d.costs.find((c) => c.name === n)?.amount ?? 0)),
    money(d.written_expenses),
    money(d.percent_costs + d.written_expenses),
    money(d.profit),
    margin(d.profit, d.sales),
  ]);
  const t = report.totals;
  lines.push([
    tr("Total"),
    t.orders,
    money(t.sales),
    ...names.map((n) => money(days.reduce((s, d) => s + (d.costs.find((c) => c.name === n)?.amount ?? 0), 0))),
    money(t.written_expenses),
    money(t.percent_costs + t.written_expenses),
    money(t.profit),
    margin(t.profit, t.sales),
  ]);

  // The BOM makes Excel read Amharic names correctly.
  const csv = "﻿" + [header, ...lines].map((l) => l.map(cell).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = report.from === report.to ? `profit-${report.from}.csv` : `profit-${report.from}-to-${report.to}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
