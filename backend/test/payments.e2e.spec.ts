import { createHmac, timingSafeEqual } from "crypto";
import type { INestApplication } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { orders, payments, paymentIntents } from "../src/db/tables";
import { PaymentProviderRegistry } from "../src/modules/payment/providers/payment-provider.registry";
import {
  GatewayError,
  type CreateIntentInput,
  type CreateIntentResult,
  type IntentRef,
  type PaymentIntentStatus,
  type PaymentProvider,
  type RawRequest,
  type WebhookResult,
} from "../src/modules/payment/providers/payment-provider";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch } from "./helpers/fixtures";
import { guest } from "./helpers/guest";

const SECRET = "fake-webhook-secret";
const sign = (raw: string) => createHmac("sha256", SECRET).update(raw).digest("hex");

/**
 * Stands in for a real adapter: signs webhooks with HMAC like Chapa does, and
 * — like a real gateway — is the only source of truth for how a payment ended
 * (getStatus). A webhook only names the payment.
 */
class FakeSignedProvider implements PaymentProvider {
  readonly id = "chapa" as const;
  readonly displayName = "Fake Chapa";
  readonly implemented = true;
  readonly external = true;
  calls = 0;
  failStart = false;
  /** What the gateway says about each payment (by provider ref). */
  readonly outcomes = new Map<string, PaymentIntentStatus>();
  async isEnabled() {
    return true;
  }
  async createIntent(input: CreateIntentInput): Promise<CreateIntentResult> {
    this.calls++;
    if (this.failStart) throw new GatewayError("We couldn't open the payment page. Please try again in a moment.", "HTTP 500");
    return { status: "pending", providerRef: `ref-${input.intentId}`, checkoutUrl: `https://pay.example/${input.intentId}` };
  }
  async getStatus(intent: IntentRef): Promise<PaymentIntentStatus> {
    return this.outcomes.get(intent.providerRef ?? "") ?? "pending";
  }
  async handleWebhook(req: RawRequest): Promise<WebhookResult | null> {
    const given = String(req.headers["x-fake-signature"] ?? "");
    const raw = req.rawBody?.toString("utf8") ?? "";
    const expected = sign(raw);
    if (given.length !== expected.length || !timingSafeEqual(Buffer.from(given), Buffer.from(expected))) return null;
    const body = JSON.parse(raw) as { ref: string };
    return { ref: body.ref, by: "provider_ref" };
  }
}

let app: INestApplication;
let A: BranchFixture;
let g: ReturnType<typeof guest>;

function webhook(body: Record<string, unknown>, signature?: string) {
  const raw = JSON.stringify(body);
  return g
    .http()
    .post("/api/public/payments/chapa/webhook")
    .set("Content-Type", "application/json")
    .set("x-fake-signature", signature ?? sign(raw))
    .send(raw);
}

