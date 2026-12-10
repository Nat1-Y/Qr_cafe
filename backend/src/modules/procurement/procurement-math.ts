// Pure helpers for Buying: money, VAT, document codes and which step may
// follow which. No database here, so it is easy to test.

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const round3 = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
export const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

// ── document codes ────────────────────────────────────────────────────────

export type DocType = "request" | "order" | "receipt" | "invoice" | "payment" | "return" | "supplier";

export const DOC_PREFIX: Record<Exclude<DocType, "supplier">, string> = {
  request: "PR",
  order: "PO",
  receipt: "GR",
  invoice: "BILL",
  payment: "PAY",
  return: "RET",
};

/** "PR-0007" */
export function docCode(type: Exclude<DocType, "supplier">, number: number) {
  return `${DOC_PREFIX[type]}-${String(number).padStart(4, "0")}`;
}

// ── VAT and totals ────────────────────────────────────────────────────────

export type VatMode = { prices_include_vat: boolean; vat_percent: number };

/** Price of one unit with VAT inside. */
export function grossPrice(price: number, vat: VatMode) {
  return vat.prices_include_vat || !vat.vat_percent ? price : price * (1 + vat.vat_percent / 100);
}

/** Split an amount of lines (as typed) into before-VAT, VAT and total. */
export function totalsOf(linesSum: number, vat: VatMode) {
  const p = Math.max(0, vat.vat_percent) / 100;
  if (!p) return { subtotal: round2(linesSum), vat: 0, total: round2(linesSum) };
  if (vat.prices_include_vat) {
    const total = round2(linesSum);
    const subtotal = round2(total / (1 + p));
    return { subtotal, vat: round2(total - subtotal), total };
  }
  const subtotal = round2(linesSum);
  const v = round2(subtotal * p);
  return { subtotal, vat: v, total: round2(subtotal + v) };
}

/** The same split, starting from a total with VAT inside (a supplier's bill). */
export function splitTotal(total: number, vatPercent: number) {
  const p = Math.max(0, vatPercent) / 100;
  if (!p) return { subtotal: round2(total), vat: 0, total: round2(total) };
  const subtotal = round2(total / (1 + p));
  return { subtotal, vat: round2(total - subtotal), total: round2(total) };
}

/** Store (base) units for an amount written in a line's unit. */
export function toBaseUnits(qty: number, piecesPerUnit: number) {
  return Math.round(qty * Math.max(1, piecesPerUnit || 1));
}

// ── steps ─────────────────────────────────────────────────────────────────

export type RequestStatus = "draft" | "waiting" | "sent_back" | "approved" | "rejected" | "ordered" | "cancelled";
export type OrderStatus =
  | "draft"
  | "waiting"
  | "sent_back"
  | "rejected"
  | "approved"
  | "ordered"
  | "partly_received"
  | "received"
  | "closed"
  | "cancelled";
export type ReturnStatus = "waiting" | "sent_back" | "approved" | "rejected" | "cancelled";

/** The three answers an approver can give. */
export type Decision = "approve" | "send_back" | "reject";

export function cleanDecision(v: unknown): Decision | null {
  return v === "approve" || v === "send_back" || v === "reject" ? v : null;
}

/** The person who asked may change it and send it (again). */
export const canEditRequest = (s: string) => s === "draft" || s === "sent_back";
export const canEditOrder = (s: string) => s === "draft" || s === "sent_back";
export const canEditReturn = (s: string) => s === "sent_back";

/** Goods can be counted in. */
export const canReceive = (s: string) => s === "approved" || s === "ordered" || s === "partly_received";

/** A bill can be written for what came in. */
export const canInvoice = (s: string) => s === "partly_received" || s === "received" || s === "closed";

/** After a decision: the new status of a request / order / return. */
export function afterDecision(decision: Decision): "approved" | "sent_back" | "rejected" {
  return decision === "approve" ? "approved" : decision === "send_back" ? "sent_back" : "rejected";
}

/**
 * Does a buy order need someone to approve it?
 * `limit` = the owner's setting: orders up to this total go through by
 * themselves; 0 or empty = every order needs approval.
 */
export function orderNeedsApproval(total: number, limit: number | null, senderCanApprove: boolean) {
  if (senderCanApprove) return false;
  if (!limit || limit <= 0) return true;
  return total > limit;
}

/** After counting goods in: what is the order now? */
export function statusAfterReceiving(lines: { quantity: number; received: number; rejected: number }[]) {
  const allDone = lines.every((l) => round3(l.received + l.rejected) >= round3(l.quantity));
  const anyIn = lines.some((l) => l.received > 0 || l.rejected > 0);
  if (allDone) return "received" as const;
  return anyIn ? ("partly_received" as const) : ("ordered" as const);
}

// ── what we owe a supplier ────────────────────────────────────────────────

export type Bill = { id: string; total: number; invoice_date: string; due_date: string | null };

/**
 * Pay the oldest bills first. Returns how much of each bill is still open
 * after the money paid (payments + returns) is used up.
 */
export function openBills<T extends Bill>(bills: T[], paidAndReturned: number) {
  let left = Math.max(0, paidAndReturned);
  const sorted = [...bills].sort((a, b) => a.invoice_date.localeCompare(b.invoice_date) || a.id.localeCompare(b.id));
  return sorted.map((b) => {
    const used = Math.min(left, b.total);
    left = round2(left - used);
    const open = round2(b.total - used);
    return { ...b, paid: round2(used), open };
  });
}

/** "YYYY-MM-DD" plus `days`. */
export function addDays(day: string, days: number) {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (both "YYYY-MM-DD"). */
export function daysBetween(from: string, to: string) {
  const a = Date.parse(from + "T00:00:00Z");
  const b = Date.parse(to + "T00:00:00Z");
  return Math.round((b - a) / 86_400_000);
}
