import { BadRequestException, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { receiptChecks } from "../../db/tables/receipt-checks.table";
import { transferReceipts } from "../../db/tables/transfer-receipts.table";
import { users } from "../../db/tables/users.table";
import { systemSettings } from "../../db/tables/system-settings.table";
import { WAITER_RECEIPTS_SETTING_KEY } from "../settings/settings.service";
import { getTenant, tenantInsert } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { resolveBranchTimezone, todayInZone, zonedDayBoundaryToUtc } from "../../common/time/branch-timezone";
import { ReceiptServiceDown } from "../payment/transfer/http";
import { lookupReceipt, METHOD_NAME } from "../payment/transfer/check";
import {
  accountsForMethod,
  cbeAccountMatches,
  maskedAccountMatches,
  nameMatches,
  parseBirr,
  telebirrAccountMatches,
  TRANSFER_METHODS,
  type TransferAccounts,
  type TransferMethod,
} from "../payment/transfer/match";
import {
  accountsFromStored,
  applyTransferAccountBody,
  mergeTransferAccounts,
  readTransferAccounts,
  receiptAccepted,
} from "../payment/transfer/transfer-accounts";

/** Receipts older than this are refused, for the owner and for a waiter sending one. */
export const RECEIPT_MAX_AGE_MS = 24 * 60 * 60_000;
const STALE_REASON = "This receipt is more than 24 hours old.";
const ALREADY_SENT = "This receipt was already sent.";

const WAITER_ROLES = ["cafe_waiter", "waiter"];

const WAITER_META_KEY = "transfer_accounts";

export type ReceiptCheckResult =
  | {
      status: "valid";
      method: TransferMethod;
      reference: string;
      amount: number;
      paid_at: string;
      payer: string | null;
    }
  | {
      status: "duplicate";
      method: TransferMethod;
      reference: string;
      reason: string;
      amount: number | null;
      paid_at: string | null;
      /** When it was first found good (null: it paid a guest's QR order). */
      first_checked_at: string | null;
      first_file_name: string | null;
    }
  | {
      status: "failed";
      method: TransferMethod | null;
      reference: string | null;
      reason: string;
      /** The bank couldn't be reached: trying again later may work. */
      retry: boolean;
      /** What the bank's receipt said, when it could be read. */
      amount: number | null;
    };

/** Thrown from the duplicate check to stop before (or right after) the bank is asked. */
class AlreadyChecked extends Error {
  constructor(readonly result: Extract<ReceiptCheckResult, { status: "duplicate" }>) {
    super(result.reason);
  }
}

/**
 * Bulk receipt check: drop many transfer screenshots at once; the browser
 * reads each one's QR code and sends its bank and reference here, one at a
 * time. Each is looked up with the bank like a guest's (see
 * TransferCheckoutService), but with no order to match:
 *
 * 1. valid: the bank has it, completed, paid into an accepted account;
 * 2. not a duplicate: never checked before by this business, and never used to
 *    pay a guest's QR order (the same transaction twice in one batch is caught
 *    here too, by the unique index);
 * 3. paid in the last 24 hours.
 *
 * The owner and a waiter both match the café's accounts. A good waiter
 * receipt is then sent to the owner. Good receipts are kept (receipt_checks);
 * failed ones are not, so they can be tried again.
 */
@Injectable()
export class ReceiptChecksService {
  private readonly logger = new Logger(ReceiptChecksService.name);

  private role() {
    return getTenant()?.role ?? null;
  }

  private isWaiter() {
    const role = this.role();
    return role === "cafe_waiter" || role === "waiter";
  }

  private assertCanCheck() {
    if (isAllAccessRole(this.role()) || this.isWaiter()) return;
    throw new ForbiddenException("Only the owner or a waiter can check receipts.");
  }

  private waiterId(): string {
    const t = getTenant();
    if (!this.isWaiter() || !t?.signedIn || !t.userId) {
      throw new ForbiddenException("Only a waiter can save their own bank accounts.");
    }
    return t.userId;
  }

  private signedWaiter(): string {
    const t = getTenant();
    if (!this.isWaiter() || !t?.signedIn || !t.userId) {
      throw new UnauthorizedException("Please sign in again.");
    }
    return t.userId;
  }

  /**
   * Waiters only take part when the owner turned on "Waiters send bank
   * receipts" for this branch (Settings › Order rules). The owner's own checks
   * never depend on it.
   */
  private async assertWaiterReceiptsOn(): Promise<void> {
    const { branch_id } = tenantInsert();
    const [row] = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(and(eq(systemSettings.branch_id, branch_id), eq(systemSettings.key, WAITER_RECEIPTS_SETTING_KEY)))
      .limit(1);
    if (row?.value !== "true") throw new ForbiddenException("Receipts are turned off. Ask the owner.");
  }

  /** The signed-in waiter's own accounts (never the café's). */
  async myAccounts(): Promise<TransferAccounts> {
    const userId = this.waiterId();
    await this.assertWaiterReceiptsOn();
    return this.readWaiterAccounts(userId);
  }

  async saveMyAccounts(body: Record<string, unknown> | null): Promise<TransferAccounts> {
    const userId = this.waiterId();
    await this.assertWaiterReceiptsOn();
    const { branch_id } = tenantInsert();
    const [row] = await db
      .select({ meta: users.meta })
      .from(users)
      .where(and(eq(users.id, userId), eq(users.branch_id, branch_id)))
      .limit(1);
    if (!row) throw new UnauthorizedException("Please sign in again.");
    const meta = { ...((row.meta as Record<string, unknown>) ?? {}) };
    const next = applyTransferAccountBody(accountsFromStored(meta[WAITER_META_KEY]), body ?? {});
    meta[WAITER_META_KEY] = next;
    await db.update(users).set({ meta, updated_at: new Date() }).where(and(eq(users.id, userId), eq(users.branch_id, branch_id)));
    return next;
  }

  async check(body: { method?: unknown; reference?: unknown; file_name?: unknown } | null): Promise<ReceiptCheckResult> {
    this.assertCanCheck();
    if (this.isWaiter()) await this.assertWaiterReceiptsOn();
    return this.runCheck(body, "send");
  }

  /** Waiter verify only: real payment to the waiter's account or the café. Nothing is saved or sent. */
  async verify(body: { method?: unknown; reference?: unknown; file_name?: unknown } | null): Promise<ReceiptCheckResult> {
    if (!this.isWaiter()) throw new ForbiddenException("Only a waiter can verify a receipt here.");
    await this.assertWaiterReceiptsOn();
    return this.runCheck(body, "verify");
  }

  private async runCheck(
    body: { method?: unknown; reference?: unknown; file_name?: unknown } | null,
    mode: "send" | "verify",
  ): Promise<ReceiptCheckResult> {
    const { business_id, branch_id } = tenantInsert();
    const method = TRANSFER_METHODS.find((m) => m === body?.method) ?? null;
    if (!method) throw new BadRequestException("Choose the bank of this receipt.");
    const typed = String(body?.reference ?? "").trim();
    if (!typed) throw new BadRequestException("Enter the transaction number from the receipt.");
    if (typed.length > 300) throw new BadRequestException("That transaction number is too long.");
    const fileName = typeof body?.file_name === "string" ? body.file_name.trim().slice(0, 200) || null : null;

    const failed = (
      reason: string,
      reference: string | null = null,
      retry = false,
      amount: number | null = null,
    ): ReceiptCheckResult => ({
      status: "failed",
      method,
      reference,
      reason: mode === "verify" ? verifyReason(reason) : reason,
      retry,
      amount,
    });

    const waiter = this.isWaiter();
    if (waiter && !getTenant()?.userId) throw new UnauthorizedException("Please sign in again.");
    const cafe = await readTransferAccounts(branch_id);
    const accounts =
      mode === "verify" ? mergeTransferAccounts(cafe, await this.readWaiterAccounts(getTenant()!.userId!)) : cafe;
    if (!receiptAccepted(accounts, method)) {
      return failed(
        mode === "verify"
          ? `Add your ${METHOD_NAME[method]} account, or ask the owner to add the café account.`
          : waiter
            ? `The café has no account that takes ${METHOD_NAME[method]} receipts.`
            : `Your café has no account that takes ${METHOD_NAME[method]} receipts. Add it in Settings › QR ordering.`,
      );
    }

    const now = new Date();
    const since = new Date(now.getTime() - RECEIPT_MAX_AGE_MS);
    const staleReason = STALE_REASON;

    let lookup: Awaited<ReturnType<typeof lookupReceipt>> | null = null;
    try {
      lookup = await lookupReceipt(
        method,
        typed,
        { totalBirr: 0, accounts, startedAt: since, now, staleReason },
        mode === "send" ? (reference) => this.assertNotSeen(business_id, method, reference) : async () => {},
      );
    } catch (err) {
      if (err instanceof AlreadyChecked) return waiter ? failed(ALREADY_SENT, err.result.reference, false, err.result.amount) : err.result;
      if (err instanceof BadRequestException) return failed(err.message);
      if (err instanceof ReceiptServiceDown) {
        this.logger.warn(`Receipt check (${method}): ${err.message}`);
        return failed(`We couldn't reach ${METHOD_NAME[method]}. Try again in a minute.`, null, true);
      }
      throw err;
    }
    if (!lookup) return failed("This receipt couldn't be checked.");
    const { result, receipt } = lookup;
    if (!result.ok) return failed(result.reason, null, false, amountOnReceipt(receipt));
    // The matcher allows a few minutes for clocks; the age rule is strict.
    if (new Date(result.paidAt).getTime() < since.getTime()) return failed(staleReason, result.reference, false, result.amount);

    if (mode === "verify") {
      return {
        status: "valid",
        method,
        reference: result.reference,
        amount: result.amount,
        paid_at: result.paidAt,
        payer: result.payer,
      };
    }

    const [saved] = await db
      .insert(receiptChecks)
      .values({
        business_id,
        branch_id,
        method,
        reference: result.reference,
        amount: result.amount.toFixed(2),
        paid_at: new Date(result.paidAt),
        payer: result.payer?.slice(0, 200) ?? null,
        file_name: fileName,
        receipt: { ...(receipt as object), checked: result },
        checked_by: getTenant()?.userId ?? null,
      })
      .onConflictDoNothing()
      .returning({ id: receiptChecks.id });
    if (!saved) {
      // Checked a moment ago (the same receipt twice in one batch).
      try {
        await this.assertNotSeen(business_id, method, result.reference);
      } catch (err) {
        if (err instanceof AlreadyChecked) return waiter ? failed(ALREADY_SENT, err.result.reference, false, err.result.amount) : err.result;
        throw err;
      }
    }
    return {
      status: "valid",
      method,
      reference: result.reference,
      amount: result.amount,
      paid_at: result.paidAt,
      payer: result.payer,
    };
  }

  /** Owner: waiters in this branch, for the Waiters tab. */
  async listWaiters(): Promise<Array<{ id: string; name: string }>> {
    this.assertOwner();
    const { branch_id } = tenantInsert();
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        first_name: users.first_name,
        last_name: users.last_name,
        username: users.username,
      })
      .from(users)
      .where(and(eq(users.branch_id, branch_id), inArray(users.role, WAITER_ROLES), eq(users.is_active, true)));
    return rows
      .map((u) => ({
        id: u.id,
        name: [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.name || u.username || "Waiter",
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Owner: each waiter's cash to collect and verified receipts sent, for a date range. */
  async listWaiterMoney(fromRaw: string, toRaw: string) {
    this.assertOwner();
    const { from, to } = checkedRange(fromRaw, toRaw);
    const waiters = await this.listWaiters();
    const rows = await Promise.all(waiters.map((w) => this.waiterSummary(w.id, from, to)));
    const all = await this.waiterSummary("all", from, to);
    return {
      waiters: rows.map((r) => ({
        id: r.waiter.id,
        name: r.waiter.name,
        cash: r.cash ?? 0,
        sent: r.sent ?? 0,
        left: r.left ?? 0,
      })),
      all: {
        id: "all",
        name: "All waiters",
        cash: all.cash ?? 0,
        sent: all.sent ?? 0,
        left: all.left ?? 0,
        accounts: all.accounts ?? [],
      },
    };
  }

  /**
   * Owner night check for one waiter, or for every waiter when waiterId is "all":
   * money to get from the waiter's orders, receipts sent, what is still left,
   * and which café account the money went to. Days: before yesterday, yesterday,
   * today, and those three together. With from/to, the same totals for that date range.
   */
  async waiterSummary(waiterId: string, fromRaw?: string, toRaw?: string) {
    this.assertOwner();
    return this.summaryFor(waiterId, fromRaw, toRaw);
  }

  /** The signed-in waiter's own money for today: same totals the owner sees. */
  async myMoney() {
    const waiterId = this.signedWaiter();
    await this.assertWaiterReceiptsOn();
    const { branch_id } = tenantInsert();
    const tz = await resolveBranchTimezone(branch_id);
    const today = todayInZone(tz);
    const summary = await this.summaryFor(waiterId, today, today);
    return { cash: summary.cash ?? 0, sent: summary.sent ?? 0, left: summary.left ?? 0 };
  }

  private async summaryFor(waiterId: string, fromRaw?: string, toRaw?: string) {
    const { branch_id } = tenantInsert();
    const all = waiterId === "all";
    let waiterName = "All waiters";
    if (!all) {
      const [waiter] = await db
        .select({
          id: users.id,
          name: users.name,
          first_name: users.first_name,
          last_name: users.last_name,
          username: users.username,
          role: users.role,
        })
        .from(users)
        .where(and(eq(users.id, waiterId), eq(users.branch_id, branch_id)))
        .limit(1);
      if (!waiter || !WAITER_ROLES.includes(waiter.role)) throw new BadRequestException("Choose a waiter.");
      waiterName =
        [waiter.first_name, waiter.last_name].filter(Boolean).join(" ").trim() || waiter.name || waiter.username || "Waiter";
    }

    const tz = await resolveBranchTimezone(branch_id);
    const today = todayInZone(tz);
    const yesterday = shiftDay(today, -1);
    const before = shiftDay(today, -2);
    const range = fromRaw && toRaw ? checkedRange(fromRaw, toRaw) : null;
    const startDay = range?.from ?? before;
    const endDay = range?.to ?? today;
    const maps = await this.loadDayMaps(branch_id, waiterId, startDay, endDay, tz);
    const period = (key: string, label: string, date: string | null, days: string[]) =>
      this.periodFrom(maps, key, label, date, days);
    if (range) {
      const days = daysBetween(range.from, range.to);
      const one = period("range", range.from === range.to ? range.from : `${range.from} to ${range.to}`, range.from === range.to ? range.from : null, days);
      return {
        waiter: { id: all ? "all" : waiterId, name: waiterName },
        cash: one.cash,
        sent: one.sent,
        left: one.left,
        accounts: one.accounts,
        periods: [one],
      };
    }
    const parts = [
      period("before_yesterday", "Before yesterday", before, [before]),
      period("yesterday", "Yesterday", yesterday, [yesterday]),
      period("today", "Today", today, [today]),
    ];
    return {
      waiter: { id: all ? "all" : waiterId, name: waiterName },
      periods: [...parts, period("total", "Total", null, [before, yesterday, today])],
    };
  }

  /**
   * Each calendar day on its own, newest first. `allTime` covers every day
   * this branch has recorded. A date range still lists the days separately.
   */
  async incomeHistory(waiterId: string, fromRaw?: string, toRaw?: string, allTime = false) {
    this.assertOwner();
    const { branch_id } = tenantInsert();
    const tz = await resolveBranchTimezone(branch_id);
    const today = todayInZone(tz);
    const range = allTime ? { from: "2000-01-01", to: today } : checkedRange(fromRaw ?? today, toRaw ?? fromRaw ?? today);
    const who = await this.waiterIdentity(branch_id, waiterId);
    const maps = await this.loadDayMaps(branch_id, waiterId, range.from, range.to, tz);
    const days = [...new Set([...maps.cashBy.keys(), ...maps.sentBy.keys()])]
      .filter((day) => day >= range.from && day <= range.to)
      .filter((day) => (maps.cashBy.get(day) ?? 0) > 0 || (maps.sentBy.get(day) ?? 0) > 0)
      .sort((a, b) => (a < b ? 1 : -1))
      .map((day) => this.periodFrom(maps, day, day, day, [day]));
    const total = this.periodFrom(
      maps,
      "total",
      "Total",
      null,
      days.map((d) => d.key),
    );
    return { waiter: who, days, total: { cash: total.cash, sent: total.sent, left: total.left, accounts: total.accounts } };
  }

  private async waiterIdentity(branchId: string, waiterId: string) {
    if (waiterId === "all") return { id: "all", name: "All waiters" };
    const [waiter] = await db
      .select({
        id: users.id,
        name: users.name,
        first_name: users.first_name,
        last_name: users.last_name,
        username: users.username,
        role: users.role,
      })
      .from(users)
      .where(and(eq(users.id, waiterId), eq(users.branch_id, branchId)))
      .limit(1);
    if (!waiter || !WAITER_ROLES.includes(waiter.role)) throw new BadRequestException("Choose a waiter.");
    return {
      id: waiter.id,
      name: [waiter.first_name, waiter.last_name].filter(Boolean).join(" ").trim() || waiter.name || waiter.username || "Waiter",
    };
  }

  /** Orders and verified receipts, grouped by the branch's calendar day. */
  private async loadDayMaps(branchId: string, waiterId: string, startDay: string, endDay: string, tz: string) {
    const all = waiterId === "all";
    const start = zonedDayBoundaryToUtc(startDay, tz, false);
    const end = zonedDayBoundaryToUtc(endDay, tz, true);
    const zone = tz.replace(/'/g, "");
    const cafe = await readTransferAccounts(branchId);
    const cashWho = all
      ? sql`and coalesce(o.waiter_id, o.employee_id) in (
            select id from users
             where branch_id = ${branchId}
               and role in ('cafe_waiter', 'waiter')
               and is_active = true)`
      : sql`and coalesce(o.waiter_id, o.employee_id) = ${waiterId}`;
    const sentWho = all
      ? sql`and checked_by in (
            select id from users
             where branch_id = ${branchId}
               and role in ('cafe_waiter', 'waiter')
               and is_active = true)`
      : sql`and checked_by = ${waiterId}`;

    // Money to get is the waiter's order totals, paid or still open. Cashier
    // settlement can lag the night check, and a transfer the waiter later
    // sends is already in "verified sent".
    const cashRows = rowsOf<{ day: string; cash: unknown }>(
      await db.execute(sql`
        select to_char((o.created_at at time zone 'UTC') at time zone ${zone}, 'YYYY-MM-DD') as day,
               coalesce(sum(coalesce(o.total_amount, 0)), 0) as cash
          from orders o
         where o.branch_id = ${branchId}
           and o.status <> 'cancelled'
           ${cashWho}
           and o.created_at >= ${start}
           and o.created_at <= ${end}
         group by 1`),
    );
    const sentRows = rowsOf<{ day: string; amount: unknown; method: string; receipt: unknown }>(
      await db.execute(sql`
        select to_char(created_at at time zone ${zone}, 'YYYY-MM-DD') as day,
               amount, method, receipt
          from receipt_checks
         where branch_id = ${branchId}
           ${sentWho}
           and created_at >= ${start}
           and created_at <= ${end}`),
    );
    const cashBy = new Map(cashRows.map((r) => [r.day, round2(Number(r.cash) || 0)]));
    const sentBy = new Map<string, number>();
    const accountsBy = new Map<string, Map<string, AccountTotal>>();
    for (const row of sentRows) {
      const amount = round2(Number(row.amount) || 0);
      sentBy.set(row.day, round2((sentBy.get(row.day) ?? 0) + amount));
      const hit = cafeAccountForReceipt(cafe, row.method, row.receipt);
      const key = hit ? `${hit.method}:${hit.account}` : `${row.method}:`;
      const dayMap = accountsBy.get(row.day) ?? new Map<string, AccountTotal>();
      const prev = dayMap.get(key);
      dayMap.set(key, {
        method: hit?.method ?? row.method,
        account: hit?.account ?? "",
        name: hit?.name ?? "",
        label: "",
        amount: round2((prev?.amount ?? 0) + amount),
      });
      accountsBy.set(row.day, dayMap);
    }
    return { cashBy, sentBy, accountsBy };
  }

  private periodFrom(
    maps: {
      cashBy: Map<string, number>;
      sentBy: Map<string, number>;
      accountsBy: Map<string, Map<string, AccountTotal>>;
    },
    key: string,
    label: string,
    date: string | null,
    days: string[],
  ) {
    const cash = round2(days.reduce((s, d) => s + (maps.cashBy.get(d) ?? 0), 0));
    const sent = round2(days.reduce((s, d) => s + (maps.sentBy.get(d) ?? 0), 0));
    const merged = new Map<string, AccountTotal>();
    for (const day of days) {
      for (const [accountKey, row] of maps.accountsBy.get(day) ?? []) {
        const prev = merged.get(accountKey);
        merged.set(accountKey, { ...row, amount: round2((prev?.amount ?? 0) + row.amount) });
      }
    }
    return {
      key,
      label,
      date,
      cash,
      sent,
      left: round2(Math.max(0, cash - sent)),
      accounts: labelAccounts([...merged.values()].filter((a) => a.amount > 0)),
    };
  }

  private assertOwner() {
    if (!isAllAccessRole(this.role())) throw new ForbiddenException("Only the owner can see waiter receipts.");
  }

  private async readWaiterAccounts(userId: string): Promise<TransferAccounts> {
    const [row] = await db.select({ meta: users.meta }).from(users).where(eq(users.id, userId)).limit(1);
    const meta = (row?.meta ?? {}) as Record<string, unknown>;
    return accountsFromStored(meta[WAITER_META_KEY]);
  }

  private async assertNotSeen(businessId: string, method: TransferMethod, reference: string): Promise<void> {
    const [checked] = await db
      .select()
      .from(receiptChecks)
      .where(and(eq(receiptChecks.business_id, businessId), eq(receiptChecks.method, method), eq(receiptChecks.reference, reference)))
      .limit(1);
    if (checked) {
      throw new AlreadyChecked({
        status: "duplicate",
        method,
        reference,
        reason: "This receipt was already checked.",
        amount: Number(checked.amount),
        paid_at: checked.paid_at.toISOString(),
        first_checked_at: checked.created_at.toISOString(),
        first_file_name: checked.file_name,
      });
    }
    const [paidOrder] = await db
      .select({ receipt: transferReceipts.receipt, verified_at: transferReceipts.verified_at })
      .from(transferReceipts)
      .where(
        and(
          eq(transferReceipts.business_id, businessId),
          eq(transferReceipts.method, method),
          eq(transferReceipts.reference, reference),
          eq(transferReceipts.status, "verified"),
        ),
      )
      .limit(1);
    if (paidOrder) {
      const r = (paidOrder.receipt ?? {}) as { checked?: { amount?: number; paidAt?: string } };
      throw new AlreadyChecked({
        status: "duplicate",
        method,
        reference,
        reason: "This receipt already paid for a guest's QR order.",
        amount: r.checked?.amount ?? null,
        paid_at: r.checked?.paidAt ?? null,
        first_checked_at: null,
        first_file_name: null,
      });
    }
  }
}

/** Amount on a bank receipt, when the lookup got one. */
function amountOnReceipt(receipt: unknown): number | null {
  if (!receipt || typeof receipt !== "object") return null;
  const r = receipt as { amount?: unknown; settledAmount?: unknown };
  if (typeof r.amount === "number" && Number.isFinite(r.amount)) return r.amount;
  if (typeof r.settledAmount === "string") return parseBirr(r.settledAmount);
  return null;
}

/** Verify talks about the waiter's account and the café, not the café alone. */
function verifyReason(reason: string): string {
  return reason
    .replaceAll("the café's", "your or the café's")
    .replaceAll("This café doesn't take", "Neither you nor the café take");
}

const rowsOf = <T>(res: unknown): T[] => ((res as { rows?: T[] })?.rows ?? []) as T[];
const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

function shiftDay(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function checkedRange(fromRaw: string, toRaw: string): { from: string; to: string } {
  if (!DAY_RE.test(fromRaw) || !DAY_RE.test(toRaw)) throw new BadRequestException("Pick dates like 2026-12-19.");
  return fromRaw <= toRaw ? { from: fromRaw, to: toRaw } : { from: toRaw, to: fromRaw };
}

function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) days.push(day);
  return days;
}

type AccountTotal = { method: string; account: string; name: string; label: string; amount: number };

function receiptReceiver(method: string, receipt: unknown): { account: string | null; name: string | null; bank: string | null } {
  const r = (receipt ?? {}) as Record<string, unknown>;
  if (method === "telebirr") {
    return {
      account: typeof r.creditedPartyAccountNo === "string" ? r.creditedPartyAccountNo : null,
      name: typeof r.creditedPartyName === "string" ? r.creditedPartyName : null,
      bank: typeof r.bankName === "string" && r.bankName ? r.bankName : null,
    };
  }
  return {
    account: typeof r.receiverAccount === "string" ? r.receiverAccount : null,
    name: typeof r.receiver === "string" ? r.receiver : null,
    bank: typeof r.receiverBank === "string" ? r.receiverBank : null,
  };
}

/** Which café account this stored receipt paid into. */
function cafeAccountForReceipt(
  cafe: TransferAccounts,
  method: string,
  receipt: unknown,
): { method: TransferMethod; account: string; name: string } | null {
  const rec = receiptReceiver(method, receipt);
  if (!rec.account) return null;
  const hit = (bank: TransferMethod, matches: (shown: string, cafeAccount: string) => boolean) => {
    const found = accountsForMethod(cafe, bank).find((t) => matches(rec.account!, t.account) && nameMatches(rec.name, t.name));
    return found ? { method: bank, account: found.account, name: found.name } : null;
  };
  if (method === "telebirr") {
    if (rec.bank) {
      const bank = rec.bank.toLowerCase();
      if (/commercial bank of ethiopia|\bcbe\b/.test(bank)) return hit("cbe", cbeAccountMatches);
      if (/abyssinia|\bboa\b/.test(bank)) return hit("boa", maskedAccountMatches);
      if (/awash/.test(bank)) return hit("awash", maskedAccountMatches) ?? hit("cbe", maskedAccountMatches);
      if (/dashen/.test(bank)) return hit("dashen", maskedAccountMatches) ?? hit("cbe", maskedAccountMatches);
      return null;
    }
    return hit("telebirr", telebirrAccountMatches);
  }
  if (method === "cbe") return hit("cbe", cbeAccountMatches);
  if (method === "boa") return hit("boa", maskedAccountMatches);
  if (method === "awash") return hit("awash", maskedAccountMatches) ?? hit("cbe", maskedAccountMatches);
  if (method === "dashen") {
    const bank = rec.bank ?? "";
    const dashen = accountsForMethod(cafe, "dashen").find(
      (t) => /dashen/i.test(bank) && maskedAccountMatches(rec.account!, t.account) && nameMatches(rec.name, t.name),
    );
    if (dashen) return { method: "dashen", account: dashen.account, name: dashen.name };
    const cbe = accountsForMethod(cafe, "cbe").find(
      (t) =>
        /commercial bank of ethiopia|\bcbe\b/i.test(bank) &&
        maskedAccountMatches(rec.account!, t.account) &&
        nameMatches(rec.name, t.name),
    );
    return cbe ? { method: "cbe", account: cbe.account, name: cbe.name } : null;
  }
  return null;
}

function labelAccounts(rows: AccountTotal[]): AccountTotal[] {
  const labels = rows.map((r) => {
    const bank = METHOD_NAME[r.method as TransferMethod] ?? r.method;
    if (r.name) return `${bank} · ${r.name}`;
    if (r.account) return `${bank} · ${r.account}`;
    return bank;
  });
  return rows
    .map((r, i) => {
      const clash = labels.filter((l) => l === labels[i]).length > 1;
      const tail = r.account ? r.account.slice(-4) : "";
      return { ...r, label: clash && tail ? `${labels[i]} · ${tail}` : labels[i] };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}