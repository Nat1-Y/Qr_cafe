import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { paymentIntents } from "../../db/tables/payment-intents.table";
import { OrderService } from "../order/order.service";
import { PaymentService, guestPaymentMeta } from "../payment/payment.service";
import { PaymentIntentsService } from "../payment/providers/payment-intents.service";
import { PaymentProviderRegistry } from "../payment/providers/payment-provider.registry";
import { PaymentIntentStatus, TERMINAL_INTENT_STATUS, birrToCents } from "../payment/providers/payment-provider";
import { orderTotal } from "../../common/ordering/order-line";
import { GuestOrder, toGuestOrder } from "../../common/ordering/guest-order";
import { runWithTenant } from "../../common/tenant/tenant-context";
import { isAllowedPublicOrigin } from "../../common/tenant/public-path";
import { CustomerOrderService, PricedLine, isUniqueViolation } from "./customer-order.service";
import type { CafeAccess, TableAccess } from "./customer-access.service";
import type { CustomerSession } from "./customer-session.service";
import type { GuestOrderInput } from "./customer.validation";

/** An unpaid checkout older than this is given up on (the guest can start again). */
export const CHECKOUT_EXPIRES_MS = 30 * 60_000;
/**
 * How long after giving up we still ask the gateway: a guest who finished
 * paying late (slow bank, closed the page) still gets their order.
 */
export const LATE_PAYMENT_WINDOW_MS = 6 * 60 * 60_000;

type IntentRow = typeof paymentIntents.$inferSelect;

/** What the guest is paying for, kept on the payment intent until it's paid. */
interface CheckoutSnapshot {
  client_order_id: string;
  table_id: string;
  table_number: number;
  waiter_id: string | null;
  lines: PricedLine[];
  total: number;
  order_note: string | null;
  extra_meta: Record<string, unknown>;
  return_url?: string;
}

export interface CheckoutStartResult {
  /** The payment attempt; null for "pay at the counter" (testing), which has none. */
  intent_id: string | null;
  status: PaymentIntentStatus;
  /** Where to send the guest to pay; null once it's already paid. */
  checkout_url: string | null;
  total: number;
  provider: string;
  /** "Pay at the counter" (testing): the order, already sent, unpaid. */
  order?: GuestOrder;
}

export interface CheckoutStatus {
  status: PaymentIntentStatus;
  order: GuestOrder | null;
  /** Paid, but the order couldn't be placed: staff must help (and refund). */
  needs_help: boolean;
  /** Still open: where the guest goes to finish paying. null once it's over. */
  checkout_url: string | null;
}

/**
 * QR ordering is pay-first, always: the guest's cart is priced and handed to
 * the payment gateway, and nothing reaches the kitchen or the staff screens
 * until the payment has succeeded. Then — from the gateway's notice, the
 * guest's return to the page, or the background check (CheckoutReconciler),
 * whichever comes first — the order is created exactly once, the money
 * recorded against it, and it goes straight to the printers: no cashier has
 * to accept or confirm anything.
 */
@Injectable()
export class GuestCheckoutService {
  private readonly logger = new Logger(GuestCheckoutService.name);

  constructor(
    private readonly orderService: OrderService,
    private readonly guestOrders: CustomerOrderService,
    private readonly intents: PaymentIntentsService,
    private readonly registry: PaymentProviderRegistry,
    private readonly payments: PaymentService,
  ) {}

  /**
   * Runs in the café's branch context. One start per basket at a time, so a
   * double tap (or two tabs) can't open two payments for the same basket —
   * the second waits and then reuses the first.
   */
  async start(
    table: TableAccess,
    session: CustomerSession,
    input: GuestOrderInput,
    opts: { providerId: unknown; returnUrl: unknown },
  ): Promise<CheckoutStartResult> {
    const key = `${session.id}:${input.client_order_id}`;
    const before = this.starting.get(key) ?? Promise.resolve();
    const run = before.catch(() => undefined).then(() => this.startOnce(table, session, input, opts));
    const tail = run.catch(() => undefined);
    this.starting.set(key, tail);
    try {
      return await run;
    } finally {
      if (this.starting.get(key) === tail) this.starting.delete(key);
    }
  }

