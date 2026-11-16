import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { isProduction } from "../../../common/config/secrets";
import type {
  CreateIntentInput,
  CreateIntentResult,
  IntentRef,
  PaymentIntentStatus,
  PaymentProvider,
  RawRequest,
  WebhookResult,
} from "./payment-provider";

/**
 * A mock online payment gateway for development and tests. It runs a real
 * gateway's flow end to end:
 *   1. createIntent → a hosted checkout page: the web app's /pay/test/<ref>;
 *   2. the guest pays, cancels or fails there (MockGateway remembers which);
 *   3. "the gateway" calls our webhook with an HMAC-SHA256-signed body
 *      (`x-mock-signature`, keyed by MOCK_GATEWAY_SECRET);
 *   4. we verify the signature, then ask the gateway (getStatus) how the
 *      payment really ended before trusting it.
 * No money moves, and anyone can press "paid" on its checkout page. So it
 * only exists outside production — on a live server it is switched off (no
 * checkout, no webhook, no "complete" call) unless ALLOW_MOCK_PAYMENTS=true
 * is set on purpose (a demo server) — and it is only offered while no real
 * gateway (Chapa, EthSwitch) is switched on. Never run a real café on it.
 */

/** May the test gateway be used on this server at all? */
export function mockPaymentsAllowed(): boolean {
  return !isProduction() || process.env.ALLOW_MOCK_PAYMENTS === "true";
}

// The webhook is signed and checked inside this one process, so when no
// secret is configured a fresh random one per start is enough — and there is
// never a well-known default for someone to sign with.
const processSecret = randomBytes(32).toString("hex");

function secret(): string {
  return String(process.env.MOCK_GATEWAY_SECRET ?? "").trim() || processSecret;
}

export function signMockWebhook(rawBody: string): string {
  return createHmac("sha256", secret()).update(rawBody).digest("hex");
}

export type MockOutcome = "success" | "failed" | "cancelled";

/**
 * The gateway's side: how each test payment ended. In memory — a restart
 * forgets unfinished test payments, which then simply stay unpaid.
 */
export class MockGateway {
  private readonly outcomes = new Map<string, MockOutcome>();

  finish(ref: string, outcome: MockOutcome): void {
    if (!this.outcomes.has(ref)) this.outcomes.set(ref, outcome);
  }

  verify(ref: string): PaymentIntentStatus {
    const outcome = this.outcomes.get(ref);
    if (outcome === "success") return "succeeded";
    if (outcome === "failed") return "failed";
    if (outcome === "cancelled") return "cancelled";
    return "pending";
  }
}

export const mockGateway = new MockGateway();

export class MockGatewayProvider implements PaymentProvider {
  readonly id = "mock" as const;
  readonly displayName = "Online payment (test)";
  readonly implemented = true;
  readonly external = true;

  constructor(private readonly gateway: MockGateway = mockGateway) {}

  /** Allowed on this server; the registry offers it only while no real gateway is on. */
  async isEnabled(): Promise<boolean> {
    return mockPaymentsAllowed();
  }

  async createIntent(input: CreateIntentInput): Promise<CreateIntentResult> {
    // The hosted checkout page; a same-origin path, so it works from any phone.
    return { status: "pending", providerRef: input.intentId, checkoutUrl: `/pay/test/${input.intentId}` };
  }

  async getStatus(intent: IntentRef): Promise<PaymentIntentStatus> {
    return this.gateway.verify(intent.providerRef ?? intent.id);
  }

  async handleWebhook(req: RawRequest): Promise<WebhookResult | null> {
    if (!mockPaymentsAllowed()) return null;
    const raw = req.rawBody?.toString("utf8") ?? "";
    const given = String(req.headers["x-mock-signature"] ?? "");
    const expected = signMockWebhook(raw);
    if (!raw || given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) {
      return null;
    }
    let body: { reference?: unknown };
    try {
      body = JSON.parse(raw) as { reference?: unknown };
    } catch {
      return null;
    }
    const ref = String(body.reference ?? "");
    if (!ref) return null;
    // The caller asks the gateway (getStatus) how the payment really ended.
    return { ref, by: "intent_id", raw: { webhook: body } };
  }
}
