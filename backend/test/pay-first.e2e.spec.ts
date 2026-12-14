import { randomUUID } from "crypto";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { orders, payments, paymentIntents } from "../src/db/tables";
import { OrderService } from "../src/modules/order/order.service";
import { mockGateway, signMockWebhook } from "../src/modules/payment/providers/mock.provider";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
const http = () => request(app.getHttpServer());
const ORIGIN = "http://localhost:3000";

const session = async (f: BranchFixture) => (await http().get(`/api/public/c/${f.cafeToken}`).expect(200)).body.data.session.token as string;

function checkout(f: BranchFixture, s: string, extra: Record<string, unknown> = {}) {
  return http()
    .post(`/api/public/c/${f.cafeToken}/checkout`)
    .set("X-Customer-Session", s)
    .send({
      client_order_id: randomUUID(),
      table_id: f.tableId,
      items: [
        { menu_item_id: f.items.macchiato, quantity: 2, note: "No sugar" },
        { menu_item_id: f.items.firfir, quantity: 1 },
      ],
      return_url: `${ORIGIN}/c/${f.cafeToken}`,
      ...extra,
    });
}

const pay = (intentId: string, outcome: "success" | "failed" | "cancelled") =>
  http().post(`/api/public/payments/mock-gateway/${intentId}/complete`).send({ outcome });

const statusOf = (f: BranchFixture, s: string, intentId: string) =>
  http().get(`/api/public/c/${f.cafeToken}/checkout/${intentId}`).set("X-Customer-Session", s);

