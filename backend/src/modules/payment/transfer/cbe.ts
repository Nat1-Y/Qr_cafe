// CBE (Commercial Bank of Ethiopia) receipt check. Adapted from verifier-api
// (https://github.com/Vixen878/verifier-api, src/services/verifyCBE.ts and
// src/utils/cbeReference.ts), MIT License — Copyright (c) 2025 Leul Zenebe.
// See telebirr.ts for the full permission notice.
//
// Changes: no Puppeteer fallback, TLS checks on by default, the new-format
// JSON receipt must actually contain a reference, amount and receiver, and
// the result is only data — whether it pays for an order is decided in match.ts.

// pdf-parse's index.js runs a self-test when it has no parent module; the lib file doesn't.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdf: (data: Buffer) => Promise<{ text: string }> = require("pdf-parse/lib/pdf-parse.js");
import { cbeInsecureTls, httpsGet, ReceiptServiceDown } from "./http";
import { cbeViaCheckEt, useCheckEt } from "./checket";

/**
 * CBE won't open its new receipt links for us: the app ID / version we send
 * are no longer accepted. Waiting doesn't help, but the FT number does
 * (it is checked at another CBE address that needs neither).
 */
export class CbeLinkRefused extends ReceiptServiceDown {}

// What CBE's public receipt page (mbreciept.cbe.com.et) sends for every visitor;
// not a secret. Checked on a real receipt 2026-12-15. If CBE changes them, set
// CBE_APP_ID / CBE_APP_VERSION on the server: no new release needed.
const CBE_PAGE_APP_ID = "d1292e42-7400-49de-a2d3-9731caa4c819";
const CBE_PAGE_APP_VERSION = "0a01980b-9859-1369-8198-59f403820000";

export interface CbeReceipt {
  payer: string | null;
  payerAccount: string | null;
  receiver: string | null;
  /** Usually masked, like 1****5678. */
  receiverAccount: string | null;
  amount: number | null;
  /** As printed on the receipt (Ethiopian time). */
  dateText: string | null;
  reference: string;
  reason: string | null;
}

/** What the guest typed or pasted, read as a CBE receipt. */
export type CbeInput = { kind: "legacy"; reference: string; suffix: string | null } | { kind: "new"; token: string };

const NEW_URL = /^https?:\/\/mbreciept\.cbe\.com\.et\/([A-Za-z0-9-]+)\/?$/i;
const NEW_TOKEN = /^[A-Za-z0-9-]{15,40}$/;
const LEGACY_REF = /^FT[A-Z0-9]{10}$/i;
const LEGACY_COMBINED = /^(FT[A-Z0-9]{10})(\d{8})$/i;

