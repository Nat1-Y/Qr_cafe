// Bank of Abyssinia receipt check. The field mapping is adapted from
// verifier-api (https://github.com/Vixen878/verifier-api,
// src/services/verifyAbyssinia.ts), MIT License — Copyright (c) 2025 Leul
// Zenebe. See telebirr.ts for the full permission notice.
//
// Changes: the reference must come back as the one asked for, a missing
// receiver account is "can't verify" (never skipped), and the result is only
// data — whether it pays for an order is decided in match.ts.
//
// NOT YET CHECKED AGAINST A REAL BOA RECEIPT: the integration guide (§5.4)
// says the live field names were guessed. Every check fails closed, so a
// wrong guess means "couldn't confirm", never a wrongly accepted payment.

import { httpsGet, ReceiptServiceDown } from "./http";
import { boaViaCheckEt, useCheckEt } from "./checket";

export interface BoaReceipt {
  payer: string | null;
  payerAccount: string | null;
  receiver: string | null;
  /** Possibly masked. */
  receiverAccount: string | null;
  amount: number | null;
  /** As BOA sends it. */
  dateText: string | null;
  reference: string;
  reason: string | null;
}

/** What the guest gave (or the receipt's QR code held): the FT reference, and the 5 digits BOA wants after it when known. */
export interface BoaInput {
  reference: string;
  suffix: string | null;
}

const BOA_REF = /^FT[A-Z0-9]{10}$/;
// BOA's own links sometimes repeat the reference at the end: FT…12345FT….
const BOA_COMBINED = /^(FT[A-Z0-9]{10})(\d{5})(?:\1)?$/;

/** "FT23062669JJ", "FT23062669JJ12345", or a cs.bankofabyssinia.com receipt link holding one. null = not a BOA reference. */
export function parseBoaInput(raw: string): BoaInput | null {
  const s = raw.trim();
  let candidates: string[] = [s];
  try {
    const u = new URL(s);
    if (!/(^|\.)bankofabyssinia\.com$/i.test(u.hostname)) return null;
    candidates = [...u.searchParams.values(), ...u.pathname.split("/")];
  } catch {
    // not a link
  }
  for (const c of candidates) {
    const compact = c.replace(/\s+/g, "").toUpperCase();
    const combined = compact.match(BOA_COMBINED);
    if (combined) return { reference: combined[1], suffix: combined[2] };
    if (BOA_REF.test(compact)) return { reference: compact, suffix: null };
  }
  return null;
}

type Row = Record<string, unknown>;

const pick = (row: Row, ...keys: string[]): string | null => {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return null;
};

/** BOA's JSON row → our receipt. null when it lacks a reference or an amount. */
export function mapBoaRow(row: Row): BoaReceipt | null {
  const amountText = pick(row, "Transferred Amount", "Total Amount including VAT", "transferredAmount", "amount");
  const amount = amountText ? Number.parseFloat(amountText.replace(/[^\d.]/g, "")) : NaN;
  const reference = pick(row, "Transaction Reference", "Payment Reference", "transactionReference", "reference");
  if (!reference || !Number.isFinite(amount)) return null;
  return {
    payer: pick(row, "Payer's Name", "Source Account Name", "sourceAccountName", "payerName"),
    payerAccount: pick(row, "Source Account", "Payer's Account", "sourceAccount"),
    receiver: pick(row, "Receiver's Name", "Beneficiary Name", "receiverName", "beneficiaryName"),
    receiverAccount: pick(row, "Receiver's Account", "Beneficiary Account", "receiverAccount", "beneficiaryAccount"),
    amount,
    dateText: pick(row, "Transaction Date", "transactionDate", "Date"),
    reference: reference.toUpperCase(),
    reason: pick(row, "Narrative", "Transaction Type", "narrative"),
  };
}

/**
 * The 5 digits BOA's lookup wants after the reference: those of the account
 * the money left. A real telebirr → BOA receipt (2026-12-14) needed 10104 —
 * not the receiver's account, nor anything on the receipt or in its QR code;
 * most likely telebirr's own account at BOA, so the same for every
 * telebirr → BOA payment (one receipt seen so far).
 */
const TELEBIRR_AT_BOA = "10104";

/**
 * Look the transaction up at BOA's public slip service. BOA wants the FT
 * reference followed by 5 digits of the sending account. A pasted receipt link
 * carries them; otherwise try the café's own account (a transfer between its
 * own accounts) and then telebirr's. A wrong guess only gets "Invalid reference
 * number", and whatever comes back is still checked in full (match.ts).
 * null = no such receipt. Throws ReceiptServiceDown when BOA can't be reached.
 */
export async function fetchBoaReceipt(input: BoaInput, cafeAccount: string): Promise<BoaReceipt | null> {
  // Through check.et when it is switched on for BOA (CHECK_ET_BANKS).
  if (useCheckEt("boa")) return boaViaCheckEt(input, cafeAccount);
  const digits = cafeAccount.replace(/\D/g, "");
  const suffixes = input.suffix ? [input.suffix] : [...new Set([...(digits.length >= 5 ? [digits.slice(-5)] : []), TELEBIRR_AT_BOA])];
  for (const suffix of suffixes) {
    const r = await lookupBoa(input.reference, suffix);
    if (r) return r;
  }
  return null;
}

async function lookupBoa(reference: string, suffix: string): Promise<BoaReceipt | null> {
  const res = await httpsGet(`https://cs.bankofabyssinia.com/api/onlineSlip/getDetails/?id=${reference}${suffix}`, {
    headers: {
      Accept: "application/json, text/plain, */*",
      "Accept-Language": "en-US,en;q=0.9",
      "Cache-Control": "no-cache",
    },
    timeoutMs: 30_000,
  });
  if (res.status === 404) return null;
  if (res.status >= 500 || res.status === 0 || res.status === 429 || res.status === 401 || res.status === 403) {
    throw new ReceiptServiceDown(`Bank of Abyssinia answered ${res.status}`);
  }
  if (res.status !== 200) return null;
  let data: { header?: { status?: unknown }; body?: unknown };
  try {
    data = JSON.parse(res.body.toString("utf8")) as typeof data;
  } catch {
    return null;
  }
  if (String(data?.header?.status ?? "").toLowerCase() !== "success" || !Array.isArray(data.body) || !data.body[0]) return null;
  return mapBoaRow(data.body[0] as Row);
}
