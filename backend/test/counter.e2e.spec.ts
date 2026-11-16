// "Pay at the counter" — a TESTING-ONLY switch the platform admin can turn on
// (Platform › Online payments). Off by default. When on, a guest may send their
// order unpaid; it prints like any QR order and the cashier collects at the
// Till. Online payment keeps working alongside it.
import { randomUUID } from "crypto";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { hash } from "bcryptjs";
import { and, eq, like, sql } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { orders, payments, paymentIntents, platformAuditLogs, platformSettings, users } from "../src/db/tables";
import { GatewayConfigService } from "../src/modules/payment/providers/gateway-config.service";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch } from "./helpers/fixtures";
import { guest } from "./helpers/guest";
import { adminSignIn } from "./helpers/admin";

let app: INestApplication;
let A: BranchFixture;
let g: ReturnType<typeof guest>;
let adminToken: string;
let ownerToken: string;
const http = () => request(app.getHttpServer());

const setCounter = (enabled: unknown, token = adminToken) =>
  http().put("/api/platform/payment-gateways-settings").set("Authorization", `Bearer ${token}`).send({ counter_enabled: enabled });

const landing = async () => (await http().get(`/api/public/c/${A.cafeToken}/info`).expect(200)).body.data;

beforeAll(async () => {
  ({ app } = await startApp());
  g = guest(app);
  await db.delete(platformSettings).where(like(platformSettings.key, "payment%"));
  app.get(GatewayConfigService).invalidate();
  A = await seedBranch({ name: "Counter Café" });
  const tag = randomUUID().slice(0, 8);
  await db.insert(users).values([
    { name: "Admin", username: `ct-admin-${tag}`, password_hash: await hash("admin-pass", 4), role: "super_admin", is_active: true },
    { business_id: A.businessId, name: "Owner", username: `ct-owner-${tag}`, password_hash: await hash("owner-pass", 4), role: "owner", is_active: true },
  ]);
  adminToken = await adminSignIn(http, `ct-admin-${tag}`, "admin-pass");
  ownerToken = (await http().post("/api/auth/login").send({ username: `ct-owner-${tag}`, password: "owner-pass" }).expect(201)).body.token.access_token;
});
afterAll(async () => {
  await db.delete(platformSettings).where(like(platformSettings.key, "payment%"));
  await app.close();
  await pool.end();
});
beforeEach(() => resetRateLimits(app));

