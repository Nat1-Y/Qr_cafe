// Receipt lookups through check.et (https://check.et, API docs: https://docs.check.et).
//
// telebirr's and the banks' receipt sites often refuse servers outside
// Ethiopia, so a backend hosted abroad can't fetch receipts itself. check.et
// does the fetching for us. It ONLY replaces the fetching: what comes back is
// turned into the same receipt shapes the direct lookups give, and every rule
// stays ours (match.ts: right account and name, full amount, completed, date
// window; receipt_checks / transfer_receipts: used only once).
//
// Turned on with CHECK_ET_API_KEY. CHECK_ET_BANKS picks the banks that go
// through check.et (default "telebirr,cbe"; also "boa", "awash"). Dashen keeps
// its direct lookup: our Dashen rule needs the receiving bank's name, which
// check.et doesn't return.
//
// check.et refuses a receipt it has already verified (409 "duplicate"), and
// our app looks the same receipt up more than once (a waiter's Verify then
// Send, a retry). Its 409 still carries the receipt, so it counts as found;
// whether the receipt was already used is decided by our own database.
import { Logger } from "@nestjs/common";
import { ReceiptServiceDown } from "./http";
import type { TelebirrReceipt } from "./telebirr";
import type { CbeInput, CbeReceipt } from "./cbe";
import type { BoaInput, BoaReceipt } from "./boa";
import type { AwashReceipt } from "./awash";
import type { TransferMethod } from "./match";

const logger = new Logger("CheckEt");

const DEFAULT_BASE = "https://api.check.et/api/v1";
const DEFAULT_BANKS: TransferMethod[] = ["telebirr", "cbe"];
const SUPPORTED: TransferMethod[] = ["telebirr", "cbe", "boa", "awash"];

/** What check.et says the bank's receipt shows (`data.receipt`). */
export interface CheckEtReceipt {
  status?: string | null;
  transaction_type?: string | null;
  amount?: number | string | null;
  currency?: string | null;
  /** ISO 8601, Addis Ababa time (+03:00). */
  transaction_date?: string | null;
  payer_name?: string | null;
  payer_account?: string | null;
  receiver_name?: string | null;
  receiver_account?: string | null;
  description?: string | null;
}

export interface CheckEtFound {
  reference: string;
  receipt: CheckEtReceipt;
  /** check.et's own completed check: "pass", "fail" or "unknown". */
  statusCheck: string | null;
}

function apiKey(): string {
  return String(process.env.CHECK_ET_API_KEY ?? "").trim();
}

/** Does this bank's lookup go through check.et? */
export function useCheckEt(method: TransferMethod): boolean {
  if (!apiKey()) return false;
  const raw = String(process.env.CHECK_ET_BANKS ?? "").trim();
  const banks = raw
    ? raw
        .split(",")
        .map((b) => b.trim().toLowerCase())
        .filter((b): b is TransferMethod => (SUPPORTED as string[]).includes(b))
    : DEFAULT_BANKS;
  return banks.includes(method);
}

/** One line in the server log at start-up: are receipt checks going through check.et? */
export function logCheckEtSetup(): void {
  const via = SUPPORTED.filter((m) => useCheckEt(m));
  if (via.length) logger.log(`Receipt checks through check.et: ${via.join(", ")}`);
  else logger.log("Receipt checks ask the banks directly (CHECK_ET_API_KEY is not set)");
}

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * One lookup. The found receipt, or null when check.et (or the bank behind
 * it) says there is no such payment. Throws ReceiptServiceDown when check.et
 * or the bank can't be reached, or check.et refuses our key.
 */
export async function checkEtLookup(body: Record<string, unknown>): Promise<CheckEtFound | null> {
  const base = (String(process.env.CHECK_ET_API_URL ?? "").trim() || DEFAULT_BASE).replace(/\/+$/, "");
  let res: Response;
  try {
    res = await fetch(`${base}/verify`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey()}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45_000),
    });
  } catch (err) {
    throw new ReceiptServiceDown(`check.et didn't answer: ${(err as Error)?.message}`);
  }

  let json: Record<string, unknown> = {};
  try {
    json = (await res.json()) as Record<string, unknown>;
  } catch {
    // not JSON
  }
  const code = str(json.code);
  const data = (json.data ?? null) as Record<string, unknown> | null;
  const receipt = ((data?.receipt ?? null) as CheckEtReceipt | null) ?? null;
  const checks = (json.checks ?? null) as { status?: unknown } | null;

  // A receipt came back (verified, already verified, or a failed check of
  // check.et's own): our rules decide what it means.
  if (receipt && (res.status === 200 || res.status === 409 || res.status === 422)) {
    const reference = str(data?.transaction_number) ?? "";
    return { reference, receipt, statusCheck: str(checks?.status) };
  }
  if (res.status === 404 || code === "not_found") return null;
  // The reference doesn't fit, or the account given finds nothing there.
  if (res.status === 400 || code === "account_mismatch" || code === "unreadable_image") return null;
  if (res.status === 401 || res.status === 403) {
    logger.error(`check.et refused our API key (${res.status} ${code ?? ""}): check CHECK_ET_API_KEY.`);
    throw new ReceiptServiceDown(`check.et refused the API key (${res.status})`);
  }
  if (res.status === 422 && !code) {
    logger.warn(`check.et said the request was invalid: ${JSON.stringify(json.errors ?? json.message ?? "").slice(0, 300)}`);
    return null;
  }
  // 429, 502 invalid_provider_response, 503 provider_unavailable, 5xx.
  throw new ReceiptServiceDown(`check.et answered ${res.status} ${code ?? ""}`.trim());
}