  /** Baskets being started right now (see start()). */
  private readonly starting = new Map<string, Promise<unknown>>();

  private async startOnce(
    table: TableAccess,
    session: CustomerSession,
    input: GuestOrderInput,
    opts: { providerId: unknown; returnUrl: unknown },
  ): Promise<CheckoutStartResult> {
    const returnUrl = this.checkReturnUrl(opts.returnUrl);
    const options = await this.registry.enabledOptions(table.branchId);
    if (options.length === 0) {
      throw new BadRequestException("Paying from your phone isn't available right now. Please order with a member of staff.");
    }
    // The guest's choice, or the only way there is.
    const asked = typeof opts.providerId === "string" ? opts.providerId : "";
    const provider = asked ? options.find((o) => o.id === asked) : options.length === 1 ? options[0] : null;
    if (!provider) throw new BadRequestException("Choose how you'd like to pay.");

    // Same cart again (a retry, or back from the payment page without paying):
    // carry on with the open attempt, or report the one that already paid.
    // Attempts we gave up on are asked again first: one may have been paid late.
    const previous = await db
      .select()
      .from(paymentIntents)
      .where(
        and(
          eq(paymentIntents.customer_session_id, session.id),
          sql`${paymentIntents.checkout}->>'client_order_id' = ${input.client_order_id}`,
        ),
      )
      .orderBy(desc(paymentIntents.created_at));
    for (const p of previous) {
      if (p.status === "succeeded") break;
      if (p.status === "expired" || !TERMINAL_INTENT_STATUS.has(p.status as PaymentIntentStatus)) {
        p.status = await this.intents.refresh(p);
      }
    }
    const paid = previous.find((i) => i.status === "succeeded");
    if (paid) {
      await this.fulfill(paid.id);
      return { intent_id: paid.id, status: "succeeded", checkout_url: null, total: paid.amount_cents / 100, provider: paid.provider };
    }
    // TESTING ONLY — "Pay at the counter": the order goes in now, unpaid;
    // the cashier collects at the Till.
    if (provider.id === "counter") {
      const { order } = await this.guestOrders.placeUnpaid(table, session, input);
      return { intent_id: null, status: "pending", checkout_url: null, total: order.total, provider: "counter", order };
    }
    const open = previous.find(
      (i) =>
        !TERMINAL_INTENT_STATUS.has(i.status as PaymentIntentStatus) &&
        i.provider === provider.id &&
        i.checkout_url &&
        Date.now() - new Date(i.created_at).getTime() < CHECKOUT_EXPIRES_MS,
    );
    if (open) {
      return {
        intent_id: open.id,
        status: open.status as PaymentIntentStatus,
        checkout_url: open.checkout_url,
        total: open.amount_cents / 100,
        provider: open.provider,
      };
    }
    // An order with this id already exists: someone else's (refused) or this guest's.
    if (await this.guestOrders.findReplay(input.client_order_id, session)) {
      throw new ConflictException("This order was already sent. Start a new one to order more.");
    }

    const lines = await this.guestOrders.priceLines(input.items);
    const total = orderTotal(lines);
    const extraMeta: Record<string, unknown> = { qr_table_id: table.tableId };
    if (table.label) extraMeta.qr_table_label = table.label;
    if (input.customer_name) extraMeta.customer_name = input.customer_name;
    if (input.customer_phone) extraMeta.customer_phone = input.customer_phone;

    const checkout: CheckoutSnapshot = {
      client_order_id: input.client_order_id,
      table_id: table.tableId,
      table_number: table.tableNumber,
      waiter_id: table.assignedWaiterId,
      lines,
      total,
      order_note: input.order_note,
      extra_meta: extraMeta,
    };
    const started = await this.intents.startCheckout({
      businessId: table.businessId,
      branchId: table.branchId,
      providerId: provider.id,
      amountCents: birrToCents(total),
      sessionId: session.id,
      checkout: checkout as unknown as Record<string, unknown>,
      returnUrl,
      customer: { name: input.customer_name, phone: input.customer_phone },
    });
    return { intent_id: started.intent_id!, status: started.status, checkout_url: started.checkout_url, total, provider: provider.id };
  }

