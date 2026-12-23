// Awash Bank receipt check. Awash's SMS and its receipt's QR code carry a link
// to a public receipt page (awashpay.awashbank.com:8225/<code>); we read the
// fields off that page. The layout was taken from a real receipt (2026-12-14):
// rows of "<label> | : | <value>" cells, and the page's title says
// "Transfer successful". The result is only data — whether it pays for an
// order is decided in match.ts.

import { httpsGet, ReceiptServiceDown } from "./http";
import { awashViaCheckEt, useCheckEt } from "./checket";

export interface AwashReceipt {
  /** The page says the transfer went through. */
  successful: boolean;
  transactionType: string | null;
  payer: string | null;
  payerAccount: string | null;
  receiver: string | null;
  /** Masked: "01320******8800". */
  receiverAccount: string | null;
  amount: number | null;
  /** "2026-12-04 06:14:16", Ethiopian time. */
  dateText: string | null;
  /** Awash's transaction ID, e.g. "261204061430184". */
  reference: string;
  reason: string | null;
}

const HOST = "awashpay.awashbank.com";
const PORT = "8225";
/** The receipt's own code in the link: "-2KL7HM344O-6QGJAP". */
const CODE = /^[A-Za-z0-9-]{8,64}$/;

/**
 * The receipt link the guest pasted or the QR code held, rebuilt from its code
 * so only Awash's receipt page is ever fetched. null = not an Awash receipt link.
 */
export function parseAwashInput(raw: string): string | null {
  // The SMS ends the sentence with a full stop right after the link.
  const s = raw.trim().replace(/[.,;]+$/, "");
  let u: URL;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (u.hostname.toLowerCase() !== HOST || (u.port && u.port !== PORT)) return null;
  const code = u.pathname.replace(/^\/+|\/+$/g, "");
  return CODE.test(code) ? `https://${HOST}:${PORT}/${code}` : null;
}

function text(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

/** Reads the fields off Awash's receipt page. null when it isn't one (no transaction ID). */
export function parseAwashReceipt(html: string): AwashReceipt | null {
  const cells = [...html.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => text(m[1]));
  const value = (label: string): string | null => {
    for (let i = 0; i + 2 < cells.length; i++) {
      if (cells[i].toLowerCase() === label.toLowerCase() && cells[i + 1] === ":") return cells[i + 2] || null;
    }
    return null;
  };
  const reference = value("Transaction ID");
  if (!reference || !/^[A-Za-z0-9]{6,40}$/.test(reference)) return null;
  const amountText = value("Amount");
  const amount = amountText ? Number.parseFloat(amountText.replace(/[^\d.]/g, "")) : NaN;
  const title = text(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "");
  return {
    successful: /^transfer successful$/i.test(title),
    transactionType: value("Transaction Type"),
    payer: value("Sender Name"),
    payerAccount: value("Sender Account"),
    receiver: value("Receiver Name"),
    receiverAccount: value("Receiver Account"),
    amount: Number.isFinite(amount) ? amount : null,
    dateText: value("Transaction Date"),
    reference: reference.toUpperCase(),
    reason: value("Reason"),
  };
}

/**
 * Fetch Awash's receipt page for this link (from parseAwashInput). null =
 * Awash has no such receipt. Throws ReceiptServiceDown when Awash can't be
 * reached.
 */
export async function fetchAwashReceipt(link: string): Promise<AwashReceipt | null> {
  // Through check.et when it is switched on for Awash (CHECK_ET_BANKS).
  if (useCheckEt("awash")) return awashViaCheckEt(link);
  const res = await httpsGet(link, { timeoutMs: 25_000 });
  if (res.status === 404) return null;
  if (res.status >= 500 || res.status === 0 || res.status === 429 || res.status === 401 || res.status === 403) {
    throw new ReceiptServiceDown(`Awash answered ${res.status}`);
  }
  if (res.status !== 200) return null;
  return parseAwashReceipt(res.body.toString("utf8"));
}
