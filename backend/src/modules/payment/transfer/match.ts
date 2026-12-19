// Does a bank's receipt pay for this order? Every rule fails closed: anything
// missing or unreadable is "no". (The verifier-api code this is based on
// skipped checks when a field was missing; see the integration guide §5.8, §11.)
import type { TelebirrReceipt } from "./telebirr";
import type { CbeReceipt } from "./cbe";
import type { BoaReceipt } from "./boa";
import type { AwashReceipt } from "./awash";
import type { DashenReceipt } from "./dashen";

export type TransferMethod = "telebirr" | "cbe" | "boa" | "awash" | "dashen";

export const TRANSFER_METHODS: readonly TransferMethod[] = ["telebirr", "cbe", "boa", "awash", "dashen"];

/** One telebirr number or bank account, with the name on it. */
export interface NamedAccount {
  account: string;
  name: string;
}

/** Where the café takes transfers (Settings › QR ordering). */
export interface TransferAccounts {
  telebirrPhone: string;
  telebirrName: string;
  cbeAccount: string;
  cbeName: string;
  /** Bank of Abyssinia. */
  boaAccount: string;
  boaName: string;
  awashAccount: string;
  awashName: string;
  dashenAccount: string;
  dashenName: string;
  /**
   * Every account of each bank. The fields above stay the first of each list,
   * so older readers still see one account. Missing lists mean that one account.
   */
  lists?: {
    telebirr: NamedAccount[];
    cbe: NamedAccount[];
    boa: NamedAccount[];
    awash: NamedAccount[];
    dashen: NamedAccount[];
  };
}

/** Every account the café takes at this bank (the list, or the single field). */
export function accountsForMethod(a: TransferAccounts, method: TransferMethod): NamedAccount[] {
  const listed = (a.lists?.[method] ?? []).filter((x) => x.account);
  if (listed.length) return listed;
  if (method === "telebirr") return a.telebirrPhone ? [{ account: a.telebirrPhone, name: a.telebirrName }] : [];
  if (method === "cbe") return a.cbeAccount ? [{ account: a.cbeAccount, name: a.cbeName }] : [];
  if (method === "awash") return a.awashAccount ? [{ account: a.awashAccount, name: a.awashName }] : [];
  if (method === "dashen") return a.dashenAccount ? [{ account: a.dashenAccount, name: a.dashenName }] : [];
  return a.boaAccount ? [{ account: a.boaAccount, name: a.boaName }] : [];
}

export interface MatchInput {
  totalBirr: number;
  accounts: TransferAccounts;
  /** When the guest started paying; the transfer can't be older (give or take a few minutes). */
  startedAt: Date;
  now?: Date;
  /** Why a receipt from before startedAt is refused (default: the guest's wording). */
  staleReason?: string;
}

export type MatchResult =
  | { ok: true; reference: string; amount: number; paidAt: string; payer: string | null }
  | { ok: false; reason: string };

/** Clocks differ a little between us and the banks. */
const CLOCK_SLACK_MS = 15 * 60_000;
const EAT_OFFSET = "+03:00";

/** "1,500.00 Birr" → 1500. null when there's no number. */
export function parseBirr(text: string | null | undefined): number | null {
  const n = Number.parseFloat(String(text ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : null;
}

/** 0911…, +251 911…, 911… → 251911…; anything else: its digits. */
export function normalisePhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.startsWith("251")) return d;
  if (d.startsWith("09") || d.startsWith("07")) return `251${d.slice(1)}`;
  if (d.length === 9 && (d.startsWith("9") || d.startsWith("7"))) return `251${d}`;
  return d;
}

/**
 * The receipt's receiving number against the café's. Receipts mask the
 * middle (2519****5678), so the visible start and at least 4 end digits must match.
 */
export function telebirrAccountMatches(onReceipt: string, cafePhone: string): boolean {
  const cafe = normalisePhone(cafePhone);
  if (cafe.length < 9) return false;
  const shown = onReceipt.replace(/\s/g, "");
  if (shown.includes("*")) {
    const m = shown.match(/^(\d*)\*+(\d{4,})$/);
    if (!m) return false;
    // "2519****5678" or "09****5678": the visible start, in 251 form.
    const head = m[1] ? normalisePhone(m[1]) : "";
    return cafe.startsWith(head) && cafe.endsWith(m[2]);
  }
  return normalisePhone(shown) === cafe;
}

