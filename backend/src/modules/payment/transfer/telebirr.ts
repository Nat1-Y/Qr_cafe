// Telebirr receipt check. The receipt parsing is adapted from verifier-api
// (https://github.com/Vixen878/verifier-api, src/services/verifyTelebirr.ts):
//
//   MIT License — Copyright (c) 2025 Leul Zenebe
//   Permission is hereby granted, free of charge, to any person obtaining a
//   copy of this software and associated documentation files (the
//   "Software"), to deal in the Software without restriction, including
//   without limitation the rights to use, copy, modify, merge, publish,
//   distribute, sublicense, and/or sell copies of the Software, and to permit
//   persons to whom the Software is furnished to do so, subject to the
//   following conditions: The above copyright notice and this permission
//   notice shall be included in all copies or substantial portions of the
//   Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND.
//
// Changes: regex only (no cheerio), no relay pool, amounts parsed with their
// thousands separators, and the result is only data — whether it pays for an
// order is decided in match.ts.

import { httpsGet, ReceiptServiceDown } from "./http";
import { telebirrViaCheckEt, useCheckEt } from "./checket";

export interface TelebirrReceipt {
  payerName: string;
  payerTelebirrNo: string;
  creditedPartyName: string;
  creditedPartyAccountNo: string;
  transactionStatus: string;
  receiptNo: string;
  /** "DD-MM-YYYY HH:MM:SS", Ethiopian time. */
  paymentDate: string;
  settledAmount: string;
  totalPaidAmount: string;
  /** Set when the money went to a bank account instead of a telebirr number. */
  bankName: string;
}

/** A telebirr transaction number: 10 letters and digits (some are 12). */
export const TELEBIRR_REF = /^[A-Z0-9]{10,12}$/;

const PRIMARY = "https://transactioninfo.ethiotelecom.et/receipt/";

function clean(s: string | undefined | null): string {
  return String(s ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The next cell after a label's cell. telebirr doesn't always close the label's
 * cell (the "transaction status" row has no </td>), so the </td> is optional;
 * the search may pass other tags in the label's cell but never another cell or
 * row, so a missing value reads as "" instead of the next row's text.
 * The value cell itself may wrap the text in a <label> (bank-account rows).
 */
function valueAfter(html: string, label: string): string {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = html.match(
    new RegExp(
      `${escaped}(?:[^<]|<(?!\\/?t[dr]\\b)[^>]*>)*?(?:<\\/td>\\s*)?<td[^>]*>((?:[^<]|<(?!\\/?t[dr]\\b)[^>]*>)*)`,
      "i",
    ),
  );
  return clean(m?.[1]);
}

function settledAmount(html: string): string {
  const patterns = [
    /የተከፈለው\s+መጠን\/Settled\s+Amount.*?<\/td>\s*<td[^>]*>\s*([\d,]+(?:\.\d+)?\s+Birr)/is,
    /<tr[^>]*>.*?የተከፈለው\s+መጠን\/Settled\s+Amount.*?<td[^>]*>\s*([\d,]+(?:\.\d+)?\s+Birr)/is,
    /Settled\s+Amount.*?([\d,]+(?:\.\d+)?\s+Birr)/is,
  ];
  for (const p of patterns) {
    const m = html.match(p);
    if (m) return clean(m[1]);
  }
  return "";
}

/** Reads the fields off telebirr's public receipt page. */
export function parseTelebirrReceipt(html: string): TelebirrReceipt {
  let creditedPartyName = valueAfter(html, "የገንዘብ ተቀባይ ስም/Credited Party name");
  let creditedPartyAccountNo = valueAfter(html, "የገንዘብ ተቀባይ ቴሌብር ቁ./Credited party account no");
  let bankName = "";
  const bankAccount = valueAfter(html, "የባንክ አካውንት ቁጥር/Bank account number");
  if (bankAccount) {
    bankName = creditedPartyName;
    const m = bankAccount.match(/(\d+)\s+(.*)/);
    if (m) {
      creditedPartyAccountNo = m[1].trim();
      creditedPartyName = m[2].trim();
    }
  }
  const receiptNo =
    clean(html.match(/<td[^>]*class="[^"]*receipttableTd[^"]*receipttableTd2[^"]*"[^>]*>\s*([A-Z0-9]+)\s*<\/td>/i)?.[1]) || "";
  return {
    payerName: valueAfter(html, "የከፋይ ስም/Payer Name"),
    payerTelebirrNo: valueAfter(html, "የከፋይ ቴሌብር ቁ./Payer telebirr no."),
    creditedPartyName,
    creditedPartyAccountNo,
    transactionStatus: valueAfter(html, "የክፍያው ሁኔታ/transaction status"),
    receiptNo,
    paymentDate: clean(html.match(/(\d{2}-\d{2}-\d{4}\s+\d{2}:\d{2}:\d{2})/)?.[1]),
    settledAmount: settledAmount(html),
    totalPaidAmount: valueAfter(html, "ጠቅላላ የተከፈለ/Total Paid Amount"),
    bankName,
  };
}

/**
 * Fetch telebirr's receipt for this transaction number. null = telebirr has
 * no such receipt. Throws ReceiptServiceDown when telebirr can't be reached
 * (its receipt site often refuses servers outside Ethiopia; TELEBIRR_RECEIPT_URL
 * can point at your own relay inside Ethiopia that serves the same page).
 */
export async function fetchTelebirrReceipt(reference: string): Promise<TelebirrReceipt | null> {
  if (!TELEBIRR_REF.test(reference)) return null;
  // Through check.et when it is switched on (CHECK_ET_API_KEY): the server may be outside Ethiopia.
  if (useCheckEt("telebirr")) return telebirrViaCheckEt(reference);
  const base = String(process.env.TELEBIRR_RECEIPT_URL ?? "").trim() || PRIMARY;
  const url = `${base}${encodeURIComponent(reference)}`;
  // The integration guide uses a 30 s primary timeout. telebirr's receipt site
  // sometimes stalls, so one retry covers a single dropped request.
  let lastDown: ReceiptServiceDown | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await httpsGet(url, {
        timeoutMs: 30_000,
        headers: { "Accept-Language": "am-ET,am;q=0.9,en;q=0.8" },
      });
      if (res.status === 404) return null;
      if (res.status >= 500 || res.status === 0 || res.status === 429 || res.status === 401 || res.status === 403) {
        throw new ReceiptServiceDown(`telebirr answered ${res.status}`);
      }
      if (res.status !== 200) return null;
      const receipt = parseTelebirrReceipt(res.body.toString("utf8"));
      // No receipt number, payer or status: not a receipt (telebirr shows an
      // empty page for numbers it doesn't know).
      if (!receipt.receiptNo || !receipt.payerName || !receipt.transactionStatus) return null;
      return receipt;
    } catch (err) {
      if (!(err instanceof ReceiptServiceDown)) throw err;
      lastDown = err;
    }
  }
  throw lastDown ?? new ReceiptServiceDown("telebirr didn't answer");
}