  /** Where the guest's checkout stands; asks the gateway when it's still open. */
  async status(cafe: CafeAccess, session: CustomerSession, intentId: string): Promise<CheckoutStatus> {
    const [intent] = await db
      .select()
      .from(paymentIntents)
      .where(
        and(
          eq(paymentIntents.id, intentId),
          eq(paymentIntents.branch_id, cafe.branchId),
          eq(paymentIntents.customer_session_id, session.id),
        ),
      )
      .limit(1);
    if (!intent || !intent.checkout) throw new NotFoundException("We couldn't find that payment.");

    const status = await this.settle(intent);
    const [after] = await db
      .select({ order_id: paymentIntents.order_id, raw: paymentIntents.raw })
      .from(paymentIntents)
      .where(eq(paymentIntents.id, intent.id));
    const full = after?.order_id
      ? await runWithTenant(this.tenantOf(intent), () => this.orderService.findById(after.order_id!))
      : null;
    const order = full ? toGuestOrder(full as Record<string, unknown>) : null;
    const stillOpen = !TERMINAL_INTENT_STATUS.has(status);
    return { status, order, needs_help: status === "succeeded" && !order, checkout_url: stillOpen ? intent.checkout_url : null };
  }

  /**
   * Bring one checkout up to date: ask the gateway while it's open (or was
   * given up on recently), give up on it after CHECKOUT_EXPIRES_MS, and turn
   * a paid one into its order. Used by the guest's page and the background
   * check alike. Returns the status afterwards.
   */
  async settle(intent: IntentRow): Promise<PaymentIntentStatus> {
    let status = intent.status as PaymentIntentStatus;
    const age = Date.now() - new Date(intent.created_at).getTime();
    const open = !TERMINAL_INTENT_STATUS.has(status);
    const lateCheck = status === "expired" && age < LATE_PAYMENT_WINDOW_MS && !(intent.raw as { start_failed?: boolean } | null)?.start_failed;
    if (open || lateCheck) {
      status = await this.intents.refresh(intent);
      if (!TERMINAL_INTENT_STATUS.has(status) && age > CHECKOUT_EXPIRES_MS) {
        await this.intents.applyStatus(intent.id, "expired");
        status = "expired";
      }
    }
    if (status === "succeeded") await this.fulfill(intent.id);
    return status;
  }

  /**
   * The background check: every checkout that is still open, was given up on
   * recently, or was paid but not yet turned into an order. Returns how many
   * it looked at. Safe to run anywhere, any number of times.
   */
  async reconcile(limit = 50): Promise<number> {
    const rows = await db
      .select()
      .from(paymentIntents)
      .where(
        and(
          isNotNull(paymentIntents.checkout),
          // Compared in the database's own clock, like created_at's default.
          sql`${paymentIntents.created_at} > now() - make_interval(secs => ${LATE_PAYMENT_WINDOW_MS / 1000})`,
          sql`(
            ${inArray(paymentIntents.status, ["created", "pending", "expired"])}
            or (${eq(paymentIntents.status, "succeeded")} and ${isNull(paymentIntents.order_id)}
                and coalesce(${paymentIntents.raw}->>'needs_refund', '') <> 'true')
          )`,
          sql`coalesce(${paymentIntents.raw}->>'start_failed', '') <> 'true'`,
        ),
      )
      .orderBy(desc(paymentIntents.created_at))
      .limit(limit);
    for (const intent of rows) {
      try {
        await this.settle(intent);
      } catch (err) {
        this.logger.warn(`Background check of payment ${intent.id} failed: ${(err as Error)?.message}`);
      }
    }
    return rows.length;
  }

