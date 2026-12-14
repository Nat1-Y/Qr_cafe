// The background check keeps guest payments moving when nobody is looking:
// a guest who paid and closed the page still gets their order (exactly once),
// unpaid checkouts are given up on, a payment that arrives after we gave up
// still counts, and paying twice for one basket never makes two orders.
import { randomUUID } from "crypto";
import type { INestApplication } from "@nestjs/common";
import { eq, like } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { orders, payments, paymentIntents, platformSettings } from "../src/db/tables";
import { mockGateway } from "../src/modules/payment/providers/mock.provider";
import { PaymentIntentsService } from "../src/modules/payment/providers/payment-intents.service";
import { GatewayConfigService } from "../src/modules/payment/providers/gateway-config.service";
import { CheckoutReconciler } from "../src/modules/customer/checkout-reconciler.service";
import { GuestCheckoutService } from "../src/modules/customer/guest-checkout.service";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch } from "./helpers/fixtures";
import { guest } from "./helpers/guest";

let app: INestApplication;
let A: BranchFixture;
let g: ReturnType<typeof guest>;

const runOnce = () => app.get(CheckoutReconciler).runOnce();
const intentRow = async (id: string) => (await db.select().from(paymentIntents).where(eq(paymentIntents.id, id)))[0];
const ordersFor = (id: string) => db.select().from(orders).where(eq(orders.id, id));
const paymentsFor = (id: string) => db.select().from(payments).where(eq(payments.order_id, id));

/** Move a checkout back in time (as a real clock would), e.g. past the 30-minute limit. */
const age = (intentId: string, minutes: number) =>
  db.update(paymentIntents).set({ created_at: new Date(Date.now() - minutes * 60_000) }).where(eq(paymentIntents.id, intentId));

async function startCheckout(s: string, clientOrderId = randomUUID()) {
  const res = await g.checkout(A, s, { client_order_id: clientOrderId, items: [{ menu_item_id: A.items.macchiato, quantity: 1 }] }).expect(201);
  return { intentId: res.body.data.intent_id as string, orderId: clientOrderId, data: res.body.data };
}

