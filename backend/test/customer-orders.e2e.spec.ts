// The cashier's Customer orders page: guests' own (QR) orders, kept apart from
// the Waiters pages, with no money on it at all.
import { randomUUID } from "crypto";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { eq, like } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { orders, platformSettings } from "../src/db/tables";
import { GatewayConfigService } from "../src/modules/payment/providers/gateway-config.service";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch } from "./helpers/fixtures";
import { guest } from "./helpers/guest";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
let g: ReturnType<typeof guest>;
const http = () => request(app.getHttpServer());
const staff = (f: BranchFixture, path: string) => http().get(`/api${path}`).set("X-Device-Token", f.deviceToken);

let o1: string;
let o2: string;
let o3: string;
let waiterOrder: string;
let legacyUnpaidQr: string;
let otherBranch: string;

/** Every key anywhere in a JSON value. */
function keysOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      keysOf(v, out);
    }
  }
  return out;
}

const customerOrders = async (f: BranchFixture, query = "") =>
  (await staff(f, `/orders/customer-orders${query}`).expect(200)).body.data as {
    date: string;
    counts: { active: number; served: number; cancelled: number; all: number };
    orders: Array<Record<string, any>>;
  };

beforeAll(async () => {
  ({ app } = await startApp());
  g = guest(app);
  await db.delete(platformSettings).where(like(platformSettings.key, "payment%"));
  app.get(GatewayConfigService).invalidate();
  A = await seedBranch({ name: "Orders Café A" });
  B = await seedBranch({ businessId: A.businessId, name: "Orders Café B" });

  const s = await g.startSession(A);
  o1 = (await g.placePaidOrder(A, s, {
    items: [
      { menu_item_id: A.items.macchiato, quantity: 2, note: "No sugar" },
      { menu_item_id: A.items.firfir, quantity: 1 },
    ],
    order_note: "Window seat",
    customer_name: "Abebe",
  })).order.id;
  o2 = (await g.placePaidOrder(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] })).order.id;
  o3 = (await g.placePaidOrder(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 3 }] })).order.id;
  resetRateLimits(app);
  const sB = await g.startSession(B);
  otherBranch = (await g.placePaidOrder(B, sB, { table_id: B.tableId, items: [{ menu_item_id: B.items.tea, quantity: 1 }] })).order.id;

  // A waiter's order — belongs on the Waiters pages, not here.
  waiterOrder = (
    await http()
      .post("/api/orders/cafe")
      .set("X-Device-Token", A.deviceToken)
      .send({
        employee_id: A.waiterId,
        waiter_id: A.waiterId,
        created_by_id: A.waiterId,
        type: "cafe",
        table_number: 7,
        items: [{ menu_item_id: A.items.tea, menu_item_name: "Spris tea", quantity: 1, unit_price: 35, subtotal: 35, main_category: "barista", item_type: "beverage" }],
        total_amount: 35,
      })
      .expect(201)
  ).body.data.order.id;

  // An unpaid QR order from before guests had to pay (pay at the counter).
  legacyUnpaidQr = randomUUID();
  await db.insert(orders).values({
    id: legacyUnpaidQr,
    business_id: A.businessId,
    branch_id: A.branchId,
    type: "cafe",
    status: "pending",
    total_amount: 35,
    table_number: 7,
    source: "qr",
    employee_id: A.waiterId,
    waiter_id: A.waiterId,
    meta: {},
  });
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(() => resetRateLimits(app));