  /**
   * A paid checkout becomes its order: created once (its id is the guest's
   * client_order_id), with the payment recorded and the order left open for
   * the kitchen — and printed straight away. Safe to call any number of
   * times, from anywhere.
   */
  async fulfill(intentId: string): Promise<void> {
    await db.transaction(async (tx) => {
      const [intent] = await tx.select().from(paymentIntents).where(eq(paymentIntents.id, intentId)).for("update");
      if (!intent || intent.status !== "succeeded" || intent.order_id || !intent.checkout) return;
      const raw = (intent.raw ?? {}) as Record<string, unknown>;
      if (raw.needs_refund) return;
      const c = intent.checkout as unknown as CheckoutSnapshot;

      // One basket at a time: two different paid attempts for the same basket
      // (e.g. a webhook for one and the background check for the other) each
      // lock only their own row, so without this both could pass the check
      // below together. Held until this transaction ends.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`qr-checkout:${c.client_order_id}`}))`);

      // The same basket was already paid through another attempt (e.g. the
      // guest paid an old, given-up-on page too). One order only; this
      // second payment needs refunding.
      const [other] = await tx
        .select({ id: paymentIntents.id })
        .from(paymentIntents)
        .where(
          and(
            eq(paymentIntents.order_id, c.client_order_id),
            eq(paymentIntents.status, "succeeded"),
            ne(paymentIntents.id, intent.id),
          ),
        )
        .limit(1);
      if (other) {
        this.logger.error(`Checkout ${intent.id} paid for order ${c.client_order_id} again (first: ${other.id}); flagged for refund.`);
        await tx
          .update(paymentIntents)
          .set({ raw: { ...raw, needs_refund: true, reason: "paid_twice", first_payment: other.id }, updated_at: new Date() })
          .where(eq(paymentIntents.id, intent.id));
        return;
      }

      try {
        await runWithTenant(this.tenantOf(intent), async () => {
          try {
            await this.orderService.create(
              {
                id: c.client_order_id,
                type: "cafe",
                table_number: c.table_number,
                employee_id: c.waiter_id,
                waiter_id: c.waiter_id,
                items: c.lines,
                total_amount: c.total,
                notes: c.order_note ?? undefined,
              },
              {
                source: "qr",
                customerSessionId: intent.customer_session_id,
                // Paid already: never held for a cashier, always printed.
                // (Older checkouts may carry the retired hold/no-print flags.)
                extraMeta: {
                  ...withoutHoldFlags(c.extra_meta),
                  paid_online: true,
                  payment_provider: intent.provider,
                  payment_intent_id: intent.id,
                },
              },
            );
          } catch (err) {
            // Created by an earlier attempt that stopped before linking it.
            if (!isUniqueViolation(err)) throw err;
          }
          await this.payments.create(
            {
              order_id: c.client_order_id,
              amount: c.total,
              payment_method: intent.provider,
              processed_by: null,
              description: `Paid online (${this.registry.get(intent.provider)?.displayName ?? intent.provider})`,
            },
            // Paid by the guest, not a cashier: kept off cashier screens and
            // shown to the owner under Customer payments.
            { keepOrderOpen: true, meta: guestPaymentMeta(intent.id) },
          );
        });
        await tx
          .update(paymentIntents)
          .set({ order_id: c.client_order_id, updated_at: new Date() })
          .where(eq(paymentIntents.id, intent.id));
      } catch (err) {
        // The guest has paid but the order can't be placed (e.g. stock ran
        // out). Never lose that: flag it for a refund and tell the guest.
        this.logger.error(`Paid checkout ${intent.id} couldn't become an order: ${(err as Error)?.message}`);
        await tx
          .update(paymentIntents)
          .set({
            raw: { ...raw, needs_refund: true, reason: "order_failed", error: String((err as Error)?.message ?? err) },
            updated_at: new Date(),
          })
          .where(eq(paymentIntents.id, intent.id));
      }
    });
  }

  /** Only back to the guest web app itself — never an open redirect. */
  private checkReturnUrl(value: unknown): string {
    try {
      const url = new URL(String(value ?? ""));
      if ((url.protocol === "http:" || url.protocol === "https:") && isAllowedPublicOrigin(url.origin)) {
        return url.toString();
      }
    } catch {
      // fall through
    }
    throw new BadRequestException("Something went wrong starting the payment. Please try again.");
  }

  private tenantOf(intent: { business_id: string; branch_id: string }) {
    return {
      businessId: intent.business_id,
      branchId: intent.branch_id,
      scope: "branch" as const,
      userId: null,
      username: null,
      role: null,
    };
  }
}

/** Paid orders are never held for a cashier and always print. */
function withoutHoldFlags(meta: Record<string, unknown> | undefined): Record<string, unknown> {
  const { awaiting_accept: _hold, no_auto_print: _noPrint, ...rest } = meta ?? {};
  return rest;
}