beforeAll(async () => {
  ({ app } = await startApp());
  g = guest(app);
  // No real gateway switched on: guests pay through the test gateway.
  await db.delete(platformSettings).where(like(platformSettings.key, "payment%"));
  app.get(GatewayConfigService).invalidate();
  A = await seedBranch({ name: "Reconcile Café" });
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(() => resetRateLimits(app));

describe("the background payment check", () => {
  it("places the order for a guest who paid and never came back — once", async () => {
    const s = await g.startSession(A);
    const { intentId, orderId } = await startCheckout(s);
    // The gateway knows it's paid; no notice reached us and the guest left.
    mockGateway.finish(intentId, "success");
    expect(await ordersFor(orderId)).toHaveLength(0);

    expect(await runOnce()).toBeGreaterThanOrEqual(1);
    const [order] = await ordersFor(orderId);
    expect(order).toMatchObject({ source: "qr", status: "pending", payment_status: "paid" });
    expect(order.meta).toMatchObject({ paid_online: true, payment_provider: "mock", payment_intent_id: intentId });
    expect(await intentRow(intentId)).toMatchObject({ status: "succeeded", order_id: orderId });

    await runOnce();
    await runOnce();
    expect(await ordersFor(orderId)).toHaveLength(1);
    expect(await paymentsFor(orderId)).toHaveLength(1);

    // When the guest does come back, they see their order.
    const back = (await g.checkoutStatus(A, s, intentId).expect(200)).body.data;
    expect(back).toMatchObject({ status: "succeeded", order: { id: orderId, paid: true } });
  });

  it("leaves open payments alone, and gives up on unpaid ones after 30 minutes", async () => {
    const s = await g.startSession(A);
    const fresh = await startCheckout(s);
    const stale = await startCheckout(s);
    await age(stale.intentId, 40);
    await runOnce();
    expect((await intentRow(fresh.intentId)).status).toBe("pending");
    expect((await intentRow(stale.intentId)).status).toBe("expired");
    expect(await ordersFor(stale.orderId)).toHaveLength(0);
    expect((await g.checkoutStatus(A, s, stale.intentId).expect(200)).body.data).toEqual({ status: "expired", order: null, needs_help: false, checkout_url: null });
  });

  it("a payment that goes through after we gave up still becomes its order", async () => {
    const s = await g.startSession(A);
    const { intentId, orderId } = await startCheckout(s);
    await age(intentId, 45);
    await runOnce();
    expect((await intentRow(intentId)).status).toBe("expired");

    // The bank finally confirms.
    mockGateway.finish(intentId, "success");
    await runOnce();
    const intent = await intentRow(intentId);
    expect(intent).toMatchObject({ status: "succeeded", order_id: orderId });
    expect(intent.raw).toMatchObject({ paid_after_expiry: true });
    expect(await ordersFor(orderId)).toHaveLength(1);
    expect(await paymentsFor(orderId)).toHaveLength(1);
  });

  it("the guest returning to a payment that went through late sees their order, too", async () => {
    const s = await g.startSession(A);
    const { intentId, orderId } = await startCheckout(s);
    await age(intentId, 35);
    expect((await g.checkoutStatus(A, s, intentId).expect(200)).body.data.status).toBe("expired");
    mockGateway.finish(intentId, "success");
    const back = (await g.checkoutStatus(A, s, intentId).expect(200)).body.data;
    expect(back).toMatchObject({ status: "succeeded", order: { id: orderId } });
    expect(await ordersFor(orderId)).toHaveLength(1);
  });

  it("pressing pay again for a basket that was paid late picks that payment up instead of charging again", async () => {
    const s = await g.startSession(A);
    const first = await startCheckout(s);
    await age(first.intentId, 40);
    await runOnce();
    expect((await intentRow(first.intentId)).status).toBe("expired");
    mockGateway.finish(first.intentId, "success");

    const again = await g
      .checkout(A, s, { client_order_id: first.orderId, items: [{ menu_item_id: A.items.macchiato, quantity: 1 }] })
      .expect(201);
    expect(again.body.data).toMatchObject({ intent_id: first.intentId, status: "succeeded", checkout_url: null });
    expect(await ordersFor(first.orderId)).toHaveLength(1);
    const intents = await db.select().from(paymentIntents).where(eq(paymentIntents.customer_session_id, (await intentRow(first.intentId)).customer_session_id!));
    expect(intents.filter((i) => (i.checkout as { client_order_id: string }).client_order_id === first.orderId)).toHaveLength(1);
  });

  it("the same basket paid twice makes one order; the second payment is flagged for a refund", async () => {
    const s = await g.startSession(A);
    const first = await startCheckout(s);
    await age(first.intentId, 40);
    await runOnce();
    expect((await intentRow(first.intentId)).status).toBe("expired");

    // The guest starts again with the same basket and pays.
    const second = await startCheckout(s, first.orderId);
    expect(second.intentId).not.toBe(first.intentId);
    await g.pay(second.intentId).expect(200);
    expect(await intentRow(second.intentId)).toMatchObject({ status: "succeeded", order_id: first.orderId });

    // …and the first, given-up-on page was paid too.
    mockGateway.finish(first.intentId, "success");
    await runOnce();
    const dup = await intentRow(first.intentId);
    expect(dup.status).toBe("succeeded");
    expect(dup.order_id).toBeNull();
    expect(dup.raw).toMatchObject({ needs_refund: true, reason: "paid_twice", first_payment: second.intentId });
    expect(await ordersFor(first.orderId)).toHaveLength(1);
    expect(await paymentsFor(first.orderId)).toHaveLength(1);
    // That guest is told staff will help (and refund).
    expect((await g.checkoutStatus(A, s, first.intentId).expect(200)).body.data).toEqual({ status: "succeeded", order: null, needs_help: true, checkout_url: null });
  });

  it("two payments for the same basket confirmed at the same moment still make one order and flag one refund", async () => {
    const s = await g.startSession(A);
    const first = await startCheckout(s);
    await age(first.intentId, 40);
    await runOnce();
    const second = await startCheckout(s, first.orderId);
    expect(second.intentId).not.toBe(first.intentId);

    // Both were paid, and both confirmations land together.
    const intents = app.get(PaymentIntentsService);
    mockGateway.finish(first.intentId, "success");
    mockGateway.finish(second.intentId, "success");
    await intents.applyStatus(first.intentId, "succeeded");
    await intents.applyStatus(second.intentId, "succeeded");
    const checkout = app.get(GuestCheckoutService);
    await Promise.all([checkout.fulfill(first.intentId), checkout.fulfill(second.intentId), checkout.fulfill(first.intentId)]);

    const rows = [await intentRow(first.intentId), await intentRow(second.intentId)];
    const linked = rows.filter((r) => r.order_id === first.orderId);
    const flagged = rows.filter((r) => (r.raw as { needs_refund?: boolean } | null)?.needs_refund === true);
    expect(linked).toHaveLength(1);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].raw).toMatchObject({ reason: "paid_twice", first_payment: linked[0].id });
    expect(await ordersFor(first.orderId)).toHaveLength(1);
    expect(await paymentsFor(first.orderId)).toHaveLength(1);
  });

  it("a double tap on Pay opens one payment, not two", async () => {
    const s = await g.startSession(A);
    const clientOrderId = randomUUID();
    const body = { client_order_id: clientOrderId, items: [{ menu_item_id: A.items.macchiato, quantity: 1 }] };
    const [a, b] = await Promise.all([g.checkout(A, s, body), g.checkout(A, s, body)]);
    expect(a.status).toBe(201);
    expect(b.status).toBe(201);
    expect(a.body.data.intent_id).toBe(b.body.data.intent_id);
    const open = await db.select().from(paymentIntents).where(eq(paymentIntents.customer_session_id, (await intentRow(a.body.data.intent_id)).customer_session_id!));
    expect(open.filter((i) => (i.checkout as { client_order_id?: string } | null)?.client_order_id === clientOrderId)).toHaveLength(1);
  });

  it("finishes a paid checkout that stopped before becoming an order", async () => {
    const s = await g.startSession(A);
    const { intentId, orderId } = await startCheckout(s);
    mockGateway.finish(intentId, "success");
    // Recorded as paid, then the server stopped before placing the order.
    await app.get(PaymentIntentsService).applyStatus(intentId, "succeeded");
    expect(await intentRow(intentId)).toMatchObject({ status: "succeeded", order_id: null });
    await runOnce();
    expect(await intentRow(intentId)).toMatchObject({ status: "succeeded", order_id: orderId });
    expect(await ordersFor(orderId)).toHaveLength(1);
    expect(await paymentsFor(orderId)).toHaveLength(1);
  });

  it("never overlaps itself", async () => {
    const r = app.get(CheckoutReconciler);
    const [a, b] = await Promise.all([r.runOnce(), r.runOnce()]);
    expect(Math.min(a, b)).toBe(0);
  });
});
