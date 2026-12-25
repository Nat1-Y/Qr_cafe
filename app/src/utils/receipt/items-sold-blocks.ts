/**
 * Items sold on the till's printer: the cashier's own print, and the one the
 * owner sends from the web. Both look the same.
 */
import { tr } from "@/i18n";
import type { SoldReport } from "@/lib/shared/paper";
import { brandName } from "@/lib/tenant-brand";
import type { ReceiptBlock } from "@/utils/receiptImage";

export const num = (n: number) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });
export const birr = (n: number) => Number(n || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const NAME_ROOM = 22;
const W = [26, 7, 15];
const ROW_ALIGN: ("left" | "right")[] = ["left", "right", "right"];

export function itemsSoldBlocks(
  report: Pick<SoldReport, "sections" | "qty" | "money" | "orders">,
  info: { periodLabel: string; sectionLabel: string; cashierName?: string; sectionName: (key: string) => string },
  printedAt: string,
): ReceiptBlock[] {
  const blocks: ReceiptBlock[] = [
    { kind: "title", text: brandName() },
    { kind: "text", text: "Items sold", align: "center", large: true, bold: true },
    { kind: "text", text: info.periodLabel, align: "center", bold: true },
    { kind: "text", text: info.sectionLabel, align: "center" },
    { kind: "divider" },
  ];

  if (report.sections.length === 0) {
    blocks.push({ kind: "gap", height: 8 }, { kind: "text", text: "Nothing was sold in these days.", align: "center" }, { kind: "gap", height: 8 });
  }

  for (const s of report.sections) {
    blocks.push(
      { kind: "text", text: info.sectionName(s.section), large: true, bold: true },
      { kind: "row", widths: W, align: ROW_ALIGN, cells: ["Item", "How many", "Birr"], bold: true },
    );
    for (const r of s.rows) {
      if (r.item.length > NAME_ROOM) {
        blocks.push({ kind: "text", text: r.item, wrap: true });
        blocks.push({ kind: "row", widths: W, align: ROW_ALIGN, cells: ["", num(r.qty), birr(r.money)] });
      } else {
        blocks.push({ kind: "row", widths: W, align: ROW_ALIGN, cells: [r.item, num(r.qty), birr(r.money)] });
      }
    }
    blocks.push({ kind: "row", widths: W, align: ROW_ALIGN, cells: ["Total", num(s.qty), birr(s.money)], bold: true });
    blocks.push({ kind: "divider" });
  }

  if (report.sections.length > 1) {
    blocks.push({ kind: "row", widths: W, align: ROW_ALIGN, cells: ["All total", num(report.qty), birr(report.money)], bold: true });
    blocks.push({ kind: "divider" });
  }

  blocks.push({ kind: "text", text: `${tr("Paid orders")}: ${report.orders}` });
  if (info.cashierName) blocks.push({ kind: "text", text: `${tr("Cashier")}: ${info.cashierName}` });
  blocks.push({ kind: "text", text: `${tr("Printed")}: ${printedAt}` });
  blocks.push({ kind: "gap", height: 16 });
  return blocks;
}
