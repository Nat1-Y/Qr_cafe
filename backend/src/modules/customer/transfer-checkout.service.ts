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
import { fetchTelebirrReceipt, TELEBIRR_REF } from "../payment/transfer/telebirr";
import { CbeLinkRefused, fetchCbeReceipt, parseCbeInput } from "../payment/transfer/cbe";
import { fetchBoaReceipt, parseBoaInput } from "../payment/transfer/boa";
import { fetchAwashReceipt, parseAwashInput } from "../payment/transfer/awash";
import { fetchDashenReceipt, parseDashenInput } from "../payment/transfer/dashen";
import { matchAwash, matchBoa, matchDashen, matchCbe, matchTelebirr, TRANSFER_METHODS, type MatchResult, type TransferMethod } from "../payment/transfer/match";
import { accountFor, readTransferAccounts, receiptAccepted } from "../payment/transfer/transfer-accounts";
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
const METHOD_NAME: Record<TransferMethod, string> = { telebirr: "telebirr", cbe: "CBE", boa: "Bank of Abyssinia", awash: "Awash Bank", dashen: "Dashen Bank" };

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
    const methods = TRANSFER_METHODS.map((id) => ({ id, ...accountFor(a, id) })).filter((m) => m.account);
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
      if (method === "telebirr") {
        const reference = typed.replace(/\s+/g, "").toUpperCase();
        if (!TELEBIRR_REF.test(reference)) {
          throw new BadRequestException("A telebirr transaction number is 10 letters and numbers, like CHU8KX3A1B.");
        }
        await this.assertUnused(method, reference, intent.id);
        const r = await fetchTelebirrReceipt(reference);
        receipt = r;
        result = r ? matchTelebirr(reference, r, matchInput) : { ok: false, reason: "telebirr has no payment with that number. Check it and try again." };
      } else if (method === "awash") {
        const link = parseAwashInput(typed);
        if (!link) throw new BadRequestException("Paste the receipt link from Awash Bank's SMS (it starts with awashpay.awashbank.com).");
        const r = await fetchAwashReceipt(link);
        receipt = r;
        result = r ? matchAwash(r, matchInput) : { ok: false, reason: "Awash Bank has no receipt at that link. Check it and try again." };
        // The link doesn't show the transaction ID: check it once Awash has given it.
        if (result.ok) await this.assertUnused(method, result.reference, intent.id);
      } else if (method === "dashen") {
        const reference = parseDashenInput(typed);
        if (!reference) throw new BadRequestException("Enter the Transaction Reference from your Dashen Bank receipt, like 173WDTS2631301Yz.");
        await this.assertUnused(method, reference.toUpperCase(), intent.id);
        const r = await fetchDashenReceipt(reference);
        receipt = r;
        result = r ? matchDashen(r, reference, matchInput) : { ok: false, reason: "Dashen Bank has no payment with that reference. Check it, letter for letter, and try again." };
      } else if (method === "boa") {
        const input = parseBoaInput(typed);
        if (!input) throw new BadRequestException("Enter the Bank of Abyssinia reference (it starts with FT).");
        await this.assertUnused(method, input.reference, intent.id);
        const r = await fetchBoaReceipt(input, accounts.boaAccount);
        receipt = r;
        result = r
          ? matchBoa(r, input.reference, matchInput)
          : { ok: false, reason: "Bank of Abyssinia has no payment with that reference. Check it and try again." };
      } else {
        const input = parseCbeInput(typed);
        if (!input) {
          throw new BadRequestException("Enter the CBE reference (it starts with FT) or paste the receipt link.");
        }
        if (input.kind === "legacy") await this.assertUnused(method, input.reference, intent.id);
        const r = await fetchCbeReceipt(input, accounts.cbeAccount);
        receipt = r;
        result = r
          ? matchCbe(r, input.kind === "legacy" ? input.reference : null, matchInput)
          : { ok: false, reason: "CBE has no payment with that reference. Check it and try again." };
      }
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
