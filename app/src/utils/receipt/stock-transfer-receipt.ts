/**
 * Item move slips: one copy for the place the items left (what is left there)
 * and one for the place they went to (what is there now).
 */
import { brandName } from "@/lib/tenant-brand";
import { getApproximateServerDate } from "@/shared/utils/serverTime";
import { ReceiptBlock } from "@/utils/receiptImage";
import { AMHARIC_FONT_STACK, printHTML } from "./html-printer";
import { escapeHtml } from "./format";
import { moveSlip, type MoveCopy } from "./store-receipts";
import { humanize } from "@/lib/format";
import { uuidToDisplayId } from "@/lib/utils";
import {
  isTauriRuntime,
  resolveThermalPrinterName,
  printReceiptImage,
} from "./thermal-printer";

export async function printStockTransferReceipts(
  transfer: any,
  inventoryItems: any[],
  stockLocations: any[] = [],
) {
  if (!transfer) return;

  const slip = moveSlip(transfer, inventoryItems, stockLocations);

  const timestamp = transfer.created_at
    ? new Date(transfer.created_at).toLocaleString()
    : getApproximateServerDate();
  // Short readable number instead of the raw id on the printed slip.
  const rawTransferId = String(transfer.id ?? "");
  const transferId = !rawTransferId ? "—" : /^\d+$/.test(rawTransferId) ? rawTransferId : String(uuidToDisplayId(rawTransferId));

  // 1. Try Native Thermal Printing if it's a Tauri app and printer is selected
  try {
    if (isTauriRuntime()) {
      const printerName = await resolveThermalPrinterName();

      if (printerName) {
        // Render each copy as an image so Amharic / Ge'ez inventory item names
        // and notes print correctly (ESC/POS text cannot encode Ethiopic).
        const buildBlocks = (copy: MoveCopy): ReceiptBlock[] => {
          const blocks: ReceiptBlock[] = [
            { kind: "title", text: brandName() },
            {
              kind: "text",
              text: copy.title.toUpperCase(),
              align: "center",
              bold: true,
            },
            { kind: "divider" },
            { kind: "text", text: `Move #: ${transferId}` },
            { kind: "text", text: `Date: ${timestamp}` },
            { kind: "text", text: `From: ${slip.from}` },
            { kind: "text", text: `To: ${slip.to}` },
            { kind: "text", text: `Status: ${humanize(transfer.status || "sent")}` },
            { kind: "divider" },
            {
              kind: "row",
              widths: [34, 14],
              align: ["left", "right"],
              bold: true,
              cells: ["Item", "Moved"],
            },
          ];

          copy.rows.forEach((row) => {
            blocks.push({
              kind: "row",
              widths: [34, 14],
              align: ["left", "right"],
              cells: [row.name, row.moved],
            });
            blocks.push({ kind: "text", text: `  (${copy.balanceLabel}: ${row.balance})` });
          });

          if (transfer.notes) {
            blocks.push({ kind: "text", text: `Note: ${transfer.notes}` });
          }

          blocks.push({ kind: "divider" });
          blocks.push({ kind: "gap", height: 12 });
          blocks.push({ kind: "text", text: "Signature: __________________" });

          return blocks;
        };

        for (const copy of slip.copies) {
          await printReceiptImage(printerName, buildBlocks(copy));
        }

        return; // Success!
      }
    }
  } catch (err) {
    console.error(
      "Native stock transfer print failed, falling back to HTML:",
      err,
    );
  }

  // 2. Fallback: Browser HTML Printing (Improved format)
  const renderRows = (copy: MoveCopy) =>
    copy.rows
      .map(
        (row) => `
      <tr>
        <td style="padding-top: 4px;"><strong>${escapeHtml(row.name)}</strong></td>
        <td class="num" style="padding-top: 4px;"><strong>${escapeHtml(row.moved)}</strong></td>
      </tr>
      <tr>
        <td class="muted" style="padding-bottom: 4px; font-style: italic;">&nbsp;&nbsp;${escapeHtml(copy.balanceLabel)}:</td>
        <td class="num muted" style="padding-bottom: 4px; font-style: italic;">${escapeHtml(row.balance)}</td>
      </tr>
    `,
      )
      .join("");

  const renderReceipt = (copy: MoveCopy, pageBreak = false) => `
    <section class="ticket" style="${pageBreak ? "page-break-after: always;" : ""}">
      <div style="text-align:center;">
        <h1 style="font-size: 20px; margin: 0; text-transform: uppercase;">${escapeHtml(brandName())}</h1>
        <h2 style="font-size: 14px; margin: 4px 0; border: 1px solid #000; display: inline-block; padding: 2px 8px;">${escapeHtml(copy.title.toUpperCase())}</h2>
      </div>

      <div class="meta" style="margin-top: 8px;">
        <div class="pair"><span>Move #</span><strong>${escapeHtml(transferId)}</strong></div>
        <div class="pair"><span>Date</span><strong>${escapeHtml(timestamp)}</strong></div>
      </div>

      <div class="rule"></div>

      <div class="pair"><span>From</span><strong>${escapeHtml(slip.from)}</strong></div>
      <div class="pair"><span>To</span><strong>${escapeHtml(slip.to)}</strong></div>
      <div class="pair"><span>Status</span><strong>${escapeHtml(humanize(transfer.status || "sent"))}</strong></div>

      <div class="rule"></div>

      <table style="width: 100%; border-collapse: collapse;">
        <thead>
          <tr style="border-bottom: 1px solid #000;">
            <th style="text-align: left; font-size: 12px; padding: 4px 0;">ITEM</th>
            <th style="text-align: right; font-size: 12px; padding: 4px 0;">MOVED</th>
          </tr>
        </thead>
        <tbody>${renderRows(copy)}</tbody>
      </table>

      ${transfer.notes
      ? `
        <div class="rule"></div>
        <div class="notes"><strong>Note:</strong> ${escapeHtml(transfer.notes)}</div>
      `
      : ""
    }

      <div class="rule"></div>
      <div class="signature" style="margin-top: 20px; border-top: 1px solid #ccc; padding-top: 8px; text-align: center; font-size: 12px;">
        Signature
      </div>
      <div style="text-align: center; font-size: 10px; margin-top: 10px; color: #666;">
        For staff use only
      </div>
    </section>
  `;

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Item move #${escapeHtml(transferId)}</title>
<style>
  @page { size: 80mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body {
    width: 80mm;
    margin: 0;
    padding: 0;
    background: white;
    color: #000;
    font-family: ${AMHARIC_FONT_STACK};
  }
  .ticket {
    width: 80mm;
    padding: 10mm 5mm;
    background: white;
  }
  .rule { border-top: 1px dashed #000; margin: 10px 0; }
  .pair { display: flex; justify-content: space-between; gap: 8px; font-size: 12px; margin: 4px 0; }
  .num { text-align: right; white-space: nowrap; }
  .muted { color: #333; font-size: 11px; }
  .notes { font-size: 12px; margin-top: 8px; line-height: 1.4; }

  @media print {
    body { width: 80mm; }
    .ticket { padding: 5mm; }
  }
</style>
</head>
<body>
  ${slip.copies.map((copy, i) => renderReceipt(copy, i < slip.copies.length - 1)).join("")}
</body>
</html>`;

  await printHTML(html);
}