/** CBE masks accounts as first character + last 4 digits (1****5678). */
export function cbeAccountMatches(onReceipt: string, cafeAccount: string): boolean {
  const cafe = cafeAccount.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (cafe.length < 5) return false;
  const shown = onReceipt.replace(/\s/g, "").toUpperCase();
  if (shown.includes("*")) {
    const m = shown.match(/^([A-Z0-9]?)\*+(\d{4,})$/);
    if (!m) return false;
    return (!m[1] || cafe.startsWith(m[1])) && cafe.endsWith(m[2]);
  }
  return shown.replace(/[^A-Z0-9]/g, "") === cafe;
}

/**
 * Any bank's account as printed on a receipt against the café's: in full, or
 * masked with *s ("1****5678", "1023***678", BOA's "1*****57"). The visible
 * start and end must match: at least 3 end characters, or 2 when the start
 * shows too (BOA shows only the first digit and the last 2).
 */
export function maskedAccountMatches(onReceipt: string, cafeAccount: string): boolean {
  const cafe = cafeAccount.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  if (cafe.length < 5) return false;
  const shown = onReceipt.replace(/[^A-Za-z0-9*]/g, "").toUpperCase();
  if (shown.includes("*")) {
    const m = shown.match(/^([A-Z0-9]*)\*+([A-Z0-9]{2,})$/);
    if (!m || (m[2].length < 3 && !m[1])) return false;
    return cafe.startsWith(m[1]) && cafe.endsWith(m[2]);
  }
  return shown === cafe;
}

/** Loose name check: one word (3+ letters) of the café's account name appears on the receipt. */
export function nameMatches(onReceipt: string | null | undefined, cafeName: string): boolean {
  const words = (s: string) =>
    s
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter((w) => w.length >= 3);
  const want = words(cafeName);
  if (want.length === 0) return true; // no name set: the account number decides
  const got = new Set(words(String(onReceipt ?? "")));
  return want.some((w) => got.has(w));
}

/** telebirr's "DD-MM-YYYY HH:MM:SS", Ethiopian time. */
export function parseTelebirrDate(text: string): Date | null {
  const m = text.match(/^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const d = new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6]}${EAT_OFFSET}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * The dates a CBE receipt's date could mean: ISO from the new receipts, or
 * "M/D/YYYY, h:mm:ss AM" (Ethiopian time) on the PDF — read both ways round,
 * since the day/month order isn't certain.
 */
export function cbeDateCandidates(text: string): Date[] {
  const t = text.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) {
    const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(t);
    const d = new Date(hasZone ? t : `${t.replace(" ", "T")}${EAT_OFFSET}`);
    return Number.isNaN(d.getTime()) ? [] : [d];
  }
  const m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)$/i);
  if (!m) return [];
  let hour = Number(m[4]) % 12;
  if (m[7].toUpperCase() === "PM") hour += 12;
  const time = `${String(hour).padStart(2, "0")}:${m[5]}:${m[6] ?? "00"}${EAT_OFFSET}`;
  const pad = (s: string) => s.padStart(2, "0");
  const out: Date[] = [];
  for (const [mon, day] of [
    [m[1], m[2]],
    [m[2], m[1]],
  ]) {
    if (Number(mon) < 1 || Number(mon) > 12 || Number(day) < 1 || Number(day) > 31) continue;
    const d = new Date(`${m[3]}-${pad(mon)}-${pad(day)}T${time}`);
    if (!Number.isNaN(d.getTime())) out.push(d);
  }
  return out;
}

function inWindow(d: Date, input: MatchInput): boolean {
  const now = (input.now ?? new Date()).getTime();
  return d.getTime() >= input.startedAt.getTime() - CLOCK_SLACK_MS && d.getTime() <= now + CLOCK_SLACK_MS;
}

const money = (n: number) => `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Birr`;

/** The receipt paid someone who is not on the café's list for this kind of account. */
function paidElsewhere(shown: string | null | undefined, kind: string): string {
  const to = String(shown ?? "").trim();
  return to
    ? `This payment went to ${to}, which isn't one of the café's ${kind}.`
    : `This payment didn't go to any of the café's ${kind}.`;
}