beforeAll(async () => {
  ({ app } = await startApp());
  g = guest(app);
  A = await seedBranch();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(() => resetRateLimits(app));

describe("payment providers", () => {
  it("online gateways, plus a 'pay at the counter' testing switch that is off by default; unknown ones 404", async () => {
    const reg = app.get(PaymentProviderRegistry);
    const described = await reg.describe(A.branchId);
    expect(described.map((p) => p.id).sort()).toEqual(["chapa", "counter", "ethswitch", "mock", "transfer"]);
    // Nothing real is set up: only the test gateway is offered (outside production).
    expect(described.filter((p) => p.enabled).map((p) => p.id)).toEqual(["mock"]);
    expect(await reg.enabledOptions(A.branchId)).toEqual([{ id: "mock", name: "Online payment (test)" }]);
    // The counter is there but off; it has no outside party, so it takes no notices.
    expect(described.find((p) => p.id === "counter")).toMatchObject({ enabled: false, test: true });
    expect((await g.http().post("/api/public/payments/counter/webhook").send({ status: "succeeded" }).expect(200)).body).toEqual({ received: false });

    for (const gone of ["telebirr", "cbe_birr", "paypal"]) {
      await g.http().post(`/api/public/payments/${gone}/webhook`).send({ status: "succeeded" }).expect(404);
    }
    // Real gateways that aren't set up ignore notices.
    const ignored = await g.http().post("/api/public/payments/chapa/webhook").send({ tx_ref: "x" }).expect(200);
    expect(ignored.body).toEqual({ received: false });
  });

  describe("with a signed provider plugged in", () => {
    const fake = new FakeSignedProvider();
    let original: PaymentProvider | null;

    beforeAll(() => {
      const reg = app.get(PaymentProviderRegistry);
      original = reg.get("chapa");
      reg.register(fake);
    });
    afterAll(() => {
      if (original) app.get(PaymentProviderRegistry).register(original);
    });

    async function startIntent() {
      const s = await g.startSession(A);
      const res = await g.checkout(A, s, { items: [{ menu_item_id: A.items.macchiato, quantity: 2 }] }).expect(201);
      const intentId = res.body.data.intent_id as string;
      const [intent] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intentId));
      const orderId = (intent.checkout as { client_order_id: string }).client_order_id;
      return { s, started: res.body.data, intentId, orderId, ref: `ref-${intentId}` };
    }

    it("a real gateway replaces the test one: guests are sent to it", async () => {
      expect(await app.get(PaymentProviderRegistry).enabledOptions(A.branchId)).toEqual([{ id: "chapa", name: "Fake Chapa" }]);
      const { started } = await startIntent();
      expect(started).toMatchObject({ provider: "chapa", status: "pending", checkout_url: expect.stringContaining("pay.example") });
      // The mock gateway is no longer accepted.
      const s = await g.startSession(A);
      expect((await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }], provider: "mock" })).status).toBe(400);
    });

    it("a replayed webhook never pays twice", async () => {
      const { orderId, ref, intentId } = await startIntent();
      fake.outcomes.set(ref, "succeeded");

      const first = await webhook({ ref }).expect(200);
      expect(first.body).toEqual({ received: true });
      await webhook({ ref }).expect(200);
      // A late contradictory answer from the gateway is ignored too.
      fake.outcomes.set(ref, "failed");
      await webhook({ ref }).expect(200);

      const pays = await db.select().from(payments).where(eq(payments.order_id, orderId));
      expect(pays).toHaveLength(1);
      expect(pays[0]).toMatchObject({ status: "paid", payment_method: "chapa", amount: 120 });
      const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
      // Paid online and still open for the kitchen.
      expect(o).toMatchObject({ status: "pending", payment_status: "paid", source: "qr" });
      expect(o.meta).toMatchObject({ paid_online: true, payment_provider: "chapa" });
      const [intent] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intentId));
      expect(intent).toMatchObject({ status: "succeeded", amount_cents: 12000, provider_ref: ref, order_id: orderId });
    });

    it("the webhook body is never trusted: only the gateway's own answer counts", async () => {
      const { orderId, ref, intentId } = await startIntent();
      // The notice is properly signed but the gateway says it isn't paid.
      const res = await webhook({ ref, status: "succeeded" }).expect(200);
      expect(res.body).toEqual({ received: true });
      expect(await db.select().from(orders).where(eq(orders.id, orderId))).toHaveLength(0);
      const [intent] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intentId));
      expect(intent).toMatchObject({ status: "pending", order_id: null });
    });

    it("five concurrent replays still record exactly one order and one payment", async () => {
      const { orderId, ref } = await startIntent();
      fake.outcomes.set(ref, "succeeded");
      await Promise.all(Array.from({ length: 5 }, () => webhook({ ref })));
      expect(await db.select().from(orders).where(eq(orders.id, orderId))).toHaveLength(1);
      expect(await db.select().from(payments).where(eq(payments.order_id, orderId))).toHaveLength(1);
    });

    it("an unsigned or forged webhook changes nothing", async () => {
      const { orderId, ref, intentId } = await startIntent();
      fake.outcomes.set(ref, "succeeded");
      const forged = await webhook({ ref }, sign("something else"));
      expect(forged.body).toEqual({ received: false });
      expect(await db.select().from(orders).where(eq(orders.id, orderId))).toHaveLength(0);
      expect(await db.select().from(payments).where(eq(payments.order_id, orderId))).toHaveLength(0);
      const [intent] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intentId));
      expect(intent.status).toBe("pending");
    });

    it("a gateway that can't start a payment charges nothing and leaves nothing open", async () => {
      fake.failStart = true;
      try {
        const s = await g.startSession(A);
        const res = await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
        expect(res.status).toBe(503);
        expect(res.body.message).toMatch(/couldn't open the payment page/);
        const rows = await db.select().from(paymentIntents).where(eq(paymentIntents.branch_id, A.branchId));
        const failed = rows.filter((r) => (r.raw as { start_failed?: boolean } | null)?.start_failed);
        expect(failed).toHaveLength(1);
        expect(failed[0]).toMatchObject({ status: "failed", order_id: null });
      } finally {
        fake.failStart = false;
      }
    });
  });
});
