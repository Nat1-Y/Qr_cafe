import { createHmac, randomBytes, timingSafeEqual } from "crypto";
import { isProduction } from "../../../common/config/secrets";
import { and, eq } from "drizzle-orm";
import { db } from "../../../db/drizzle";
import { systemSettings } from "../../../db/tables/system-settings.table";
import { QR_SETTING_KEYS } from "../../../common/qr/qr-settings";
import type {
  CreateIntentInput,
  CreateIntentResult,
  PaymentIntentStatus,
  PaymentProvider,
  RawRequest,
  WebhookResult,
} from "./payment-provider";

/**
 * A mock online payment gateway, standing in until a real one (Chapa,
 * Telebirr, …) is plugged in. It runs a real gateway's flow end to end, so
 * swapping it out changes one adapter and nothing else:
 *   1. createIntent → a hosted checkout page: the web app's /pay/test/<ref>;
 *   2. the guest pays, cancels or fails there (MockGateway remembers which);
 *   3. "the gateway" calls our webhook with an HMAC-SHA256-signed body
 *      (`x-mock-signature`, keyed by MOCK_GATEWAY_SECRET);
 *   4. we verify the signature, then ask the gateway (getStatus) how the
 *      payment really ended before trusting it.
 * No money moves, and anyone can press "paid" on its checkout page. So it
 * only exists outside production: on a live server it is switched off — no
 * checkout, no webhook, no "complete" call — unless ALLOW_MOCK_PAYMENTS=true
 * is set on purpose (a demo server). Never run a real café on it.
 */

/** The online gateway pay-first checkouts use. Change when a real one is built. */
export const ONLINE_GATEWAY_ID = "mock" as const;

/** May the test gateway be used on this server at all? */
export function mockPaymentsAllowed(): boolean {
  return !isProduction() || process.env.ALLOW_MOCK_PAYMENTS === "true";
}

/**
 * Is there a way for guests to pay online before ordering? Today the only
 * online gateway is the test one, so on a live server the answer is no and
 * "pay first" stays off (guests order and pay at the counter) until a real
 * gateway is built and ONLINE_GATEWAY_ID points at it.
 */
export function onlinePaymentsReady(): boolean {
  return mockPaymentsAllowed();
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

/** On when the owner chose "guests pay online before ordering". */
async function payFirstOn(branchId: string): Promise<boolean> {
  const [row] = await db
    .select({ value: systemSettings.value })
    .from(systemSettings)
    .where(and(eq(systemSettings.branch_id, branchId), eq(systemSettings.key, QR_SETTING_KEYS.payFirst)))
    .limit(1);
  return row?.value === "true";
}

export class MockGatewayProvider implements PaymentProvider {
  readonly id = "mock" as const;
  readonly displayName = "Online payment (test)";
  readonly implemented = true;
  readonly external = true;

  constructor(private readonly gateway: MockGateway = mockGateway) {}

  async isEnabled(branchId: string): Promise<boolean> {
    return mockPaymentsAllowed() && (await payFirstOn(branchId));
  }

  async createIntent(input: CreateIntentInput): Promise<CreateIntentResult> {
    // The hosted checkout page; a same-origin path, so it works from any phone.
    return { status: "pending", providerRef: input.intentId, checkoutUrl: `/pay/test/${input.intentId}` };
  }

  async getStatus(intent: { id: string; providerRef: string | null }): Promise<PaymentIntentStatus> {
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
    // Never trust the body alone: ask the gateway how the payment really ended.
    const status = await this.getStatus({ id: ref, providerRef: ref });
    if (status === "pending") return null;
    return { ref, by: "intent_id", status, raw: { webhook: body } };
  }
}
