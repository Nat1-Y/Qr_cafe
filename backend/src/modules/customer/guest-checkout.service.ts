import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from "@nestjs/common";
import { and, desc, eq, sql } from "drizzle-orm";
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
const CHECKOUT_EXPIRES_MS = 30 * 60_000;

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
  intent_id: string;
  status: PaymentIntentStatus;
  /** Where to send the guest to pay; null once it's already paid. */
  checkout_url: string | null;
  total: number;
}

export interface CheckoutStatus {
  status: PaymentIntentStatus;
  order: GuestOrder | null;
  /** Paid, but the order couldn't be placed: staff must help (and refund). */
  needs_help: boolean;
}

/**
 * Pay-first QR ordering. The guest's cart is priced and handed to the payment
 * provider; nothing reaches the kitchen or the staff screens until the
 * payment has succeeded. Then — from the provider's webhook, or the guest's
 * return to the page, whichever comes first — the order is created once and
 * the money recorded against it, leaving the order open for the kitchen.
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

  /** Runs in the café's branch context. */
  async start(
    table: TableAccess,
    session: CustomerSession,
    input: GuestOrderInput,
    opts: { providerId: string; returnUrl: unknown; requireAccept: boolean; autoPrint: boolean },
  ): Promise<CheckoutStartResult> {
    const returnUrl = this.checkReturnUrl(opts.returnUrl);

    // Same cart again (a retry, or back from the payment page without paying):
    // carry on with the open attempt, or report the one that already paid.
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
    const paid = previous.find((i) => i.status === "succeeded");
    if (paid) return { intent_id: paid.id, status: "succeeded", checkout_url: null, total: paid.amount_cents / 100 };
    const open = previous.find((i) => !TERMINAL_INTENT_STATUS.has(i.status as PaymentIntentStatus));
    if (open && open.checkout_url && Date.now() - new Date(open.created_at).getTime() < CHECKOUT_EXPIRES_MS) {
      return { intent_id: open.id, status: open.status as PaymentIntentStatus, checkout_url: open.checkout_url, total: open.amount_cents / 100 };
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
    if (opts.requireAccept) extraMeta.awaiting_accept = true;
    if (!opts.autoPrint) extraMeta.no_auto_print = true;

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
      providerId: opts.providerId,
      amountCents: birrToCents(total),
      sessionId: session.id,
      checkout: checkout as unknown as Record<string, unknown>,
      returnUrl,
    });
    return { intent_id: started.intent_id!, status: started.status, checkout_url: started.checkout_url, total };
  }

  /** Where the guest's checkout stands; asks the provider when it's still open. */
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

    let status = intent.status as PaymentIntentStatus;
    if (!TERMINAL_INTENT_STATUS.has(status)) {
      let verified: PaymentIntentStatus = status;
      try {
        verified = (await this.registry.get(intent.provider)?.getStatus({ id: intent.id, providerRef: intent.provider_ref })) ?? status;
      } catch (err) {
        this.logger.warn(`Couldn't verify payment ${intent.id}: ${(err as Error)?.message}`);
      }
      if (TERMINAL_INTENT_STATUS.has(verified)) {
        await this.intents.applyStatus(intent.id, verified);
      } else if (Date.now() - new Date(intent.created_at).getTime() > CHECKOUT_EXPIRES_MS) {
        await this.intents.applyStatus(intent.id, "expired");
      }
      const [fresh] = await db.select({ status: paymentIntents.status }).from(paymentIntents).where(eq(paymentIntents.id, intent.id));
      status = fresh.status as PaymentIntentStatus;
    }

    if (status === "succeeded") await this.fulfill(intent.id);
    const [after] = await db.select({ order_id: paymentIntents.order_id }).from(paymentIntents).where(eq(paymentIntents.id, intent.id));
    const full = after?.order_id
      ? await runWithTenant(this.tenantOf(intent), () => this.orderService.findById(after.order_id!))
      : null;
    const order = full ? toGuestOrder(full as Record<string, unknown>) : null;
    return { status, order, needs_help: status === "succeeded" && !order };
  }

  /**
   * A paid checkout becomes its order: created once (its id is the guest's
   * client_order_id), with the payment recorded and the order left open for
   * the kitchen. Safe to call any number of times, from anywhere.
   */
  async fulfill(intentId: string): Promise<void> {
    await db.transaction(async (tx) => {
      const [intent] = await tx.select().from(paymentIntents).where(eq(paymentIntents.id, intentId)).for("update");
      if (!intent || intent.status !== "succeeded" || intent.order_id || !intent.checkout) return;
      const raw = (intent.raw ?? {}) as Record<string, unknown>;
      if (raw.needs_refund) return;
      const c = intent.checkout as unknown as CheckoutSnapshot;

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
                extraMeta: { ...c.extra_meta, paid_online: true, payment_intent_id: intent.id },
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
