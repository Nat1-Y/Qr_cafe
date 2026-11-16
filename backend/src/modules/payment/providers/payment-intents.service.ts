import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { db } from "../../../db/drizzle";
import { paymentIntents } from "../../../db/tables/payment-intents.table";
import { orders } from "../../../db/tables/orders.table";
import { runWithTenant } from "../../../common/tenant/tenant-context";
import { PaymentService, guestPaymentMeta } from "../payment.service";
import { PaymentProviderRegistry } from "./payment-provider.registry";
import {
  GatewayError,
  PaymentIntentStatus,
  RawRequest,
  TERMINAL_INTENT_STATUS,
} from "./payment-provider";

export interface CheckoutStart {
  provider: string;
  status: PaymentIntentStatus;
  intent_id: string | null;
  checkout_url: string | null;
  instructions: string | null;
}

type IntentRow = typeof paymentIntents.$inferSelect;

@Injectable()
export class PaymentIntentsService {
  private readonly logger = new Logger(PaymentIntentsService.name);

  constructor(
    private readonly registry: PaymentProviderRegistry,
    private readonly payments: PaymentService,
  ) {}

  /**
   * A guest's pay-first checkout: there's no order yet, only the priced cart
   * (`checkout`), which becomes the order once the payment succeeds (see
   * GuestCheckoutService). Returns where to send the guest to pay.
   */
  async startCheckout(input: {
    businessId: string;
    branchId: string;
    providerId: string;
    amountCents: number;
    sessionId: string;
    checkout: Record<string, unknown>;
    /** Where the provider sends the guest back; `checkout=<intent id>` is added. */
    returnUrl: string;
    customer?: { name?: string | null; phone?: string | null };
  }): Promise<CheckoutStart> {
    const provider = this.registry.get(input.providerId);
    const offered = (await this.registry.enabledOptions(input.branchId)).some((o) => o.id === input.providerId);
    if (!provider || !provider.implemented || !provider.external || !offered) {
      throw new BadRequestException("That way of paying isn't available here right now.");
    }
    const [intent] = await db
      .insert(paymentIntents)
      .values({
        business_id: input.businessId,
        branch_id: input.branchId,
        order_id: null,
        customer_session_id: input.sessionId,
        provider: provider.id,
        amount_cents: input.amountCents,
        currency: "ETB",
        status: "created",
        checkout: input.checkout,
      })
      .returning();
    const url = new URL(input.returnUrl);
    url.searchParams.set("checkout", intent.id);
    const returnUrl = url.toString();

    let r;
    try {
      r = await provider.createIntent({
        intentId: intent.id,
        orderId: "",
        orderNumber: null,
        amountCents: input.amountCents,
        currency: "ETB",
        customer: input.customer,
        returnUrl,
      });
    } catch (err) {
      // The gateway refused or couldn't be reached: nothing was charged.
      // Close this attempt so it's never mistaken for an open payment.
      const detail = err instanceof GatewayError ? err.detail : (err as Error)?.message;
      this.logger.error(`Couldn't start ${provider.id} payment ${intent.id}: ${JSON.stringify(detail ?? null).slice(0, 500)}`);
      await db
        .update(paymentIntents)
        .set({
          status: "failed",
          checkout: { ...input.checkout, return_url: returnUrl },
          raw: { start_failed: true, error: String((err as Error)?.message ?? err) },
          updated_at: new Date(),
        })
        .where(eq(paymentIntents.id, intent.id));
      throw new ServiceUnavailableException(
        err instanceof GatewayError ? err.message : "We couldn't open the payment page. Please try again in a moment.",
      );
    }
    await db
      .update(paymentIntents)
      .set({
        status: r.status,
        provider_ref: r.providerRef ?? null,
        checkout_url: r.checkoutUrl ?? null,
        checkout: { ...input.checkout, return_url: returnUrl },
        raw: (r.raw ?? null) as object | null,
        updated_at: new Date(),
      })
      .where(eq(paymentIntents.id, intent.id));
    return {
      provider: provider.id,
      status: r.status,
      intent_id: intent.id,
      checkout_url: r.checkoutUrl ?? null,
      instructions: r.instructions ?? null,
    };
  }

  /**
   * Ask the gateway how this payment stands. Never throws: a gateway that
   * can't be reached leaves the status as it was (we ask again later).
   */
  async verify(intent: IntentRow): Promise<PaymentIntentStatus> {
    const current = intent.status as PaymentIntentStatus;
    const provider = this.registry.get(intent.provider);
    if (!provider) return current;
    try {
      return await provider.getStatus({
        id: intent.id,
        providerRef: intent.provider_ref,
        amountCents: intent.amount_cents,
        currency: intent.currency,
      });
    } catch (err) {
      this.logger.warn(`Couldn't check ${intent.provider} payment ${intent.id}: ${(err as Error)?.message}`);
      return current;
    }
  }

