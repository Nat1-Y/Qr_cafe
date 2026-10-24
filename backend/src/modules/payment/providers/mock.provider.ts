import { createHmac, timingSafeEqual } from "crypto";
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
 * No money moves. Never run a real café on it.
 */

/** The online gateway pay-first checkouts use. Change when a real one is built. */
export const ONLINE_GATEWAY_ID = "mock" as const;

function secret(): string {
  return process.env.MOCK_GATEWAY_SECRET || "mock-gateway-secret";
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
    return payFirstOn(branchId);
  }

  async createIntent(input: CreateIntentInput): Promise<CreateIntentResult> {
    // The hosted checkout page; a same-origin path, so it works from any phone.
    return { status: "pending", providerRef: input.intentId, checkoutUrl: `/pay/test/${input.intentId}` };
  }

  async getStatus(intent: { id: string; providerRef: string | null }): Promise<PaymentIntentStatus> {
    return this.gateway.verify(intent.providerRef ?? intent.id);
  }

  async handleWebhook(req: RawRequest): Promise<WebhookResult | null> {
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
