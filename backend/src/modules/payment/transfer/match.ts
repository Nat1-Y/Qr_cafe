// Does a bank's receipt pay for this order? Every rule fails closed: anything
// missing or unreadable is "no". (The verifier-api code this is based on
// skipped checks when a field was missing; see the integration guide §5.8, §11.)
import type { TelebirrReceipt } from "./telebirr";
import type { CbeReceipt } from "./cbe";

export type TransferMethod = "telebirr" | "cbe";

/** Where the café takes transfers (Settings › QR ordering). */
export interface TransferAccounts {
  telebirrPhone: string;
  telebirrName: string;
  cbeAccount: string;
  cbeName: string;
}

export interface MatchInput {
  totalBirr: number;
  accounts: TransferAccounts;
  /** When the guest started paying; the transfer can't be older (give or take a few minutes). */
  startedAt: Date;
  now?: Date;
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

export function matchTelebirr(reference: string, r: TelebirrReceipt, input: MatchInput): MatchResult {
  const { accounts } = input;
  if (!accounts.telebirrPhone) return { ok: false, reason: "This café doesn't take telebirr transfers." };
  if (r.receiptNo.toUpperCase() !== reference.toUpperCase()) {
    return { ok: false, reason: "That transaction number doesn't match telebirr's receipt." };
  }
  if (!/complet/i.test(r.transactionStatus)) {
    return { ok: false, reason: "telebirr says this payment isn't completed." };
  }
  if (r.bankName) return { ok: false, reason: "This payment went to a bank account, not to the café's telebirr." };
  if (!r.creditedPartyAccountNo || !telebirrAccountMatches(r.creditedPartyAccountNo, accounts.telebirrPhone)) {
    return { ok: false, reason: "This payment didn't go to the café's telebirr number." };
  }
  if (!nameMatches(r.creditedPartyName, accounts.telebirrName)) {
    return { ok: false, reason: "This payment didn't go to the café's telebirr account." };
  }
  const amount = parseBirr(r.settledAmount);
  if (amount === null) return { ok: false, reason: "We couldn't read the amount on the receipt." };
  if (amount + 0.005 < input.totalBirr) {
    return { ok: false, reason: `The receipt is for ${money(amount)}, but the order is ${money(input.totalBirr)}.` };
  }
  const paidAt = parseTelebirrDate(r.paymentDate);
  if (!paidAt) return { ok: false, reason: "We couldn't read the date on the receipt." };
  if (!inWindow(paidAt, input)) return { ok: false, reason: "This receipt is from before you placed this order." };
  return { ok: true, reference: r.receiptNo.toUpperCase(), amount, paidAt: paidAt.toISOString(), payer: r.payerName || null };
}

export function matchCbe(r: CbeReceipt, expectedRef: string | null, input: MatchInput): MatchResult {
  const { accounts } = input;
  if (!accounts.cbeAccount) return { ok: false, reason: "This café doesn't take CBE transfers." };
  if (expectedRef && r.reference !== expectedRef.toUpperCase()) {
    return { ok: false, reason: "That transaction number doesn't match CBE's receipt." };
  }
  if (!r.receiverAccount || !cbeAccountMatches(r.receiverAccount, accounts.cbeAccount)) {
    return { ok: false, reason: "This payment didn't go to the café's CBE account." };
  }
  if (!nameMatches(r.receiver, accounts.cbeName)) {
    return { ok: false, reason: "This payment didn't go to the café's CBE account." };
  }
  if (r.amount === null) return { ok: false, reason: "We couldn't read the amount on the receipt." };
  if (r.amount + 0.005 < input.totalBirr) {
    return { ok: false, reason: `The receipt is for ${money(r.amount)}, but the order is ${money(input.totalBirr)}.` };
  }
  const dates = r.dateText ? cbeDateCandidates(r.dateText) : [];
  if (dates.length === 0) return { ok: false, reason: "We couldn't read the date on the receipt." };
  const paidAt = dates.find((d) => inWindow(d, input));
  if (!paidAt) return { ok: false, reason: "This receipt is from before you placed this order." };
  return { ok: true, reference: r.reference, amount: r.amount, paidAt: paidAt.toISOString(), payer: r.payer };
}
