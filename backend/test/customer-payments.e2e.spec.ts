import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { payments, paymentIntents } from "../src/db/tables";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch } from "./helpers/fixtures";
import { guest } from "./helpers/guest";

// Money a guest pays online by phone is not cashier money: it stays off the
// cashier's list ("staff") and shows under the owner's Customer payments,
// grouped by way of paying.

let app: INestApplication;
let A: BranchFixture;
const http = () => request(app.getHttpServer());
const staff = (path: string) => http().get(`/api${path}`).set("X-Device-Token", A.deviceToken);

let cashOrderId: string;
let guestOrderId: string;

beforeAll(async () => {
  ({ app } = await startApp());
  A = await seedBranch();

  // 1. A waiter's order the cashier takes cash for.
  resetRateLimits(app);
  const placed = await http()
    .post("/api/orders/cafe")
    .set("X-Device-Token", A.deviceToken)
    .send({
      employee_id: A.waiterId,
      waiter_id: A.waiterId,
      created_by_id: A.waiterId,
      type: "cafe",
      table_number: 3,
      items: [{ menu_item_id: A.items.tea, menu_item_name: "Spris tea", quantity: 1, unit_price: 35, subtotal: 35, main_category: "barista", item_type: "beverage" }],
      total_amount: 35,
    })
    .expect(201);
  cashOrderId = placed.body.data.order.id;
  await http()
    .post("/api/payments")
    .set("X-Device-Token", A.deviceToken)
    .send({ order_id: cashOrderId, amount: 0, payment_method: "cash", processed_by: A.cashierId })
    .expect(201);

  // 2. A guest who pays online by phone before ordering (the only way guests order).
  const g = guest(app);
  const s2 = await g.startSession(A);
  const { order } = await g.placePaidOrder(A, s2, {
    items: [
      { menu_item_id: A.items.macchiato, quantity: 2 },
      { menu_item_id: A.items.firfir, quantity: 1 },
    ],
  });
  guestOrderId = order.id;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(() => resetRateLimits(app));

describe("customer payments", () => {
  it("marks the guest's online payment as paid by the guest, with no cashier", async () => {
    const [p] = await db.select().from(payments).where(eq(payments.order_id, guestOrderId));
    expect(p).toMatchObject({ status: "paid", payment_method: "mock", processed_by: null, amount: 270 });
    expect(p.meta).toMatchObject({ channel: "guest" });
  });

  it("keeps guest payments off the cashier's list", async () => {
    const staffList = (await staff("/payments/history?channel=staff&limit=100").expect(200)).body.data;
    const ids = staffList.payments.map((p: { order_id: string }) => p.order_id);
    expect(ids).toContain(cashOrderId);
    expect(ids).not.toContain(guestOrderId);
    expect(staffList.stats.collected).toBe(staffList.payments[0].amount);

    const guestList = (await staff("/payments/history?channel=guest&limit=100").expect(200)).body.data;
    expect(guestList.payments.map((p: { order_id: string }) => p.order_id)).toEqual([guestOrderId]);

    // The owner's full list still has both.
    const all = (await staff("/payments/history?limit=100").expect(200)).body.data;
    expect(all.payments.map((p: { order_id: string }) => p.order_id)).toEqual(
      expect.arrayContaining([cashOrderId, guestOrderId]),
    );
    // Each row says who took the money, so the Summary page can leave guest money out.
    const channelOf = (id: string) =>
      all.payments.find((p: { order_id: string }) => p.order_id === id)?.channel;
    expect(channelOf(guestOrderId)).toBe("guest");
    expect(channelOf(cashOrderId)).toBe("staff");
  });

  it("gives the owner totals by way of paying, listing every online way even with no money yet", async () => {
    const data = (await staff("/payments/customer").expect(200)).body.data;
    expect(data).toMatchObject({ total: 270, paid_count: 1, average: 270, count: 1 });
    const byId = Object.fromEntries(data.by_method.map((m: { method: string }) => [m.method, m]));
    expect(byId.mock).toMatchObject({ name: "Online payment (test)", amount: 270, count: 1, share: 1, enabled: true });
    expect(byId.chapa).toMatchObject({ name: "Chapa", amount: 0, count: 0 });
    expect(byId.ethswitch).toMatchObject({ name: "EthSwitch", amount: 0, count: 0 });
    // Retired ways of paying are gone.
    expect(byId.counter).toBeUndefined();
    expect(byId.telebirr).toBeUndefined();
    expect(byId.cbe_birr).toBeUndefined();
    expect(byId.cash).toBeUndefined();
    expect(data.payments).toHaveLength(1);
    expect(data.payments[0]).toMatchObject({ order_id: guestOrderId, method_name: "Online payment (test)", table_number: 7 });

    // Filter by one way of paying, and by date.
    expect((await staff("/payments/customer?payment_method=chapa").expect(200)).body.data).toMatchObject({
      count: 0,
      payments: [],
      total: 270,
    });
    const old = (await staff("/payments/customer?date_from=2020-01-01&date_to=2020-01-02").expect(200)).body.data;
    expect(old).toMatchObject({ total: 0, count: 0 });
  });

  it("still spots older guest payments saved before they were tagged", async () => {
    await db.update(payments).set({ meta: {} }).where(eq(payments.order_id, guestOrderId));
    const staffList = (await staff("/payments/history?channel=staff&limit=100").expect(200)).body.data;
    expect(staffList.payments.map((p: { order_id: string }) => p.order_id)).not.toContain(guestOrderId);
    expect((await staff("/payments/customer").expect(200)).body.data.total).toBe(270);
  });
});