  /**
   * Ask the gateway, and record what it says when the payment has ended.
   * Returns the intent's status afterwards.
   */
  async refresh(intent: IntentRow): Promise<PaymentIntentStatus> {
    const verified = await this.verify(intent);
    if (verified !== intent.status && (TERMINAL_INTENT_STATUS.has(verified) || verified === "pending")) {
      await this.applyStatus(intent.id, verified);
    }
    const [fresh] = await db.select({ status: paymentIntents.status }).from(paymentIntents).where(eq(paymentIntents.id, intent.id));
    return (fresh?.status ?? intent.status) as PaymentIntentStatus;
  }

  /**
   * A gateway's webhook or callback. The adapter authenticates it and says
   * which payment it is about; the outcome always comes from asking the
   * gateway itself, so a forged or replayed notice can't mark anything paid.
   */
  async handleWebhook(
    providerId: string,
    req: RawRequest,
  ): Promise<{ accepted: boolean; changed: boolean; intentId?: string }> {
    const provider = this.registry.get(providerId);
    if (!provider || !provider.implemented) throw new NotFoundException("We don't know this way of paying.");
    const result = await provider.handleWebhook(req);
    if (!result) return { accepted: false, changed: false };

    const [intent] = await db
      .select()
      .from(paymentIntents)
      .where(
        and(
          eq(paymentIntents.provider, provider.id),
          result.by === "intent_id"
            ? eq(paymentIntents.id, result.ref)
            : eq(paymentIntents.provider_ref, result.ref),
        ),
      )
      .limit(1);
    if (!intent) return { accepted: false, changed: false };
    const before = intent.status;
    const after = await this.refresh(intent);
    return { accepted: true, changed: after !== before, intentId: intent.id };
  }

  /**
   * Move an intent to a new status, at most once into a terminal state — or
   * from "expired" (our own timeout) to "succeeded", when the gateway says the
   * guest paid after all. On `succeeded` for an existing order the money is
   * recorded through PaymentService.create — the cashier's own settle path —
   * so the payments row, payment_status, reports, Z-report and sync all behave
   * exactly like a till payment. Idempotent:
   *   - the intent row is locked and a terminal status is never left, so a
   *     replayed notice is a no-op;
   *   - PaymentService.create itself refuses a second full payment for an
   *     order, so even a crash between the two writes can't double-pay.
   */
  async applyStatus(intentId: string, status: PaymentIntentStatus, raw?: unknown): Promise<boolean> {
    return db.transaction(async (tx) => {
      const [intent] = await tx
        .select()
        .from(paymentIntents)
        .where(eq(paymentIntents.id, intentId))
        .for("update");
      if (!intent) return false;
      const lateSuccess = intent.status === "expired" && status === "succeeded";
      if (TERMINAL_INTENT_STATUS.has(intent.status as PaymentIntentStatus) && !lateSuccess) return false;
      if (intent.status === status) return false;

      let extraRaw: Record<string, unknown> = lateSuccess ? { paid_after_expiry: true } : {};
      // A pay-first checkout has no order yet: GuestCheckoutService creates
      // it (and records the payment) once the intent has succeeded.
      if (status === "succeeded" && intent.order_id) {
        const [order] = await tx
          .select({
            total: orders.total_amount,
            business_id: orders.business_id,
            payment_status: orders.payment_status,
          })
          .from(orders)
          .where(eq(orders.id, intent.order_id))
          .limit(1);
        if (order?.payment_status === "paid") {
          // Paid at the till before the provider confirmed: the ledger keeps
          // one payment (PaymentService.create no-ops), but the guest was
          // charged twice — flag it so the owner can refund.
          extraRaw = { ...extraRaw, needs_refund: true, reason: "order_already_paid" };
          this.logger.warn(`Intent ${intentId} succeeded on an already-paid order ${intent.order_id}; flagged for refund.`);
        }
        await runWithTenant(
          {
            businessId: intent.business_id,
            branchId: intent.branch_id,
            scope: "branch",
            userId: null,
            username: null,
            role: null,
          },
          () =>
            this.payments.create(
              {
                order_id: intent.order_id,
                amount: Number(order?.total ?? 0),
                payment_method: intent.provider,
                processed_by: null,
                description: `Paid online (${this.registry.get(intent.provider)?.displayName ?? intent.provider})`,
              },
              // The guest paid, not a cashier (see GUEST_PAYMENT_SQL).
              { meta: guestPaymentMeta(intent.id) },
            ),
        );
      }

      await tx
        .update(paymentIntents)
        .set({
          status,
          raw: {
            ...((intent.raw ?? {}) as Record<string, unknown>),
            ...((raw ?? {}) as Record<string, unknown>),
            ...extraRaw,
          },
          updated_at: new Date(),
        })
        .where(eq(paymentIntents.id, intentId));
      this.logger.log(`Payment intent ${intentId}: ${intent.status} → ${status}`);
      return true;
    });
  }
}