const amountOf = (r: CheckEtReceipt): number | null => {
  const n = typeof r.amount === "number" ? r.amount : Number.parseFloat(String(r.amount ?? "").replace(/[^\d.]/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** check.et's own "completed" check, else the bank's status text. */
const isCompleted = (f: CheckEtFound): boolean =>
  f.statusCheck === "pass" || (f.statusCheck !== "fail" && /complet|success/i.test(f.receipt.status ?? ""));

/** "2026-12-10T13:05:10+03:00" → "10-12-2026 13:05:10", the form telebirr's page shows (Addis Ababa time). */
export function telebirrDateFromIso(iso: string | null | undefined): string {
  const s = String(iso ?? "").trim();
  const local = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!local) return "";
  if (/(\+03:?00)$/.test(s) || !/(Z|[+-]\d{2}:?\d{2})$/.test(s)) {
    return `${local[3]}-${local[2]}-${local[1]} ${local[4]}:${local[5]}:${local[6] ?? "00"}`;
  }
  // Another zone: convert to Addis Ababa time.
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return "";
  const eat = new Date(d.getTime() + 3 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(eat.getUTCDate())}-${p(eat.getUTCMonth() + 1)}-${eat.getUTCFullYear()} ${p(eat.getUTCHours())}:${p(eat.getUTCMinutes())}:${p(eat.getUTCSeconds())}`;
}

export async function telebirrViaCheckEt(reference: string): Promise<TelebirrReceipt | null> {
  const f = await checkEtLookup({ bank: "telebirr", transaction_number: reference });
  if (!f) return null;
  const r = f.receipt;
  return {
    payerName: r.payer_name ?? "",
    payerTelebirrNo: r.payer_account ?? "",
    creditedPartyName: r.receiver_name ?? "",
    creditedPartyAccountNo: r.receiver_account ?? "",
    // Our rule wants the word "Completed" for a finished payment.
    transactionStatus: isCompleted(f) ? "Completed" : r.status || "Not completed",
    receiptNo: (f.reference || reference).toUpperCase(),
    paymentDate: telebirrDateFromIso(r.transaction_date),
    settledAmount: amountOf(r) === null ? "" : `${amountOf(r)} Birr`,
    totalPaidAmount: "",
    // check.et doesn't say when the money went to a bank account: such a
    // payment is then checked as a telebirr number, and refused when it
    // doesn't match one (never accepted by mistake).
    bankName: "",
  };
}

export async function cbeViaCheckEt(input: CbeInput, cafeAccount: string): Promise<CbeReceipt | null> {
  const body =
    input.kind === "new"
      ? { bank: "cbe", receipt_url: `https://mbreciept.cbe.com.et/${input.token}` }
      : { bank: "cbe", transaction_number: input.reference, account_number: cafeAccount.replace(/\D/g, "") };
  if (input.kind === "legacy" && !body.account_number) return null;
  const f = await checkEtLookup(body);
  if (!f || !isCompleted(f)) return null;
  const r = f.receipt;
  return {
    payer: r.payer_name ?? null,
    payerAccount: r.payer_account ?? null,
    receiver: r.receiver_name ?? null,
    receiverAccount: r.receiver_account ?? null,
    amount: amountOf(r),
    dateText: r.transaction_date ?? null,
    reference: (f.reference || (input.kind === "legacy" ? input.reference : "")).toUpperCase(),
    reason: r.description ?? null,
  };
}

export async function boaViaCheckEt(input: BoaInput, cafeAccount: string): Promise<BoaReceipt | null> {
  // BOA looks receipts up with the payer's last 5 digits, or the café's own
  // account for a transfer from another bank.
  const account = input.suffix ?? cafeAccount.replace(/\D/g, "");
  if (!account) return null;
  const f = await checkEtLookup({ bank: "boa", transaction_number: input.reference, account_number: account });
  if (!f || !isCompleted(f)) return null;
  const r = f.receipt;
  return {
    payer: r.payer_name ?? null,
    payerAccount: r.payer_account ?? null,
    receiver: r.receiver_name ?? null,
    receiverAccount: r.receiver_account ?? null,
    amount: amountOf(r),
    dateText: r.transaction_date ?? null,
    reference: (f.reference || input.reference).toUpperCase(),
    reason: r.description ?? null,
  };
}

export async function awashViaCheckEt(link: string): Promise<AwashReceipt | null> {
  const f = await checkEtLookup({ bank: "awash", receipt_url: link });
  // No transaction ID: nothing to check "used only once" against, so not found.
  if (!f || !f.reference) return null;
  const r = f.receipt;
  return {
    successful: isCompleted(f),
    transactionType: r.transaction_type ?? null,
    payer: r.payer_name ?? null,
    payerAccount: r.payer_account ?? null,
    receiver: r.receiver_name ?? null,
    receiverAccount: r.receiver_account ?? null,
    amount: amountOf(r),
    dateText: r.transaction_date ?? null,
    reference: f.reference,
    reason: r.description ?? null,
  };
}