describe("Customer orders (cashier)", () => {
  it("lists only guests' orders from this branch, with what was ordered and for which table", async () => {
    const data = await customerOrders(A);
    const ids = data.orders.map((o) => o.id);
    expect(ids).toEqual(expect.arrayContaining([o1, o2, o3]));
    expect(ids).not.toContain(waiterOrder);
    expect(ids).not.toContain(otherBranch);
    expect(data.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const first = data.orders.find((o) => o.id === o1)!;
    expect(first).toMatchObject({
      table_number: 7,
      table_label: "Terrace 7",
      waiter_name: "Waiter W",
      customer_name: "Abebe",
      status: "pending",
      stage: "sent",
      printed: false,
      note: "Window seat",
      item_count: 3,
    });
    expect(first.order_number).toBeGreaterThan(0);
    expect(first.items).toEqual(
      expect.arrayContaining([
        { name: "Macchiato", quantity: 2, note: "No sugar" },
        { name: "Firfir", quantity: 1, note: null },
      ]),
    );
  });

  it("shows no money at all: no prices, totals, payments or takings", async () => {
    const res = await staff(A, "/orders/customer-orders?view=all").expect(200);
    const keys = [...keysOf(res.body)];
    const money = keys.filter((k) => /price|subtotal|total|amount|payment|paid|revenue|cost|cash|charge|cents/i.test(k));
    expect(money).toEqual([]);
    // Not even as numbers: the 270/60/150 birr figures never appear.
    const text = JSON.stringify(res.body.data.orders.find((o: { id: string }) => o.id === o1));
    expect(text).not.toMatch(/\b(270|120|150|60)\b/);
    expect(text).not.toMatch(/meta|session|customer_phone|mock|intent/);
  });

  it("follows each order: printed for the kitchen, served, cancelled — with counts per view", async () => {
    await http().post(`/api/orders/${o1}/printed-ack`).set("X-Device-Token", A.deviceToken).expect(201);
    await http().put(`/api/orders/${o2}/status`).set("X-Device-Token", A.deviceToken).send({ status: "done", updated_by: A.waiterId }).expect(200);
    await db.update(orders).set({ status: "cancelled" }).where(eq(orders.id, o3));

    const active = await customerOrders(A);
    const activeIds = active.orders.map((o) => o.id);
    expect(activeIds).toContain(o1);
    expect(activeIds).not.toContain(o2);
    expect(activeIds).not.toContain(o3);
    expect(active.orders.find((o) => o.id === o1)).toMatchObject({ stage: "in_kitchen", printed: true, printed_at: expect.any(String) });

    const served = await customerOrders(A, "?view=served");
    expect(served.orders.map((o) => o.id)).toEqual([o2]);
    expect(served.orders[0]).toMatchObject({ status: "done", stage: "served" });

    const cancelled = await customerOrders(A, "?view=cancelled");
    expect(cancelled.orders.map((o) => o.id)).toEqual([o3]);
    expect(cancelled.orders[0].stage).toBe("cancelled");

    const all = await customerOrders(A, "?view=all");
    expect(all.orders.map((o) => o.id)).toEqual(expect.arrayContaining([o1, o2, o3, legacyUnpaidQr]));
    expect(all.counts).toEqual({ active: 2, served: 1, cancelled: 1, all: 4 });
    expect(active.counts).toEqual(all.counts);
  });

  it("shows another day on request, and needs staff access", async () => {
    const old = await customerOrders(A, "?date=2020-01-01&view=all");
    expect(old).toMatchObject({ date: "2020-01-01", orders: [], counts: { all: 0 } });
    // A malformed date falls back to today.
    expect((await customerOrders(A, "?date=yesterday&view=all")).counts.all).toBe(4);

    const anon = await http().get("/api/orders/customer-orders");
    expect([401, 403]).toContain(anon.status);
    const guestSession = await g.startSession(A);
    const asGuest = await http().get("/api/orders/customer-orders").set("X-Customer-Session", guestSession);
    expect([401, 403]).toContain(asGuest.status);
  });
});

describe("the Waiters pages leave guests' orders out", () => {
  it("order lists can drop QR orders", async () => {
    const withQr = (await staff(A, "/orders?type=cafe").expect(200)).body.data;
    const all = JSON.stringify(withQr);
    expect(all).toContain(o1);
    expect(all).toContain(waiterOrder);

    const waiterOnly = (await staff(A, `/orders?type=cafe&employee_id=${A.waiterId}&exclude_source=qr`).expect(200)).body.data;
    const text = JSON.stringify(waiterOnly);
    expect(text).toContain(waiterOrder);
    for (const id of [o1, o2, o3, legacyUnpaidQr]) expect(text).not.toContain(id);
  });

  it("the cashier queue can drop QR orders", async () => {
    const queue = JSON.stringify((await staff(A, `/orders/cashier-queue?employee_id=${A.waiterId}`).expect(200)).body.data);
    expect(queue).toContain(waiterOrder);
    // An unpaid QR order from before is still in the till's queue to be settled…
    expect(queue).toContain(legacyUnpaidQr);
    // …but not on a waiter's page.
    const waiterQueue = JSON.stringify((await staff(A, `/orders/cashier-queue?employee_id=${A.waiterId}&exclude_source=qr`).expect(200)).body.data);
    expect(waiterQueue).toContain(waiterOrder);
    expect(waiterQueue).not.toContain(legacyUnpaidQr);
    // Paid guest orders are never waiting for payment.
    for (const id of [o1, o2, o3]) expect(queue).not.toContain(id);
  });
});
