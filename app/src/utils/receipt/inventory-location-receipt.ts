/**
 * Inventory location report: lists every inventory item held at a location with
 * its on-hand quantity in both base and purchase units.
 */
import { brandName } from "@/lib/tenant-brand";
import { ReceiptBlock } from "@/utils/receiptImage";
import { AMHARIC_FONT_STACK, printHTML } from "./html-printer";
import { escapeHtml } from "./format";
import { stockListRows } from "./store-receipts";
import {
  isTauriRuntime,
  resolveThermalPrinterName,
  printReceiptImage,
} from "./thermal-printer";

/**
 * Print all inventory items for a specific location
 * Shows location name at the top and lists all items with both base and purchase units
 *
 * @param {Object} location - The location object with id, name, etc.
 * @param {Array} inventoryItems - Array of inventory items with stock_by_location data
 * @returns {Promise<void>}
 */
export async function printInventoryLocationReceipt(
  location: any,
  inventoryItems: any[],
) {
  if (!location || !inventoryItems) return;

  const locationName = location.name || "Location";
  const timestamp = new Date().toLocaleString();

  // Same items the Store screen shows for this location.
  const rows = stockListRows(location, inventoryItems);

  // 1. Try Native Thermal Printing if it's a Tauri app and printer is selected
  try {
    if (isTauriRuntime()) {
      const printerName = await resolveThermalPrinterName();

      if (printerName) {
        // Render receipt as an image so Amharic / Ge'ez inventory item names
        // and notes print correctly (ESC/POS text cannot encode Ethiopic).
        const blocks: ReceiptBlock[] = [
          { kind: "title", text: brandName() },
          {
            kind: "text",
            text: "STOCK LIST",
            align: "center",
            bold: true,
          },
          { kind: "divider" },
          { kind: "text", text: `Location: ${locationName}` },
          { kind: "text", text: `Date: ${timestamp}` },
          { kind: "text", text: `Items: ${rows.length}` },
          { kind: "divider" },
          {
            kind: "row",
            widths: [30, 10, 8],
            align: ["left", "right", "right"],
            bold: true,
            cells: ["Item", "Amount", "Packs"],
          },
        ];

        rows.forEach((row) => {
          blocks.push({
            kind: "row",
            widths: [30, 10, 8],
            align: ["left", "right", "right"],
            cells: [row.name.substring(0, 28), row.amount, row.packs],
          });
        });

        blocks.push({ kind: "divider" });
        blocks.push({ kind: "gap", height: 12 });
        blocks.push({ kind: "text", text: "End" });

        await printReceiptImage(printerName, blocks);

        return; // Success!
      }
    }
  } catch (err) {
    console.error(
      "Native inventory location print failed, falling back to HTML:",
      err,
    );
  }

  // 2. Fallback: Browser HTML Printing
  const renderRows = rows
    .map(
      (row) => `
      <tr>
        <td style="padding: 4px 0;"><strong>${escapeHtml(row.name)}</strong></td>
        <td class="num" style="padding: 4px 0;">${escapeHtml(row.amount)}</td>
        <td class="num" style="padding: 4px 0;">${escapeHtml(row.packs)}</td>
      </tr>
    `,
    )
    .join("");

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Stock list - ${escapeHtml(locationName)}</title>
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

  table {
    width: 100%;
    border-collapse: collapse;
    margin: 10px 0;
  }
  th {
    text-align: left;
    font-size: 11px;
    padding: 4px 0;
    border-bottom: 1px solid #000;
  }
  td {
    font-size: 11px;
    padding: 2px 0;
  }

  @media print {
    body { width: 80mm; }
    .ticket { padding: 5mm; }
  }
</style>
</head>
<body>
  <div class="ticket">
    <div style="text-align:center;">
      <h1 style="font-size: 18px; margin: 0; text-transform: uppercase;">${escapeHtml(brandName())}</h1>
      <h2 style="font-size: 14px; margin: 4px 0; font-weight: bold;">STOCK LIST</h2>
    </div>

    <div class="rule"></div>

    <div class="pair"><span>Location</span><strong>${escapeHtml(locationName)}</strong></div>
    <div class="pair"><span>Date</span><strong>${escapeHtml(timestamp)}</strong></div>
    <div class="pair"><span>Items</span><strong>${rows.length}</strong></div>

    <div class="rule"></div>

    <table>
      <thead>
        <tr>
          <th style="width: 55%;">ITEM</th>
          <th style="width: 25%; text-align: right;">AMOUNT</th>
          <th style="width: 20%; text-align: right;">PACKS</th>
        </tr>
      </thead>
      <tbody>${renderRows}</tbody>
    </table>

    <div class="rule"></div>
    <div style="text-align: center; font-size: 10px; margin-top: 10px; color: #666;">
      For staff use only
    </div>
  </div>
</body>
</html>`;

  await printHTML(html);
}
