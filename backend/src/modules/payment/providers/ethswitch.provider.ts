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

const CANT_OPEN = "We couldn't open the payment page. Please try again in a moment.";

/** ISO 4217 numeric codes the gateway expects. */
const CURRENCY_CODES: Record<string, string> = { ETB: "230", USD: "840" };

/** Our intent id (a UUID) as the gateway's order number: 32 characters, no dashes. */
export function ethswitchOrderNumber(intentId: string): string {
  return intentId.replace(/-/g, "");
}

/**
 * The gateway's orderStatus → ours.
 *   0 registered, not paid · 1 pre-authorised (not captured) · 2 paid ·
 *   3 reversed · 4 refunded · 5 waiting for card authentication · 6 declined
 */
function mapOrderStatus(raw: unknown): PaymentIntentStatus {
  switch (Number(raw)) {
    case 2:
      return "succeeded";
    case 3:
    case 4:
      return "cancelled";
    case 6:
      return "failed";
    default:
      return "pending";
  }
}

/**
 * EthSwitch (National Payment Gateway) — hosted card/bank payment page,
 * through the gateway's e-commerce REST API (register.do /
 * getOrderStatusExtended.do, form-encoded, merchant API username + password).
 * Set up by the platform admin (Platform › Online payments): the API address
 * EthSwitch gives with the merchant account, the API username and password,
 * and optionally the callback checksum key.
 *
 *   createIntent  register.do  orderNumber = our intent id (no dashes), amount in
 *                 cents, currency 230 (ETB), returnUrl/failUrl → redirect to formUrl.
 *   getStatus     getOrderStatusExtended.do  orderId → orderStatus (2 = paid).
 *   notices       the gateway's callback (mdOrder, orderNumber, operation, status,
 *                 checksum). It only says WHICH payment to look at; the outcome
 *                 always comes from getStatus.
 */
export class EthSwitchProvider implements PaymentProvider {
  readonly id = "ethswitch" as const;
  readonly displayName = "EthSwitch";
  readonly implemented = true;
  readonly external = true;
  private readonly logger = new Logger("EthSwitchProvider");

  constructor(private readonly config: GatewayConfigService) {}

  async isEnabled(): Promise<boolean> {
    return this.config.ready("ethswitch");
  }

  private async call(cfg: GatewayConfig, method: string, params: Record<string, string>) {
    const form = new URLSearchParams({
      userName: cfg.fields.username ?? "",
      password: cfg.secrets.password ?? "",
      ...params,
    });
    return gatewayRequest(
      `${String(cfg.fields.api_url).replace(/\/+$/, "")}/${method}`,
      { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: form.toString() },
      "EthSwitch",
    );
  }

  async createIntent(input: CreateIntentInput): Promise<CreateIntentResult> {
    const cfg = await this.config.get("ethswitch");
    if (!cfg.enabled || !this.config.isComplete(cfg)) {
      throw new GatewayError("Paying with EthSwitch isn't available right now.");
    }
    const currency = CURRENCY_CODES[(input.currency || "ETB").toUpperCase()];
    if (!currency) throw new GatewayError(CANT_OPEN, `Unsupported currency ${input.currency}`);
    // The callback address is set on the gateway's side by EthSwitch (the
    // admin page shows it); without callbacks, payments are still confirmed
    // when the guest returns and by the background check.
    const res = await this.call(cfg, "register.do", {
      orderNumber: ethswitchOrderNumber(input.intentId),
      amount: String(input.amountCents),
      currency,
      returnUrl: input.returnUrl,
      failUrl: input.returnUrl,
      description: input.orderNumber != null ? `Order ${input.orderNumber}` : "Cafe order",
      language: "en",
    });
    const orderId = typeof res.body?.orderId === "string" ? res.body.orderId : "";
    const formUrl = typeof res.body?.formUrl === "string" ? res.body.formUrl : "";
    const errorCode = String(res.body?.errorCode ?? "0");
    if (res.status >= 300 || errorCode !== "0" || !orderId || !/^https?:\/\//.test(formUrl)) {
      this.logger.error(`EthSwitch refused to start payment ${input.intentId}: HTTP ${res.status} ${res.text.slice(0, 500)}`);
      throw new GatewayError(CANT_OPEN, res.body ?? res.text);
    }
    return { status: "pending", providerRef: orderId, checkoutUrl: formUrl };
  }