/** telebirr receipts that paid a bank name the bank in credited-party / bankName. */
function telebirrBankMethod(bankName: string): TransferMethod | null {
  const n = bankName.toLowerCase();
  if (/commercial bank of ethiopia|\bcbe\b/.test(n)) return "cbe";
  if (/abyssinia|\bboa\b/.test(n)) return "boa";
  if (/awash/.test(n)) return "awash";
  if (/dashen/.test(n)) return "dashen";
  return null;
}

export function matchTelebirr(reference: string, r: TelebirrReceipt, input: MatchInput): MatchResult {
  const { accounts } = input;
  const targets = accountsForMethod(accounts, "telebirr");
  if (targets.length === 0) return { ok: false, reason: "This café doesn't take telebirr transfers." };
  if (r.receiptNo.toUpperCase() !== reference.toUpperCase()) {
    return { ok: false, reason: "That transaction number doesn't match telebirr's receipt." };
  }
  if (!/complet/i.test(r.transactionStatus)) {
    return { ok: false, reason: "telebirr says this payment isn't completed." };
  }
  if (r.bankName) {
    const bank = telebirrBankMethod(r.bankName);
    const bankTargets = bank ? accountsForMethod(accounts, bank) : [];
    const bankHits = r.creditedPartyAccountNo
      ? bankTargets.filter((t) =>
          bank === "cbe"
            ? cbeAccountMatches(r.creditedPartyAccountNo, t.account)
            : maskedAccountMatches(r.creditedPartyAccountNo, t.account),
        )
      : [];
    if (bankHits.length === 0) {
      return { ok: false, reason: paidElsewhere(r.creditedPartyAccountNo, "bank accounts") };
    }
    if (!bankHits.some((t) => nameMatches(r.creditedPartyName, t.name))) {
      return { ok: false, reason: paidElsewhere(r.creditedPartyAccountNo, "bank accounts") };
    }
  } else {
    const telebirrHits = r.creditedPartyAccountNo
      ? targets.filter((t) => telebirrAccountMatches(r.creditedPartyAccountNo, t.account))
      : [];
    if (telebirrHits.length === 0) {
      return { ok: false, reason: paidElsewhere(r.creditedPartyAccountNo, "telebirr numbers") };
    }
    if (!telebirrHits.some((t) => nameMatches(r.creditedPartyName, t.name))) {
      return { ok: false, reason: paidElsewhere(r.creditedPartyAccountNo, "telebirr accounts") };
    }
  }
  const amount = parseBirr(r.settledAmount);
  if (amount === null) return { ok: false, reason: "We couldn't read the amount on the receipt." };
  if (amount + 0.005 < input.totalBirr) {
    return { ok: false, reason: `The receipt is for ${money(amount)}, but the order is ${money(input.totalBirr)}.` };
  }
  const paidAt = parseTelebirrDate(r.paymentDate);
  if (!paidAt) return { ok: false, reason: "We couldn't read the date on the receipt." };
  if (!inWindow(paidAt, input)) return { ok: false, reason: input.staleReason ?? "This receipt is from before you placed this order." };
  return { ok: true, reference: r.receiptNo.toUpperCase(), amount, paidAt: paidAt.toISOString(), payer: r.payerName || null };
}

export function matchCbe(r: CbeReceipt, expectedRef: string | null, input: MatchInput): MatchResult {
  const { accounts } = input;
  const targets = accountsForMethod(accounts, "cbe");
  if (targets.length === 0) return { ok: false, reason: "This café doesn't take CBE transfers." };
  if (expectedRef && r.reference !== expectedRef.toUpperCase()) {
    return { ok: false, reason: "That transaction number doesn't match CBE's receipt." };
  }
  const cbeHits = r.receiverAccount ? targets.filter((t) => cbeAccountMatches(r.receiverAccount!, t.account)) : [];
  if (cbeHits.length === 0 || !cbeHits.some((t) => nameMatches(r.receiver, t.name))) {
    return { ok: false, reason: paidElsewhere(r.receiverAccount, "CBE accounts") };
  }
  if (r.amount === null) return { ok: false, reason: "We couldn't read the amount on the receipt." };
  if (r.amount + 0.005 < input.totalBirr) {
    return { ok: false, reason: `The receipt is for ${money(r.amount)}, but the order is ${money(input.totalBirr)}.` };
  }
  const dates = r.dateText ? cbeDateCandidates(r.dateText) : [];
  if (dates.length === 0) return { ok: false, reason: "We couldn't read the date on the receipt." };
  const paidAt = dates.find((d) => inWindow(d, input));
  if (!paidAt) return { ok: false, reason: input.staleReason ?? "This receipt is from before you placed this order." };
  return { ok: true, reference: r.reference, amount: r.amount, paidAt: paidAt.toISOString(), payer: r.payer };
}

