import { createHmac } from "crypto";
import { Logger } from "@nestjs/common";
import type { GatewayConfig, GatewayConfigService } from "./gateway-config.service";
import { gatewayRequest, safeEqual } from "./gateway-http";
import {
  GatewayError,
  type CreateIntentInput,
  type CreateIntentResult,
  type IntentRef,
  type PaymentIntentStatus,
  type PaymentProvider,
  type RawRequest,
  type WebhookResult,
} from "./payment-provider";

export const CHAPA_API_URL = "https://api.chapa.co/v1";

const CANT_OPEN = "We couldn't open the payment page. Please try again in a moment.";

/** Chapa's own words for how a payment ended → ours. */
function mapStatus(raw: unknown): PaymentIntentStatus {
  switch (String(raw ?? "").toLowerCase()) {
    case "success":
    case "successful":
      return "succeeded";
    case "failed":
      return "failed";
    case "cancelled":
    case "canceled":
    case "reversed":
    case "refunded":
      return "cancelled";
    default:
      return "pending";
  }
}

/** Chapa accepts a phone only as 09xxxxxxxx / 07xxxxxxxx. */
function chapaPhone(phone: string | null | undefined): string | null {
  const digits = String(phone ?? "").replace(/[\s-]/g, "").replace(/^\+?251/, "0");
  return /^0[79]\d{8}$/.test(digits) ? digits : null;
}

/**
 * Chapa — hosted checkout (redirect flow). Set up by the platform admin
 * (Platform › Online payments): secret key, optional webhook secret hash.
 *
 *   createIntent  POST /transaction/initialize  { amount, currency, tx_ref = our intent id,
 *                 return_url, callback_url } → redirect the guest to data.checkout_url.
 *   getStatus     GET  /transaction/verify/<tx_ref> → data.status / amount / currency.
 *   notices       Chapa's webhook (POST, signed when a secret hash is set) and its
 *                 callback_url (GET ?trx_ref=…). Either only tells us WHICH payment to
 *                 look at; the outcome always comes from getStatus with our secret key.
 */
export class ChapaProvider implements PaymentProvider {
  readonly id = "chapa" as const;
  readonly displayName = "Chapa";
  readonly implemented = true;
  readonly external = true;
  private readonly logger = new Logger("ChapaProvider");

  constructor(
    private readonly config: GatewayConfigService,
    private readonly apiUrl: string = CHAPA_API_URL,
  ) {}

  async isEnabled(): Promise<boolean> {
    return this.config.ready("chapa");
  }

  private async settings(): Promise<GatewayConfig> {
    const cfg = await this.config.get("chapa");
    if (!cfg.enabled || !this.config.isComplete(cfg)) {
      throw new GatewayError("Paying with Chapa isn't available right now.");
    }
    return cfg;
  }

  private headers(cfg: GatewayConfig): Record<string, string> {
    return { Authorization: `Bearer ${cfg.secrets.secret_key}`, "Content-Type": "application/json" };
  }

  async createIntent(input: CreateIntentInput): Promise<CreateIntentResult> {
    const cfg = await this.settings();
    const notice = await this.config.noticeUrls("chapa");
    const phone = chapaPhone(input.customer?.phone);
    const payload: Record<string, unknown> = {
      amount: (input.amountCents / 100).toFixed(2),
      currency: input.currency || "ETB",
      tx_ref: input.intentId,
      return_url: input.returnUrl,
      ...(notice ? { callback_url: notice.callback } : {}),
      ...(phone ? { phone_number: phone } : {}),
    };
    const res = await gatewayRequest(
      `${this.apiUrl}/transaction/initialize`,
      { method: "POST", headers: this.headers(cfg), body: JSON.stringify(payload) },
      "Chapa",
    );
    const data = (res.body?.data ?? null) as { checkout_url?: unknown } | null;
    const checkoutUrl = typeof data?.checkout_url === "string" ? data.checkout_url : "";
    if (res.status >= 300 || res.body?.status !== "success" || !/^https?:\/\//.test(checkoutUrl)) {
      this.logger.error(`Chapa refused to start payment ${input.intentId}: HTTP ${res.status} ${res.text.slice(0, 500)}`);
      throw new GatewayError(CANT_OPEN, res.body ?? res.text);
    }
    return { status: "pending", providerRef: input.intentId, checkoutUrl, raw: { initialized: res.body?.message ?? null } };
  }

