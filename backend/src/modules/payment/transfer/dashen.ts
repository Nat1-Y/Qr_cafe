// Dashen Bank receipt check. Dashen's public receipt page is at
// receipts.dashenbanksc.com/receipt/<transaction reference>; we read the fields
// off it. The layout was taken from a real receipt (2026-12-14): each field is
// "<strong>Label:</strong> value", the amount is the "Transaction Amount" row.
// The QR code on the receipt holds a code ("superappreceipt_…") that Dashen
// only opens for its own app, so the guest gives the reference. The result is
// only data — whether it pays for an order is decided in match.ts.

import { httpsGet, ReceiptServiceDown } from "./http";

export interface DashenReceipt {
  payer: string | null;
  payerAccount: string | null;
  receiver: string | null;
  /** Masked: "5173******011". */
  receiverAccount: string | null;
  /** "Dashen Bank Sc", or the other bank's name for a transfer out. */
  receiverBank: string | null;
  serviceType: string | null;
  amount: number | null;
  /** "Nov 8, 2026, 05:56:39 pm", Ethiopian time. */
  dateText: string | null;
  /** As Dashen prints it: "173WDTS2631301Yz" (mixed case). */
  reference: string;
}

const HOST = "receipts.dashenbanksc.com";
/** A Dashen transaction reference: letters and digits, case kept. */
const REF = /^[A-Za-z0-9]{10,40}$/;

/**
 * The transaction reference the guest typed, or the one in a pasted receipt
 * link (receipts.dashenbanksc.com/receipt/<reference>). null = neither.
 */
export function parseDashenInput(raw: string): string | null {
  const s = raw.trim().replace(/[.,;]+$/, "");
  if (REF.test(s)) return s;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (u.hostname.toLowerCase() !== HOST) return null;
    const m = u.pathname.match(/^\/receipt\/([A-Za-z0-9]+)\/?$/);
    return m && REF.test(m[1]) ? m[1] : null;
  } catch {
    return null;
  }
}

function text(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Reads the fields off Dashen's receipt page. null when it isn't one (no reference or amount). */
export function parseDashenReceipt(html: string): DashenReceipt | null {
  const field = (label: string): string | null => {
    const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = html.match(new RegExp(`<strong>\\s*${escaped}\\s*:?\\s*</strong>([^<]*)`, "i"));
    return text(m?.[1] ?? "") || null;
  };
  const reference = field("Transaction Reference");
  const amountText = text(html.match(/<td[^>]*>\s*Transaction Amount\s*<\/td>\s*<td[^>]*>([^<]*)<\/td>/i)?.[1] ?? "");
  const amount = amountText ? Number.parseFloat(amountText.replace(/[^\d.]/g, "")) : NaN;
  if (!reference || !REF.test(reference) || !Number.isFinite(amount)) return null;
  return {
    payer: field("Sender Name"),
    payerAccount: field("Sender Account Number"),
    receiver: field("Receiver Name"),
    receiverAccount: field("Receiver Account Number"),
    receiverBank: field("Beneficiary Bank Name"),
    serviceType: field("Service Type"),
    amount,
    dateText: field("Transaction Date"),
    reference,
  };
}

/**
 * Fetch Dashen's receipt for this reference. null = Dashen has no such
 * receipt (or a page that isn't one). Throws ReceiptServiceDown when Dashen
 * can't be reached.
 */
export async function fetchDashenReceipt(reference: string): Promise<DashenReceipt | null> {
  if (!REF.test(reference)) return null;
  const res = await httpsGet(`https://${HOST}/receipt/${encodeURIComponent(reference)}`, { timeoutMs: 25_000 });
  if (res.status === 404) return null;
  if (res.status >= 500 || res.status === 0 || res.status === 429 || res.status === 401 || res.status === 403) {
    throw new ReceiptServiceDown(`Dashen answered ${res.status}`);
  }
  if (res.status !== 200 || !/text\/html/i.test(res.contentType)) return null;
  return parseDashenReceipt(res.body.toString("utf8"));
}
