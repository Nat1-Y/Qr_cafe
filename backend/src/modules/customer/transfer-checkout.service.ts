import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { and, eq, ne, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { paymentIntents } from "../../db/tables/payment-intents.table";
import { transferReceipts } from "../../db/tables/transfer-receipts.table";
import { branches } from "../../db/tables/branches.table";
import { PaymentIntentsService } from "../payment/providers/payment-intents.service";
import { ReceiptServiceDown } from "../payment/transfer/http";
import { lookupReceipt, METHOD_NAME } from "../payment/transfer/check";
import { CbeLinkRefused } from "../payment/transfer/cbe";
import { accountsForMethod, TRANSFER_METHODS, type MatchResult, type TransferMethod } from "../payment/transfer/match";
import { readTransferAccounts, receiptAccepted } from "../payment/transfer/transfer-accounts";
import { AssistService } from "../order/assist.service";
import { sniffImage } from "./branch-images.service";
import { CustomerAccessService, type CafeAccess } from "./customer-access.service";
import { GuestCheckoutService, LATE_PAYMENT_WINDOW_MS } from "./guest-checkout.service";
import { isUniqueViolation } from "./customer-order.service";

/**
 * The payment, with its age measured by the database's own clock: created_at
 * has no time zone, so reading it back as a Date is only right when the
 * database runs on UTC.
 */
type IntentRow = typeof paymentIntents.$inferSelect & { age_ms: number };

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const MAX_ATTEMPTS_KEPT = 10;

/**
 * A guest paying by transfer to the café's own telebirr, CBE, Bank of Abyssinia, Awash or Dashen account (see
 * TransferProvider). The guest attaches a photo of the receipt, then gives the
 * transaction number, which we look up at the bank's own receipt service and
 * match to the order: the café's account, at least the order total, completed,
 * made after the order was started, and never used for another order. Only
 * then does the payment succeed and the order go in. The photo is kept as
 * evidence; it never approves anything by itself.
 */
@Injectable()
export class TransferCheckoutService {
  private readonly logger = new Logger(TransferCheckoutService.name);

  constructor(
    private readonly intents: PaymentIntentsService,
    private readonly checkout: GuestCheckoutService,
    private readonly access: CustomerAccessService,
    private readonly assist: AssistService,
  ) {}

  async details(ref: string) {
    const intent = await this.find(ref);
    const [branch] = await db.select({ name: branches.name }).from(branches).where(eq(branches.id, intent.branch_id)).limit(1);
    const settings = await this.access.settings(intent.branch_id);
    const a = await readTransferAccounts(intent.branch_id);
    const [row] = await db
      .select({ photo_bytes: transferReceipts.photo_bytes })
      .from(transferReceipts)
      .where(eq(transferReceipts.intent_id, intent.id))
      .limit(1);
    // Every account the café takes, in a fixed order (telebirr, CBE, BOA, Awash, Dashen).
    const methods = TRANSFER_METHODS.flatMap((id) => accountsForMethod(a, id).map((acc) => ({ id, ...acc })));
    // Whose receipts it takes: those banks, and Awash's and Dashen's also for money sent to the café's CBE.
    const receipts = TRANSFER_METHODS.filter((id) => receiptAccepted(a, id));
    return {
      reference: intent.id,
      merchant: settings.displayName || branch?.name || "Café",
      amount: intent.amount_cents / 100,
      currency: intent.currency,
      status: intent.status,
      open: this.isOpen(intent),
      return_url: this.returnUrl(intent),
      methods,
      receipts,
      has_photo: Boolean(row?.photo_bytes),
    };
  }

  /** The receipt photo (the image bytes themselves). Replaces an earlier one. */
  async putPhoto(ref: string, body: unknown): Promise<void> {
    const intent = await this.find(ref);
    if (!this.isOpen(intent)) throw new ConflictException("This payment is already finished.");
    const buf = Buffer.isBuffer(body) ? body : null;
    const mime = buf ? sniffImage(buf) : null;
    if (!buf || !mime) throw new BadRequestException("Choose a photo or screenshot (JPG, PNG or WebP).");
    if (buf.length > MAX_PHOTO_BYTES) throw new BadRequestException("That photo is too big. Choose one under 2 MB.");
    const now = new Date();
    const photo = { photo_mime: mime, photo_data: buf.toString("base64"), photo_bytes: buf.length, updated_at: now };
    await db
      .insert(transferReceipts)
      .values({ business_id: intent.business_id, branch_id: intent.branch_id, intent_id: intent.id, ...photo })
      .onConflictDoUpdate({ target: transferReceipts.intent_id, set: photo, setWhere: ne(transferReceipts.status, "verified") });
  }

  /**
   * Check the guest's transaction number with the bank. On success the
   * payment succeeds and the order is placed; otherwise a plain reason the
   * guest can act on.
   */
  async verify(ref: string, body: { method?: unknown; reference?: unknown } | null) {
    const intent = await this.find(ref);
    if (intent.status === "succeeded") return this.done(intent.id);
    if (!this.isOpen(intent)) throw new ConflictException("This payment has timed out. Go back and start your order again.");

    const method = TRANSFER_METHODS.find((m) => m === body?.method) ?? null;
    if (!method) throw new BadRequestException("Choose how you paid.");
    const accounts = await readTransferAccounts(intent.branch_id);
    if (!receiptAccepted(accounts, method)) {
      throw new BadRequestException(`This café doesn't take ${METHOD_NAME[method]} transfers.`);
    }
    const [row] = await db.select().from(transferReceipts).where(eq(transferReceipts.intent_id, intent.id)).limit(1);
    if (!row?.photo_bytes) throw new BadRequestException("Attach a photo of your receipt first.");

    const typed = String(body?.reference ?? "").trim();
    if (!typed) throw new BadRequestException("Enter the transaction number from your receipt.");
    if (typed.length > 200) throw new BadRequestException("That transaction number is too long.");

    const matchInput = { totalBirr: intent.amount_cents / 100, accounts, startedAt: new Date(Date.now() - intent.age_ms) };
    let result: MatchResult;
    let receipt: unknown;
    try {
      ({ result, receipt } = await lookupReceipt(method, typed, matchInput, (reference) => this.assertUnused(method, reference, intent.id)));
    } catch (err) {
      if (err instanceof ReceiptServiceDown) {
        this.logger.warn(`Transfer check ${intent.id} (${method}): ${err.message}`);
        if (err instanceof CbeLinkRefused) {
          throw new ServiceUnavailableException("We can't check this CBE receipt link right now. Type the transaction ID from your receipt instead: it starts with FT.");
        }
        throw new ServiceUnavailableException(`We couldn't reach ${METHOD_NAME[method]} to check your payment. Please try again in a minute.`);
      }
      throw err;
    }

    if (!result.ok) {
      await this.recordAttempt(row, method, typed, result.reason);
      throw new UnprocessableEntityException(result.reason);
    }

    // One bank transaction pays for one order, ever (unique index).
    try {
      await db
        .update(transferReceipts)
        .set({
          method,
          reference: result.reference,
          status: "verified",
          receipt: { ...(receipt as object), checked: result },
          verified_at: new Date(),
          updated_at: new Date(),
        })
        .where(eq(transferReceipts.id, row.id));
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictException("This receipt was already used to pay for another order.");
      throw err;
    }
    await this.intents.applyStatus(intent.id, "succeeded", {
      transfer: { method, reference: result.reference, amount: result.amount, paid_at: result.paidAt },
    });
    await this.checkout.fulfill(intent.id);
    this.logger.log(`Transfer ${method} ${result.reference} paid checkout ${intent.id}`);
    return this.done(intent.id);
  }

  /**
   * "My bank isn't here": call a waiter to the guest's table, like the guest
   * app's Call waiter button.
   */
  async help(ref: string): Promise<void> {
    const intent = await this.find(ref);
    const tableId = ((intent.checkout ?? {}) as { table_id?: string }).table_id;
    if (!tableId) throw new BadRequestException("Please ask a member of staff for help.");
    // Only the branch is needed to find the table; the rest of CafeAccess isn't used for that.
    const table = await this.access.table({ branchId: intent.branch_id } as CafeAccess, tableId);
    this.assist.raise(intent.branch_id, {
      type: "call_waiter",
      table_number: table.tableNumber,
      table_label: table.label,
      waiter_id: table.assignedWaiterId,
      waiter_name: table.assignedWaiterName,
      order_numbers: [],
    });
  }

  private async done(intentId: string) {
    const intent = await this.find(intentId);
    return { status: intent.status, return_url: this.returnUrl(intent) };
  }

  private async assertUnused(method: TransferMethod, reference: string, intentId: string) {
    const [used] = await db
      .select({ intent_id: transferReceipts.intent_id })
      .from(transferReceipts)
      .where(and(eq(transferReceipts.method, method), eq(transferReceipts.reference, reference), eq(transferReceipts.status, "verified")))
      .limit(1);
    if (used && used.intent_id !== intentId) throw new ConflictException("This receipt was already used to pay for another order.");
  }

  private async recordAttempt(row: typeof transferReceipts.$inferSelect, method: TransferMethod, reference: string, reason: string) {
    const attempts = Array.isArray(row.attempts) ? (row.attempts as unknown[]) : [];
    const next = [...attempts, { at: new Date().toISOString(), method, reference: reference.slice(0, 80), reason }].slice(-MAX_ATTEMPTS_KEPT);
    await db.update(transferReceipts).set({ attempts: next, updated_at: new Date() }).where(eq(transferReceipts.id, row.id));
  }

  /** Still payable: waiting, or given up on recently (a slow guest still counts). */
  private isOpen(intent: IntentRow): boolean {
    const open = intent.status === "created" || intent.status === "pending" || intent.status === "expired";
    return open && intent.age_ms < LATE_PAYMENT_WINDOW_MS;
  }

  private returnUrl(intent: IntentRow): string | null {
    return ((intent.checkout ?? {}) as { return_url?: string }).return_url ?? null;
  }

  private async find(ref: string): Promise<IntentRow> {
    const [row] = await db
      .select({
        intent: paymentIntents,
        age_ms: sql<string>`extract(epoch from (now() - ${paymentIntents.created_at})) * 1000`,
      })
      .from(paymentIntents)
      .where(and(eq(paymentIntents.id, ref), eq(paymentIntents.provider, "transfer")))
      .limit(1);
    if (!row) throw new NotFoundException("We couldn't find this payment.");
    return { ...row.intent, age_ms: Number(row.age_ms) };
  }
}
