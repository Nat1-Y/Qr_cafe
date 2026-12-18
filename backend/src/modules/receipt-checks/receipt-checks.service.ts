import { BadRequestException, ForbiddenException, Injectable, Logger } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { receiptChecks } from "../../db/tables/receipt-checks.table";
import { transferReceipts } from "../../db/tables/transfer-receipts.table";
import { getTenant, tenantInsert } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { ReceiptServiceDown } from "../payment/transfer/http";
import { lookupReceipt, METHOD_NAME } from "../payment/transfer/check";
import { TRANSFER_METHODS, type TransferMethod } from "../payment/transfer/match";
import { readTransferAccounts, receiptAccepted } from "../payment/transfer/transfer-accounts";

/** Receipts older than this are refused. */
export const RECEIPT_MAX_AGE_MS = 24 * 60 * 60_000;
const STALE_REASON = "This receipt is more than 24 hours old.";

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
    };

/** Thrown from the duplicate check to stop before (or right after) the bank is asked. */
class AlreadyChecked extends Error {
  constructor(readonly result: Extract<ReceiptCheckResult, { status: "duplicate" }>) {
    super(result.reason);
  }
}

/**
 * The owner's bulk receipt check: the owner drops many transfer screenshots
 * at once; the browser reads each one's QR code and sends its bank and
 * reference here, one at a time. Each is looked up with the bank like a
 * guest's (see TransferCheckoutService), but with no order to match:
 *
 * 1. valid: the bank has it, completed, paid into one of the café's accounts;
 * 2. not a duplicate: never checked before by this business, and never used to
 *    pay a guest's QR order (the same transaction twice in one batch is caught
 *    here too, by the unique index);
 * 3. paid within the last 24 hours.
 *
 * Good receipts are kept (receipt_checks); failed ones are not, so they can be
 * tried again.
 */
@Injectable()
export class ReceiptChecksService {
  private readonly logger = new Logger(ReceiptChecksService.name);

  private assertOwner() {
    if (!isAllAccessRole(getTenant()?.role)) {
      throw new ForbiddenException("Only the owner can check receipts.");
    }
  }

  async check(body: { method?: unknown; reference?: unknown; file_name?: unknown } | null): Promise<ReceiptCheckResult> {
    this.assertOwner();
    const { business_id, branch_id } = tenantInsert();
    const method = TRANSFER_METHODS.find((m) => m === body?.method) ?? null;
    if (!method) throw new BadRequestException("Choose the bank of this receipt.");
    const typed = String(body?.reference ?? "").trim();
    if (!typed) throw new BadRequestException("Enter the transaction number from the receipt.");
    if (typed.length > 300) throw new BadRequestException("That transaction number is too long.");
    const fileName = typeof body?.file_name === "string" ? body.file_name.trim().slice(0, 200) || null : null;

    const failed = (reason: string, reference: string | null = null, retry = false): ReceiptCheckResult => ({
      status: "failed",
      method,
      reference,
      reason,
      retry,
    });

    const accounts = await readTransferAccounts(branch_id);
    if (!receiptAccepted(accounts, method)) {
      return failed(`Your café has no account that takes ${METHOD_NAME[method]} receipts. Add it in Settings › QR ordering.`);
    }

    const now = new Date();
    const since = new Date(now.getTime() - RECEIPT_MAX_AGE_MS);
    const input = { totalBirr: 0, accounts, startedAt: since, now, staleReason: STALE_REASON };

    let lookup;
    try {
      lookup = await lookupReceipt(method, typed, input, (reference) => this.assertNotSeen(business_id, method, reference));
    } catch (err) {
      if (err instanceof AlreadyChecked) return err.result;
      if (err instanceof BadRequestException) return failed(err.message);
      if (err instanceof ReceiptServiceDown) {
        this.logger.warn(`Receipt check (${method}): ${err.message}`);
        return failed(`We couldn't reach ${METHOD_NAME[method]}. Try again in a minute.`, null, true);
      }
      throw err;
    }
    const { result, receipt } = lookup;
    if (!result.ok) return failed(result.reason);
    // The matcher allows a few minutes for clocks; the owner's rule is a strict 24 hours.
    if (new Date(result.paidAt).getTime() < since.getTime()) return failed(STALE_REASON, result.reference);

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
        if (err instanceof AlreadyChecked) return err.result;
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