beforeAll(async () => {
  ({ app } = await startApp());
  A = await seedBranch();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(() => resetRateLimits(app));
afterEach(() => jest.restoreAllMocks());

describe("guests always pay first", () => {
  it("tells the guest app how to pay, and refuses every way of ordering that skips paying", async () => {
    const s = await session(A);
    const landing = (await http().get(`/api/public/c/${A.cafeToken}`).expect(200)).body.data;
    expect(landing.options).toMatchObject({ pay_first: true, payment_options: [{ id: "mock", name: "Online payment (test)" }] });
    expect(landing.ordering).toMatchObject({ open: true, reason: null });

    const direct = await http()
      .post(`/api/public/c/${A.cafeToken}/orders`)
      .set("X-Customer-Session", s)
      .send({ client_order_id: randomUUID(), table_id: A.tableId, items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    expect(direct.status).toBe(409);
    expect(direct.body.code).toBe("pay_first");

    // Adding unpaid items to a sent order is refused too.
    const add = await http()
      .post(`/api/public/c/${A.cafeToken}/orders/${randomUUID()}/items`)
      .set("X-Customer-Session", s)
      .send({ addition_id: randomUUID(), items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    expect(add.status).toBe(409);
    expect(add.body.code).toBe("pay_first");

    // The old "pay for an existing order" route is gone.
    const legacy = await http()
      .post(`/api/public/c/${A.cafeToken}/orders/${randomUUID()}/pay`)
      .set("X-Customer-Session", s)
      .send({ provider: "counter" });
    expect(legacy.status).toBe(404);
    expect(await db.select().from(orders).where(eq(orders.branch_id, A.branchId))).toHaveLength(0);

    // "How would you like to pay?" lists only online ways — never the counter.
    const opts = await http().get(`/api/public/c/${A.cafeToken}/payment-options`).expect(200);
    expect(opts.body.data.options).toEqual([{ id: "mock", name: "Online payment (test)" }]);
  });

  it("refuses a provider that isn't offered here", async () => {
    const s = await session(A);
    for (const provider of ["counter", "chapa", "telebirr"]) {
      const res = await checkout(A, s, { provider });
      expect(res.status).toBe(400);
    }
    expect(await db.select().from(paymentIntents).where(eq(paymentIntents.branch_id, A.branchId))).toHaveLength(0);
  });

  it("orders nothing until the guest has paid; then exactly one paid order goes to the kitchen", async () => {
    const s = await session(A);
    const started = await checkout(A, s).expect(201);
    const { intent_id, checkout_url, total, status } = started.body.data;
    expect({ checkout_url, total, status }).toEqual({ checkout_url: `/pay/test/${intent_id}`, total: 270, status: "pending" });

    // Nothing ordered yet.
    const [intent] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intent_id));
    expect(intent).toMatchObject({ order_id: null, provider: "mock", amount_cents: 27000, status: "pending" });
    const clientOrderId = (intent.checkout as { client_order_id: string }).client_order_id;
    expect(await db.select().from(orders).where(eq(orders.id, clientOrderId))).toHaveLength(0);
    expect((await statusOf(A, s, intent_id).expect(200)).body.data).toEqual({ status: "pending", order: null, needs_help: false, checkout_url });

    // The test checkout page sees what's being paid and where to go back to.
    const page = await http().get(`/api/public/payments/mock-gateway/${intent_id}`).expect(200);
    expect(page.body.data).toMatchObject({ merchant: "Buna Test Café", amount: 270, currency: "ETB", status: "pending" });
    expect(page.body.data.return_url).toBe(`${ORIGIN}/c/${A.cafeToken}?checkout=${intent_id}`);

    // Same cart again (back from the payment page): the same payment carries on.
    expect((await checkout(A, s, { client_order_id: clientOrderId }).expect(201)).body.data.intent_id).toBe(intent_id);

    const paid = await pay(intent_id, "success").expect(200);
    expect(paid.body.data).toEqual({ status: "succeeded", return_url: page.body.data.return_url });

    const [order] = await db.select().from(orders).where(eq(orders.id, clientOrderId));
    expect(order).toMatchObject({ source: "qr", status: "pending", payment_status: "paid", table_number: 7, total_amount: 270, waiter_id: A.waiterId });
    expect(order.meta).toMatchObject({ paid_online: true, payment_intent_id: intent_id, qr_table_label: "Terrace 7" });
    // Paid already: never held for a cashier to accept, and always printed.
    expect(order.meta).toMatchObject({ payment_provider: "mock" });
    expect(order.meta).not.toHaveProperty("awaiting_accept");
    expect(order.meta).not.toHaveProperty("no_auto_print");
    const pays = await db.select().from(payments).where(eq(payments.order_id, clientOrderId));
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ status: "paid", payment_method: "mock", amount: 270 });

    const back = (await statusOf(A, s, intent_id).expect(200)).body.data;
    expect(back).toMatchObject({ status: "succeeded", needs_help: false, order: { id: clientOrderId, paid: true, stage: "sent", total: 270 } });

    // Replays change nothing: one order, one payment.
    await pay(intent_id, "success").expect(200);
    await statusOf(A, s, intent_id).expect(200);
    expect(await db.select().from(payments).where(eq(payments.order_id, clientOrderId))).toHaveLength(1);
    // And paying for the same cart again is refused once it's ordered.
    const again = await checkout(A, s, { client_order_id: clientOrderId }).expect(201);
    expect(again.body.data).toMatchObject({ intent_id, status: "succeeded", checkout_url: null });
  });

  it("a cancelled or failed payment orders nothing", async () => {
    const s = await session(A);
    for (const outcome of ["cancelled", "failed"] as const) {
      const { intent_id } = (await checkout(A, s).expect(201)).body.data;
      expect((await pay(intent_id, outcome).expect(200)).body.data.status).toBe(outcome);
      const [intent] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intent_id));
      expect(intent.order_id).toBeNull();
      expect((await statusOf(A, s, intent_id).expect(200)).body.data).toEqual({ status: outcome, order: null, needs_help: false, checkout_url: null });
    }
  });

  it("a signed gateway callback places the order; a forged one is ignored", async () => {
    const s = await session(A);
    const { intent_id } = (await checkout(A, s).expect(201)).body.data;
    mockGateway.finish(intent_id, "success");

    const forged = JSON.stringify({ reference: intent_id, status: "success" });
    const bad = await http().post("/api/public/payments/mock/webhook").set("Content-Type", "application/json").set("x-mock-signature", "0".repeat(64)).send(forged).expect(200);
    expect(bad.body).toEqual({ received: false });
    const [still] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intent_id));
    expect(still).toMatchObject({ status: "pending", order_id: null });

    const good = await http().post("/api/public/payments/mock/webhook").set("Content-Type", "application/json").set("x-mock-signature", signMockWebhook(forged)).send(forged).expect(200);
    expect(good.body).toEqual({ received: true });
    const [done] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intent_id));
    expect(done.status).toBe("succeeded");
    expect(done.order_id).toBeTruthy();
  });

  it("if the order can't be placed after paying, the payment is flagged for a refund and the guest is told", async () => {
    const s = await session(A);
    const { intent_id } = (await checkout(A, s).expect(201)).body.data;
    jest.spyOn(app.get(OrderService), "create").mockRejectedValueOnce(new Error("kitchen on fire"));
    await pay(intent_id, "success").expect(200);
    const [intent] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intent_id));
    expect(intent.raw).toMatchObject({ needs_refund: true, reason: "order_failed" });
    expect((await statusOf(A, s, intent_id).expect(200)).body.data).toEqual({ status: "succeeded", order: null, needs_help: true, checkout_url: null });
  });

  it("only sends guests back to the café's own page, and keeps payments private to their guest", async () => {
    const s = await session(A);
    const evil = await checkout(A, s, { return_url: "https://evil.example/steal" });
    expect(evil.status).toBe(400);

    const { intent_id } = (await checkout(A, s).expect(201)).body.data;
    const stranger = await session(A);
    await statusOf(A, stranger, intent_id).expect(404);
    await http().get(`/api/public/payments/mock-gateway/${randomUUID()}`).expect(404);
    await pay(intent_id, "success" as never).expect(200);
    await http().post(`/api/public/payments/mock-gateway/${intent_id}/complete`).send({ outcome: "maybe" }).expect(400);
  });

  it("a menu change before paying is caught up front, with nothing to pay for", async () => {
    const s = await session(A);
    const res = await checkout(A, s, { items: [{ menu_item_id: A.items.hidden, quantity: 1 }] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("menu_changed");
  });
});
