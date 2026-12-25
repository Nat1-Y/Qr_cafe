/**
 * Items sold paper for the cashier: short and clean. Each section has its own
 * small table (item · how many · birr) with its total, then one grand total.
 */
import { tr } from "@/i18n";
import { brandName } from "@/lib/tenant-brand";
import type { ItemsSold } from "@/lib/items-sold";
import { AMHARIC_FONT_STACK, printHTML } from "./html-printer";
import { escapeHtml } from "./format";
import { birr, itemsSoldBlocks, num } from "./items-sold-blocks";
import { isTauriRuntime, resolveThermalPrinterName, printReceiptImage } from "./thermal-printer";

export interface ItemsSoldPrintInfo {
  /** The days, in words: "Today · 23/12/2026". */
  periodLabel: string;
  /** "All sections" or the one section picked. */
  sectionLabel: string;
  /** Who printed it. */
  cashierName?: string;
  /** Name to show for a section key. */
  sectionName: (key: string) => string;
  /** Printer picked on the page; empty = the till's printer. */
  printerName?: string;
}

function html(report: ItemsSold, info: ItemsSoldPrintInfo, printedAt: string): string {
  const e = (s: string) => escapeHtml(s);
  const sections = report.sections.length
    ? report.sections
        .map(
          (s) => `
    <h2>${e(info.sectionName(s.section))}</h2>
    <table>
      <thead><tr><th>${e(tr("Item"))}</th><th class="r">${e(tr("How many"))}</th><th class="r">${e(tr("Birr"))}</th></tr></thead>
      <tbody>${s.rows.map((r) => `<tr><td>${e(r.item)}</td><td class="r">${num(r.qty)}</td><td class="r">${birr(r.money)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td>${e(tr("Total"))}</td><td class="r">${num(s.qty)}</td><td class="r">${birr(s.money)}</td></tr></tfoot>
    </table>`,
        )
        .join("")
    : `<p class="c">${e(tr("Nothing was sold in these days."))}</p>`;

  const grand =
    report.sections.length > 1
      ? `<table class="grand"><tr><td>${e(tr("All total"))}</td><td class="r">${num(report.qty)}</td><td class="r">${birr(report.money)}</td></tr></table>`
      : "";

  return `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>${e(tr("Items sold"))}</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body { width: 80mm; margin: 0; color: #000; background: #fff; font-family: ${AMHARIC_FONT_STACK}; }
  .t { padding: 4mm; }
  h1 { text-align: center; font-size: 15px; margin: 0 0 2px; }
  .c { text-align: center; }
  .big { font-size: 18px; font-weight: 800; text-align: center; margin: 4px 0 2px; }
  .sub { font-size: 12px; text-align: center; margin: 1px 0; }
  hr { border: 0; border-top: 1px dashed #000; margin: 8px 0; }
  h2 { font-size: 15px; margin: 10px 0 4px; }
  table { width: 100%; border-collapse: collapse; }
  th { font-size: 11px; text-align: left; border-bottom: 1px solid #000; padding: 2px 0; }
  td { font-size: 12px; padding: 3px 0; vertical-align: top; }
  .r { text-align: right; white-space: nowrap; padding-left: 6px; }
  tfoot td, .grand td { font-weight: 800; border-top: 1px solid #000; }
  .grand { margin-top: 10px; font-size: 14px; }
  .meta { font-size: 11px; margin: 2px 0; }
</style>
</head>
<body><div class="t">
  <h1>${e(brandName())}</h1>
  <div class="big">${e(tr("Items sold"))}</div>
  <div class="sub"><b>${e(info.periodLabel)}</b></div>
  <div class="sub">${e(info.sectionLabel)}</div>
  <hr>
  ${sections}
  ${grand}
  <hr>
  <div class="meta">${e(tr("Paid orders"))}: ${report.orders}</div>
  ${info.cashierName ? `<div class="meta">${e(tr("Cashier"))}: ${e(info.cashierName)}</div>` : ""}
  <div class="meta">${e(tr("Printed"))}: ${e(printedAt)}</div>
</div></body>
</html>`;
}

/** Prints the items sold paper on the till printer, or the normal print window when there is none. */
export async function printItemsSold(report: ItemsSold, info: ItemsSoldPrintInfo) {
  const printedAt = new Date().toLocaleString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });

  if (isTauriRuntime()) {
    const printerName = String(info.printerName || "").trim() || (await resolveThermalPrinterName());
    if (printerName) {
      try {
        await printReceiptImage(printerName, itemsSoldBlocks(report, info, printedAt));
        return;
      } catch (err) {
        console.error("Items sold: till printer failed, using the print window:", err);
      }
    }
  }

  await printHTML(html(report, info, printedAt));
}
