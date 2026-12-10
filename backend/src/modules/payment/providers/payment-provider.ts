// The contract every way of paying for a QR order implements. Guests pay
// online before their order goes in (a "pay at the counter" switch exists for
// testing only, off by default — see counter.provider.ts):
// a real gateway (Chapa, EthSwitch) on a live server, or the test gateway
// while developing. The registry, webhook/callback routes, intent bookkeeping
// and settlement are shared; each gateway is one adapter file in this folder.

/** "counter" is TESTING ONLY: order now, pay at the till (see counter.provider.ts). */
export type PaymentProviderId = "mock" | "chapa" | "ethswitch" | "transfer" | "counter";

export const PAYMENT_INTENT_STATUS = [
  "created",
  "pending",
  "succeeded",
  "failed",
  "cancelled",
  "expired",
] as const;
export type PaymentIntentStatus = (typeof PAYMENT_INTENT_STATUS)[number];

/**
 * Terminal states never move again — a late/replayed notice is ignored. The
 * one exception is "expired", which is our own decision (the guest took too
 * long), not the gateway's: if the gateway later says the money arrived, the
 * payment still counts (see PaymentIntentsService.applyStatus).
 */
export const TERMINAL_INTENT_STATUS: ReadonlySet<PaymentIntentStatus> = new Set([
  "succeeded",
  "failed",
  "cancelled",
  "expired",
]);

export interface CreateIntentInput {
  /** Our payment_intents.id — send it to the provider as the merchant reference. */
  intentId: string;
  orderId: string;
  orderNumber: number | null;
  amountCents: number;
  currency: string;
  customer?: { name?: string | null; phone?: string | null };
  returnUrl: string;
}

export interface CreateIntentResult {
  status: PaymentIntentStatus;
  /** The provider's own id for this payment, used to match notices. */
  providerRef?: string;
  /** Redirect flow (the gateway's hosted payment page). */
  checkoutUrl?: string;
  /** What to tell the guest (e.g. "Approve on your phone"). */
  instructions?: string;
  raw?: unknown;
}

/** The parts of an HTTP request a notice handler needs — raw bytes for signatures. */
export interface RawRequest {
  headers: Record<string, string | string[] | undefined>;
  rawBody: Buffer | undefined;
  body: unknown;
  /** Query string (gateways that call back with GET ?ref=…). */
  query?: Record<string, unknown>;
}

/** Which payment a gateway notice is about. Its status is re-checked with the gateway. */
export interface WebhookResult {
  /** Our payment_intents.id or the provider_ref — see `by`. */
  ref: string;
  by: "intent_id" | "provider_ref";
  raw?: unknown;
}

/** The payment as our side knows it, for asking the gateway how it ended. */
export interface IntentRef {
  id: string;
  providerRef: string | null;
  /** What the guest should have paid; a gateway reporting less never counts as paid. */
  amountCents?: number;
  currency?: string;
}

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  readonly displayName: string;
  /** Implemented and allowed to take money. */
  readonly implemented: boolean;
  /** Talks to an outside party, so each attempt is tracked as a payment_intents row. */
  readonly external: boolean;
  /** Switched on and fully set up (platform admin › Online payments). */
  isEnabled(branchId: string): Promise<boolean>;
  createIntent(input: CreateIntentInput): Promise<CreateIntentResult>;
  /** Ask the gateway how the payment stands. Throws when the gateway can't be reached. */
  getStatus(intent: IntentRef): Promise<PaymentIntentStatus>;
  /**
   * A webhook or callback from the gateway: which payment it is about.
   * MUST verify the provider's signature when the gateway signs its notices;
   * return null for anything unverified. Never trusted for the status — the
   * caller always asks the gateway (getStatus) before anything changes.
   */
  handleWebhook(req: RawRequest): Promise<WebhookResult | null>;
  /** Check the saved keys work (platform admin's "Test connection"). */
  testConnection?(): Promise<{ ok: boolean; message: string }>;
  refund?(intent: IntentRef, amountCents?: number): Promise<void>;
}

/** 1 ETB = 100 cents. Orders/payments store whole birr. */
export const birrToCents = (birr: number) => Math.round(birr * 100);
export const centsToBirr = (cents: number) => cents / 100;

/** Thrown when a gateway refuses or can't be reached; safe to show the guest. */
export class GatewayError extends Error {
  constructor(
    message: string,
    /** What the gateway actually said, for the server log. */
    readonly detail?: unknown,
  ) {
    super(message);
  }
}