const MONTHS: Record<string, string> = {
  JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06",
  JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12",
};

/**
 * Bank of Abyssinia's transaction date. The live format isn't confirmed (the
 * verifier-api code just did `new Date(text)`), so accept the shapes banks
 * here print: ISO, "12/13/2026, 9:51 AM" (either day order), "13/12/26 09:51",
 * "13-Dec-2026 09:51" and "Dec 13, 2026 9:51 AM". No zone means Ethiopian time.
 */
export function boaDateCandidates(text: string): Date[] {
  const t = text.trim().replace(/\s+/g, " ");
  const viaCbe = cbeDateCandidates(t);
  if (viaCbe.length) return viaCbe;
  const at = (y: string, mon: string, day: string, h: string, mi: string, s: string | undefined, ap: string | undefined) => {
    let hour = Number(h);
    if (ap) hour = (hour % 12) + (ap.toUpperCase() === "PM" ? 12 : 0);
    const year = y.length === 2 ? `20${y}` : y;
    if (Number(mon) < 1 || Number(mon) > 12 || Number(day) < 1 || Number(day) > 31 || hour > 23) return null;
    const d = new Date(`${year}-${mon.padStart(2, "0")}-${day.padStart(2, "0")}T${String(hour).padStart(2, "0")}:${mi}:${s ?? "00"}${EAT_OFFSET}`);
    return Number.isNaN(d.getTime()) ? null : d;
  };
  const out: Date[] = [];
  // BOA's own: day first, "11/12/26 08:53" = 11 Dec 2026 (seen on a real
  // receipt, whose payment reference 20261211085312 confirms the order). Also 13-12-2026 9:51 PM.
  let m = t.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?$/i);
  if (m) {
    const d = at(m[3], m[2], m[1], m[4], m[5], m[6], m[7]);
    return d ? [d] : [];
  }
  // 13-Dec-2026 09:51 / 13 Dec 2026 9:51 AM
  m = t.match(/^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?$/i);
  if (m && MONTHS[m[2].toUpperCase()]) {
    const d = at(m[3], MONTHS[m[2].toUpperCase()], m[1], m[4], m[5], m[6], m[7]);
    return d ? [d] : [];
  }
  // Dec 13, 2026 9:51 AM
  m = t.match(/^([A-Za-z]{3})[A-Za-z]*\s+(\d{1,2}),?\s+(\d{4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?$/i);
  if (m && MONTHS[m[1].toUpperCase()]) {
    const d = at(m[3], MONTHS[m[1].toUpperCase()], m[2], m[4], m[5], m[6], m[7]);
    return d ? [d] : [];
  }
  return [];
}

/**
 * An Awash receipt pays when the money went to the café's Awash account, or
 * from Awash to the café's CBE account (Awash's receipt names the receiver
 * either way). Awash → CBE isn't confirmed on a real receipt yet: if the
 * receiver shows differently, it is refused, never wrongly accepted.
 */
export function matchAwash(r: AwashReceipt, input: MatchInput): MatchResult {
  const { accounts } = input;
  const targets = [...accountsForMethod(accounts, "awash"), ...accountsForMethod(accounts, "cbe")];
  if (targets.length === 0) return { ok: false, reason: "This café doesn't take Awash Bank transfers." };
  if (!r.successful) return { ok: false, reason: "Awash Bank says this transfer didn't go through." };
  const receiverAccount = r.receiverAccount;
  if (!receiverAccount || !targets.some((t) => maskedAccountMatches(receiverAccount, t.account) && nameMatches(r.receiver, t.name))) {
    return { ok: false, reason: "This payment didn't go to the café's account." };
  }
  if (r.amount === null) return { ok: false, reason: "We couldn't read the amount on the receipt." };
  if (r.amount + 0.005 < input.totalBirr) {
    return { ok: false, reason: `The receipt is for ${money(r.amount)}, but the order is ${money(input.totalBirr)}.` };
  }
  // "2026-12-04 06:14:16": ISO without a zone, Ethiopian time.
  const dates = r.dateText ? cbeDateCandidates(r.dateText) : [];
  if (dates.length === 0) return { ok: false, reason: "We couldn't read the date on the receipt." };
  const paidAt = dates.find((d) => inWindow(d, input));
  if (!paidAt) return { ok: false, reason: input.staleReason ?? "This receipt is from before you placed this order." };
  return { ok: true, reference: r.reference, amount: r.amount, paidAt: paidAt.toISOString(), payer: r.payer };
}

/**
 * A Dashen receipt pays when the money went to the café's Dashen account, or
 * from Dashen to the café's CBE account. Dashen names the receiving bank, so
 * each account only counts with its own bank's name on the receipt. Dashen →
 * CBE isn't confirmed on a real receipt yet: shown differently, it is refused.
 */
export function matchDashen(r: DashenReceipt, expectedRef: string, input: MatchInput): MatchResult {
  const { accounts } = input;
  const targets = [
    ...accountsForMethod(accounts, "dashen").map((t) => ({ ...t, bank: /dashen/i })),
    ...accountsForMethod(accounts, "cbe").map((t) => ({ ...t, bank: /commercial bank of ethiopia|\bcbe\b/i })),
  ];
  if (targets.length === 0) return { ok: false, reason: "This café doesn't take Dashen Bank transfers." };
  if (r.reference.toUpperCase() !== expectedRef.toUpperCase()) {
    return { ok: false, reason: "That transaction reference doesn't match Dashen Bank's receipt." };
  }
  const receiverAccount = r.receiverAccount;
  const bank = r.receiverBank ?? "";
  if (
    !receiverAccount ||
    !targets.some((t) => t.bank.test(bank) && maskedAccountMatches(receiverAccount, t.account) && nameMatches(r.receiver, t.name))
  ) {
    return { ok: false, reason: "This payment didn't go to the café's account." };
  }
  if (r.amount === null) return { ok: false, reason: "We couldn't read the amount on the receipt." };
  if (r.amount + 0.005 < input.totalBirr) {
    return { ok: false, reason: `The receipt is for ${money(r.amount)}, but the order is ${money(input.totalBirr)}.` };
  }
  // "Nov 8, 2026, 05:56:39 pm": Ethiopian time.
  const dates = r.dateText ? boaDateCandidates(r.dateText) : [];
  if (dates.length === 0) return { ok: false, reason: "We couldn't read the date on the receipt." };
  const paidAt = dates.find((d) => inWindow(d, input));
  if (!paidAt) return { ok: false, reason: input.staleReason ?? "This receipt is from before you placed this order." };
  // Upper case, so the same transaction can't be used twice by changing its letters' case.
  return { ok: true, reference: r.reference.toUpperCase(), amount: r.amount, paidAt: paidAt.toISOString(), payer: r.payer };
}

export function matchBoa(r: BoaReceipt, expectedRef: string, input: MatchInput): MatchResult {
  const { accounts } = input;
  const targets = accountsForMethod(accounts, "boa");
  if (targets.length === 0) return { ok: false, reason: "This café doesn't take Bank of Abyssinia transfers." };
  if (r.reference.toUpperCase() !== expectedRef.toUpperCase()) {
    return { ok: false, reason: "That transaction number doesn't match Bank of Abyssinia's receipt." };
  }
  // verifier-api skipped this check when BOA sent no receiver account; we never do.
  const boaHits = r.receiverAccount ? targets.filter((t) => maskedAccountMatches(r.receiverAccount!, t.account)) : [];
  if (boaHits.length === 0 || !boaHits.some((t) => nameMatches(r.receiver, t.name))) {
    return { ok: false, reason: paidElsewhere(r.receiverAccount, "Bank of Abyssinia accounts") };
  }
  if (r.amount === null) return { ok: false, reason: "We couldn't read the amount on the receipt." };
  if (r.amount + 0.005 < input.totalBirr) {
    return { ok: false, reason: `The receipt is for ${money(r.amount)}, but the order is ${money(input.totalBirr)}.` };
  }
  const dates = r.dateText ? boaDateCandidates(r.dateText) : [];
  if (dates.length === 0) return { ok: false, reason: "We couldn't read the date on the receipt." };
  const paidAt = dates.find((d) => inWindow(d, input));
  if (!paidAt) return { ok: false, reason: input.staleReason ?? "This receipt is from before you placed this order." };
  return { ok: true, reference: r.reference, amount: r.amount, paidAt: paidAt.toISOString(), payer: r.payer };
}