/** FT reference, FT reference + 8 digits, the receipt link, or the new receipt link/token. */
export function parseCbeInput(raw: string): CbeInput | null {
  const s = raw.trim();
  const newUrl = s.match(NEW_URL);
  if (newUrl) return { kind: "new", token: newUrl[1] };
  try {
    const u = new URL(s);
    if (u.hostname.toLowerCase() === "apps.cbe.com.et") {
      const m = (u.searchParams.get("id") ?? "").trim().match(LEGACY_COMBINED);
      return m ? { kind: "legacy", reference: m[1].toUpperCase(), suffix: m[2] } : null;
    }
    return null;
  } catch {
    // not a link
  }
  const compact = s.replace(/\s+/g, "");
  const combined = compact.match(LEGACY_COMBINED);
  if (combined) return { kind: "legacy", reference: combined[1].toUpperCase(), suffix: combined[2] };
  if (LEGACY_REF.test(compact)) return { kind: "legacy", reference: compact.toUpperCase(), suffix: null };
  if (!compact.toUpperCase().startsWith("FT") && NEW_TOKEN.test(compact)) return { kind: "new", token: compact };
  return null;
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export function parseCbePdfText(text: string): CbeReceipt | null {
  const raw = text.replace(/\s+/g, " ").trim();
  const payer = raw.match(/Payer\s*:?\s*(.*?)\s+Account/i)?.[1]?.trim();
  const receiver = raw.match(/Receiver\s*:?\s*(.*?)\s+Account/i)?.[1]?.trim();
  const accounts = [...raw.matchAll(/Account\s*:?\s*([A-Z0-9]?\*{2,}\d{4})/gi)];
  const reason = raw.match(/Reason\s*\/\s*Type of service\s*:?\s*(.*?)\s+Transferred Amount/i)?.[1]?.trim();
  const amountText = raw.match(/Transferred Amount\s*:?\s*([\d,]+\.\d{2})\s*ETB/i)?.[1];
  const reference = raw.match(/Reference No\.?\s*\(VAT Invoice No\)\s*:?\s*([A-Z0-9]+)/i)?.[1]?.trim();
  const dateText = raw.match(/Payment Date & Time\s*:?\s*([\d/,: ]+[APM]{2})/i)?.[1]?.trim();
  if (!reference || !amountText || !receiver || !accounts[1]) return null;
  return {
    payer: payer ? titleCase(payer) : null,
    payerAccount: accounts[0]?.[1] ?? null,
    receiver: titleCase(receiver),
    receiverAccount: accounts[1][1],
    amount: parseFloat(amountText.replace(/,/g, "")),
    dateText: dateText ?? null,
    reference: reference.toUpperCase(),
    reason: reason || null,
  };
}

/**
 * The FT-reference receipt (a PDF). `suffix` is the last 8 digits of the
 * receiving account — the café's own, from its settings. null = no such receipt.
 */
async function fetchLegacy(reference: string, suffix: string): Promise<CbeReceipt | null> {
  const res = await httpsGet(`https://apps.cbe.com.et:100/?id=${reference}${suffix}`, {
    headers: { Accept: "application/pdf" },
    timeoutMs: 30_000,
    insecureTls: cbeInsecureTls(),
  });
  if (res.status >= 500 || res.status === 0 || res.status === 429 || res.status === 401 || res.status === 403) throw new ReceiptServiceDown(`CBE answered ${res.status}`);
  if (res.status !== 200 || !res.body.subarray(0, 5).toString("latin1").startsWith("%PDF")) return null;
  try {
    return parseCbePdfText((await pdf(res.body)).text);
  } catch {
    return null;
  }
}

/** The new mobile-banking receipt (JSON). null = no such receipt. */
async function fetchNew(token: string): Promise<CbeReceipt | null> {
  const res = await httpsGet(`https://mb.cbe.com.et/api/v1/transactions/public/transaction-detail/${encodeURIComponent(token)}`, {
    headers: {
      Accept: "application/json, text/plain, */*",
      Origin: "https://mbreciept.cbe.com.et",
      Referer: "https://mbreciept.cbe.com.et/",
      "x-app-id": process.env.CBE_APP_ID?.trim() || CBE_PAGE_APP_ID,
      "x-app-version": process.env.CBE_APP_VERSION?.trim() || CBE_PAGE_APP_VERSION,
    },
    timeoutMs: 15_000,
    insecureTls: cbeInsecureTls(),
  });
  if (res.status === 404) return null;
  // CBE answers 400 "Missing Headers" when it doesn't accept the app ID and
  // version: our setup, not the guest's receipt.
  if (res.status === 400 && /x-app-id|missing headers/i.test(res.body.toString("utf8"))) {
    throw new CbeLinkRefused("CBE refused our X-App-ID / X-App-Version: set new CBE_APP_ID and CBE_APP_VERSION on the server");
  }
  if (res.status >= 500 || res.status === 0 || res.status === 429 || res.status === 401 || res.status === 403) throw new ReceiptServiceDown(`CBE answered ${res.status}`);
  if (res.status !== 200) return null;
  let d: Record<string, unknown>;
  try {
    d = JSON.parse(res.body.toString("utf8")) as Record<string, unknown>;
  } catch {
    return null;
  }
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const amount = Number.parseFloat(String(d.amountCredited ?? ""));
  const reference = str(d.id);
  const receiverAccount = str(d.creditAccountNo);
  if (!reference || !Number.isFinite(amount) || !receiverAccount) return null;
  const dates = Array.isArray(d.dateTimes) ? d.dateTimes : [];
  return {
    payer: str(d.debitAccountHolder),
    payerAccount: str(d.debitAccountNo),
    receiver: str(d.creditAccountHolder),
    receiverAccount,
    amount,
    dateText: str(dates[0]),
    reference: reference.toUpperCase(),
    reason: Array.isArray(d.paymentDetails) ? d.paymentDetails.join(" ") || null : null,
  };
}

/** Throws ReceiptServiceDown when CBE can't be reached. */
export async function fetchCbeReceipt(input: CbeInput, cafeAccount: string): Promise<CbeReceipt | null> {
  // Through check.et when it is switched on (CHECK_ET_API_KEY): the server may be outside Ethiopia.
  if (useCheckEt("cbe")) return cbeViaCheckEt(input, cafeAccount);
  if (input.kind === "new") return fetchNew(input.token);
  const digits = cafeAccount.replace(/\D/g, "");
  const suffix = input.suffix ?? (digits.length >= 8 ? digits.slice(-8) : null);
  if (!suffix) return null;
  return fetchLegacy(input.reference, suffix);
}
