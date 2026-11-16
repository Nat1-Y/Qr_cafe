import type { GatewayConfigService } from "./gateway-config.service";
import type {
  CreateIntentResult,
  PaymentIntentStatus,
  PaymentProvider,
  WebhookResult,
} from "./payment-provider";

/**
 * TESTING ONLY — "Pay at the counter". Switched on by the platform admin
 * (Platform › Online payments), off by default. No money moves here and no
 * payment attempt is recorded: a guest who picks it sends the order straight
 * away, unpaid (GuestCheckoutService → CustomerOrderService.placeUnpaid), it
 * prints like any QR order, and the cashier takes the money at the Till as for
 * a waiter's order (PaymentService.create), so reports are unchanged.
 */
export class CounterProvider implements PaymentProvider {
  readonly id = "counter" as const;
  readonly displayName = "Pay at the counter";
  readonly implemented = true;
  readonly external = false;

  constructor(private readonly config: GatewayConfigService) {}

  async isEnabled(): Promise<boolean> {
    return this.config.counterEnabled();
  }

  async createIntent(): Promise<CreateIntentResult> {
    // Never used: counter orders don't go through a payment attempt.
    throw new Error("Paying at the counter needs no payment page.");
  }

  async getStatus(): Promise<PaymentIntentStatus> {
    // Settlement happens at the till; the order's payment_status is the truth.
    return "pending";
  }

  async handleWebhook(): Promise<WebhookResult | null> {
    return null; // no outside party, so nothing calls back
  }
}