  async getStatus(intent: IntentRef): Promise<PaymentIntentStatus> {
    const cfg = await this.config.get("ethswitch");
    if (!cfg.fields.api_url || !cfg.fields.username || !cfg.secrets.password) {
      throw new GatewayError("EthSwitch isn't set up.");
    }
    // Registration never finished: there's nothing at the gateway to pay.
    if (!intent.providerRef) return "pending";
    const res = await this.call(cfg, "getOrderStatusExtended.do", { orderId: intent.providerRef, language: "en" });
    const body = res.body ?? {};
    const errorCode = String(body.errorCode ?? "0");
    if (res.status >= 300 || !res.body) throw new GatewayError("EthSwitch couldn't check the payment.", res.text.slice(0, 500));
    // 6 = the gateway doesn't know this order (yet).
    if (errorCode === "6") return "pending";
    if (errorCode !== "0") throw new GatewayError("EthSwitch couldn't check the payment.", body);

    const orderNumber = String(body.orderNumber ?? "");
    if (orderNumber && orderNumber !== ethswitchOrderNumber(intent.id)) {
      this.logger.error(`EthSwitch order ${intent.providerRef} belongs to ${orderNumber}, not intent ${intent.id}.`);
      return "pending";
    }
    const status = mapOrderStatus(body.orderStatus);
    if (status === "succeeded" && intent.amountCents != null) {
      const paid = Number(body.amount);
      const currency = String(body.currency ?? "");
      const expectedCurrency = CURRENCY_CODES[(intent.currency || "ETB").toUpperCase()];
      if (!Number.isFinite(paid) || paid < intent.amountCents || (currency && expectedCurrency && currency !== expectedCurrency)) {
        this.logger.error(
          `EthSwitch payment ${intent.providerRef}: paid ${String(body.amount)} (${currency}), expected ${intent.amountCents}. Not counted.`,
        );
        return "failed";
      }
    }
    return status;
  }

  /**
   * The gateway's callback (GET or POST): mdOrder = its order id. With a
   * checksum key saved, the callback's checksum must match:
   * HMAC-SHA256(key, "name;value;" for every parameter but checksum, sorted by name).
   */
  async handleWebhook(req: RawRequest): Promise<WebhookResult | null> {
    const cfg = await this.config.get("ethswitch");
    if (!cfg.fields.api_url) return null;
    const params: Record<string, string> = {};
    for (const src of [req.query ?? {}, (req.body && typeof req.body === "object" ? req.body : {}) as Record<string, unknown>]) {
      for (const [k, v] of Object.entries(src)) {
        if (typeof v === "string" || typeof v === "number") params[k] = String(v);
      }
    }
    const key = cfg.secrets.callback_secret;
    if (key) {
      const given = String(params.checksum ?? "").toUpperCase();
      const signed = Object.keys(params)
        .filter((k) => k !== "checksum" && k !== "sign_alias")
        .sort()
        .map((k) => `${k};${params[k]};`)
        .join("");
      const expected = createHmac("sha256", key).update(signed).digest("hex").toUpperCase();
      if (!given || !safeEqual(given, expected)) {
        this.logger.warn("Ignored an EthSwitch callback with a missing or wrong checksum.");
        return null;
      }
    }
    const ref = String(params.mdOrder ?? params.orderId ?? "").trim();
    if (!ref || ref.length > 128) return null;
    return { ref, by: "provider_ref", raw: { notice: params.operation ?? "callback" } };
  }

  async testConnection(): Promise<{ ok: boolean; message: string }> {
    const cfg = await this.config.get("ethswitch");
    if (!cfg.fields.api_url || !cfg.fields.username || !cfg.secrets.password) {
      return { ok: false, message: "Save the API address, username and password first." };
    }
    try {
      // Ask about an order that can't exist: "unknown order" means the
      // address and credentials work; "access denied" means they don't.
      const res = await this.call(cfg, "getOrderStatusExtended.do", { orderId: "00000000-0000-0000-0000-000000000000" });
      if (!res.body) return { ok: false, message: `EthSwitch didn't answer as expected (HTTP ${res.status}). Check the API address.` };
      const code = String(res.body.errorCode ?? "");
      if (code === "5") return { ok: false, message: "EthSwitch didn't accept the username or password." };
      if (code === "6" || code === "0") return { ok: true, message: "Connected to EthSwitch." };
      return { ok: false, message: `EthSwitch answered: ${String(res.body.errorMessage ?? `error ${code}`)}` };
    } catch (err) {
      return { ok: false, message: (err as Error).message };
    }
  }
}