  async getStatus(intent: IntentRef): Promise<PaymentIntentStatus> {
    const cfg = await this.config.get("chapa");
    // Switched off later: payments already started are still looked up.
    if (!cfg.secrets.secret_key) throw new GatewayError("Chapa isn't set up.");
    const txRef = intent.providerRef ?? intent.id;
    const res = await gatewayRequest(
      `${this.apiUrl}/transaction/verify/${encodeURIComponent(txRef)}`,
      { method: "GET", headers: this.headers(cfg) },
      "Chapa",
    );
    if (res.status === 401 || res.status === 403) {
      throw new GatewayError("Chapa didn't accept the secret key.", res.body ?? res.text);
    }
    const data = (res.body?.data ?? null) as { status?: unknown; amount?: unknown; currency?: unknown; tx_ref?: unknown } | null;
    // Not paid yet (Chapa doesn't know the reference until the guest pays).
    if (!data || res.status === 404) return "pending";
    if (res.status >= 300) throw new GatewayError("Chapa couldn't check the payment.", res.body ?? res.text);
    if (data.tx_ref != null && String(data.tx_ref) !== txRef) {
      this.logger.error(`Chapa answered for ${String(data.tx_ref)} when asked about ${txRef}`);
      return "pending";
    }
    const status = mapStatus(data.status);
    if (status === "succeeded" && intent.amountCents != null) {
      const paidCents = Math.round(Number(data.amount) * 100);
      const currency = String(data.currency ?? "").toUpperCase();
      if (!Number.isFinite(paidCents) || paidCents < intent.amountCents || (intent.currency && currency && currency !== intent.currency)) {
        this.logger.error(
          `Chapa payment ${txRef}: paid ${String(data.amount)} ${currency}, expected ${intent.amountCents / 100} ${intent.currency}. Not counted.`,
        );
        return "failed";
      }
    }
    return status;
  }

  /**
   * Chapa's webhook (POST, JSON with tx_ref) or callback (GET ?trx_ref=…).
   * With a webhook secret hash saved, a POST must carry a valid signature:
   *   x-chapa-signature = HMAC-SHA256(secret, payload)   or
   *   chapa-signature   = HMAC-SHA256(secret, secret).
   */
  async handleWebhook(req: RawRequest): Promise<WebhookResult | null> {
    const cfg = await this.config.get("chapa");
    if (!cfg.secrets.secret_key) return null;
    const body = (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>;
    const query = req.query ?? {};
    const isPost = req.rawBody != null && req.rawBody.length > 0;

    const hookSecret = cfg.secrets.webhook_secret;
    if (isPost && hookSecret) {
      const header = (name: string) => {
        const v = req.headers[name];
        return String(Array.isArray(v) ? v[0] : (v ?? ""));
      };
      const sign = (data: string) => createHmac("sha256", hookSecret).update(data).digest("hex");
      const xSig = header("x-chapa-signature");
      const chapaSig = header("chapa-signature");
      const raw = req.rawBody?.toString("utf8") ?? "";
      const ok =
        (xSig && (safeEqual(xSig, sign(raw)) || safeEqual(xSig, sign(JSON.stringify(body))))) ||
        (chapaSig && safeEqual(chapaSig, sign(hookSecret)));
      if (!ok) {
        this.logger.warn("Ignored a Chapa webhook with a missing or wrong signature.");
        return null;
      }
    }

    const ref = String(body.tx_ref ?? query.trx_ref ?? query.tx_ref ?? "").trim();
    if (!/^[0-9a-f-]{36}$/i.test(ref)) return null;
    return { ref, by: "intent_id", raw: { notice: isPost ? body.event ?? "webhook" : "callback" } };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const cfg = await this.config.get("chapa");
    if (!cfg.secrets.secret_key) return { ok: false, message: "Save the secret key first." };
    try {
      const res = await gatewayRequest(`${this.apiUrl}/banks`, { method: "GET", headers: this.headers(cfg) }, "Chapa");
      if (res.status === 401 || res.status === 403) return { ok: false, message: "Chapa didn't accept this secret key." };
      if (res.status >= 300) return { ok: false, message: `Chapa answered with an error (HTTP ${res.status}).` };
      const test = cfg.secrets.secret_key.startsWith("CHASECK_TEST");
      return { ok: true, message: test ? "Connected to Chapa (test key: no real money is taken)." : "Connected to Chapa." };
    } catch (err) {
      return { ok: false, message: (err as Error).message };
    }
  }
}