describe("pay at the counter (testing)", () => {
  it("is off by default: not offered, and refused if asked for", async () => {
    expect((await landing()).options.payment_options).toEqual([{ id: "mock", name: "Online payment (test)" }]);
    const s = await g.startSession(A);
    const res = await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }], provider: "counter" });
    expect(res.status).toBe(400);
    const admin = (await http().get("/api/platform/payment-gateways").set("Authorization", `Bearer ${adminToken}`).expect(200)).body.data;
    expect(admin.counter).toEqual({ enabled: false });
  });

  it("only the platform admin can switch it, with a real on/off, and it's audited", async () => {
    await setCounter(true, ownerToken).expect(403);
    await setCounter("yes").expect(400);
    const on = (await setCounter(true).expect(200)).body.data;
    expect(on.counter).toEqual({ enabled: true });
    // Switching the counter leaves the notices address alone.
    expect(on.public_api_url).toBeNull();
    const [entry] = await db
      .select()
      .from(platformAuditLogs)
      .where(and(eq(platformAuditLogs.action, "payments.gateway"), eq(platformAuditLogs.target_label, "Pay at the counter (testing)")));
    expect(entry.metadata).toEqual({ enabled: true });
  });

  it("when on, guests choose it next to paying online; the owner's settings say so", async () => {
    const info = await landing();
    expect(info.ordering.open).toBe(true);
    expect(info.options.payment_options).toEqual([
      { id: "mock", name: "Online payment (test)" },
      { id: "counter", name: "Pay at the counter" },
    ]);
    const settings = (await http().get("/api/settings/qr").set("X-Device-Token", A.deviceToken).expect(200)).body.data;
    expect(settings.payments).toMatchObject({ ready: true, counter: true, test_only: true });
    // Two ways to pay: the guest must pick one.
    const s = await g.startSession(A);
    expect((await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] })).status).toBe(400);
  });

  it("sends the order now, unpaid and never held, with no payment attempt — once, even when sent twice", async () => {
    const s = await g.startSession(A);
    const clientOrderId = randomUUID();
    const body = {
      client_order_id: clientOrderId,
      items: [{ menu_item_id: A.items.macchiato, quantity: 2, note: "No sugar" }],
      order_note: "Near the window",
      provider: "counter",
    };
    const res = await g.checkout(A, s, body).expect(201);
    expect(res.body.data).toMatchObject({ intent_id: null, checkout_url: null, provider: "counter", status: "pending", total: 120 });
    expect(res.body.data.order).toMatchObject({ id: clientOrderId, paid: false, stage: "sent", total: 120 });

    const again = await g.checkout(A, s, body).expect(201);
    expect(again.body.data.order.id).toBe(clientOrderId);

    const rows = await db.select().from(orders).where(eq(orders.id, clientOrderId));
    expect(rows).toHaveLength(1);
    const [order] = rows;
    expect(order).toMatchObject({ source: "qr", status: "pending", total_amount: 120, notes: "Near the window" });
    expect(order.payment_status).not.toBe("paid");
    const meta = order.meta as Record<string, unknown>;
    expect(meta.pay_at_counter).toBe(true);
    expect(meta).not.toHaveProperty("paid_online");
    expect(meta).not.toHaveProperty("awaiting_accept");
    expect(meta).not.toHaveProperty("no_auto_print");
    const attempts = await db
      .select()
      .from(paymentIntents)
      .where(sql`${paymentIntents.checkout}->>'client_order_id' = ${clientOrderId}`);
    expect(attempts).toHaveLength(0);

    // The guest sees it, unpaid.
    const mine = (await http().get(`/api/public/c/${A.cafeToken}/orders`).set("X-Customer-Session", s).expect(200)).body.data.orders;
    expect(mine.find((o: { id: string }) => o.id === clientOrderId)).toMatchObject({ paid: false });
  });

  it("the cashier collects it at the Till; it shows on Customer orders without money", async () => {
    const s = await g.startSession(A);
    const id = randomUUID();
    await g.checkout(A, s, { client_order_id: id, items: [{ menu_item_id: A.items.tea, quantity: 1 }], provider: "counter" }).expect(201);

    const queue = (await http().get("/api/orders/cashier-queue").set("X-Device-Token", A.deviceToken).expect(200)).body.data.orders;
    expect(queue.some((o: { id: string }) => o.id === id)).toBe(true);

    const customer = (await http().get("/api/orders/customer-orders?view=all").set("X-Device-Token", A.deviceToken).expect(200)).body.data;
    const row = customer.orders.find((o: { id: string }) => o.id === id);
    expect(row).toMatchObject({ table_number: 7, stage: "sent" });
    expect(JSON.stringify(row)).not.toMatch(/price|subtotal|total|amount|payment/);

    await http()
      .post("/api/payments")
      .set("X-Device-Token", A.deviceToken)
      .send({ order_id: id, amount: 35, payment_method: "cash", processed_by: A.cashierId })
      .expect(201);
    const [paid] = await db.select().from(orders).where(eq(orders.id, id));
    expect(paid.payment_status).toBe("paid");
    expect(await db.select().from(payments).where(eq(payments.order_id, id))).toHaveLength(1);
    const after = (await http().get(`/api/public/c/${A.cafeToken}/orders`).set("X-Customer-Session", s).expect(200)).body.data.orders;
    expect(after.find((o: { id: string }) => o.id === id)).toMatchObject({ paid: true });
  });

  it("paying online still works next to it, and other unpaid ways in stay closed", async () => {
    const s = await g.startSession(A);
    const { order } = await g.placePaidOrder(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }], provider: "mock" });
    expect(order).toMatchObject({ paid: true });
    const direct = await http()
      .post(`/api/public/c/${A.cafeToken}/orders`)
      .set("X-Customer-Session", s)
      .send({ client_order_id: randomUUID(), table_id: A.tableId, items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    expect(direct.status).toBe(409);
    expect(direct.body.code).toBe("pay_first");
  });

  it("switched off again, it's gone", async () => {
    await setCounter(false).expect(200);
    expect((await landing()).options.payment_options).toEqual([{ id: "mock", name: "Online payment (test)" }]);
    const s = await g.startSession(A);
    const res = await g.checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }], provider: "counter" });
    expect(res.status).toBe(400);
  });
});
