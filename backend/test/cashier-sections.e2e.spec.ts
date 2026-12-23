// A cashier can be held to some menu sections: they see and take money for
// those only. One order can be paid section by section, on the web and from a
// till (which sends its payments later), and is never paid twice.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, eq, ne } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { orders, payments, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let owner: string;
let drinks: { id: string; token: string };
let food: { id: string; token: string };
let main: { id: string; token: string };
const http = () => request(app.getHttpServer());
const as = (token: string) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", A.branchId).set("X-Device-Token", A.deviceToken);
/** The till app: a device token and no sign-in. */
const till = (r: request.Test) => r.set("X-Device-Token", A.deviceToken).set("X-App-Client", "tauri-pos-app");

async function login(username: string, pin: string) {
  const res = await http().post("/api/auth/login").set("X-Device-Token", A.deviceToken).send({ username, password: pin }).expect(201);
  return res.body.token.access_token as string;
}

async function addCashier(sections?: string[]) {
  const username = `cs-${randomUUID().slice(0, 8)}`;
  const res = await as(owner)(http().post("/api/users"))
    .send({ full_name: "Sara Cashier", username, role: "cashier", pin: "4821", cashier_departments: sections })
    .expect(201);
  return { id: res.body.data.user.id as string, username, token: await login(username, "4821") };
}

/** Table 7: 2 macchiato (120, barista) and 1 firfir (150, kitchen). Sent by a till, with no section on the items. */
async function order(items?: Array<[string, number, number]>) {
  const id = randomUUID();
  const lines = items ?? [[A.items.macchiato, 2, 60], [A.items.firfir, 1, 150]];
  const res = await till(http().post("/api/orders/sync"))
    .send({
      orders: [{
        id, employee_id: A.waiterId, waiter_id: A.waiterId, type: "cafe", status: "pending", table_number: 7,
        created_at: new Date().toISOString(),
        total_amount: lines.reduce((s, [, q, p]) => s + q * p, 0),
        items: lines.map(([menu_item_id, quantity, unit_price]) => ({
          id: randomUUID(), menu_item_id, quantity, unit_price, subtotal: quantity * unit_price,
        })),
      }],
      payments: [],
    })
    .expect(201);
  expect(res.body.data.persisted_ids).toContain(id);
  return id;
}

const queue = async (token: string) =>
  (await as(token)(http().get("/api/orders/cashier-queue")).expect(200)).body.data as { orders: any[]; my_sections: string[] };
const inQueue = async (token: string, id: string) => (await queue(token)).orders.find((o) => o.id === id);
const settle = (token: string, order_id: string, department: string) =>
  as(token)(http().post("/api/payments/settle-department")).send({ order_id, department, payment_method: "cash" });
const dbOrder = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0];
const dbPays = async (id: string) =>
  (await db.select().from(payments).where(eq(payments.order_id, id))).filter((p) => p.status === "paid");
const tillPays = (order_id: string, amount: number, department?: string, id = randomUUID()) =>
  till(http().post("/api/orders/sync")).send({
    orders: [],
    payments: [{
      id, order_id, amount, payment_method: "cash", status: "paid", processed_by: drinks.id, paid_at: new Date().toISOString(),
      ...(department ? { meta: { scope: "department", department } } : {}),
    }],
  }).expect(201);

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  const username = `own-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: A.businessId, branch_id: null, name: "Owner", username, role: "owner", is_active: true,
    password_hash: await hash("own-pass-1234", 4),
  });
  owner = await login(username, "own-pass-1234");
  drinks = await addCashier(["barista"]);
  food = await addCashier([" Kitchen "]);
  main = await addCashier();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});
beforeEach(() => resetRateLimits(app));

describe("adding a cashier", () => {
  it("keeps the sections picked on the form, and the till gets them too", async () => {
    const got = await as(owner)(http().get(`/api/users/${food.id}`)).expect(200);
    expect(got.body.data.user.cashier_departments).toEqual(["kitchen"]);
    const list = (await till(http().get("/api/users")).expect(200)).body.data.users as any[];
    expect(list.find((u) => u.id === drinks.id).cashier_departments).toEqual(["barista"]);
    expect(list.find((u) => u.id === main.id).cashier_departments).toEqual([]);
    expect(list.find((u) => u.id === A.waiterId).cashier_departments).toBeUndefined();
  });

  it("a change by the owner works at once", async () => {
    const c = await addCashier(["barista"]);
    const id = await order();
    expect((await inQueue(c.token, id)).total_amount).toBe(120);
    await as(owner)(http().put(`/api/users/${c.id}/cashier-departments`)).send({ departments: ["kitchen"] }).expect(200);
    expect((await queue(c.token)).my_sections).toEqual(["kitchen"]);
    expect((await inQueue(c.token, id)).total_amount).toBe(150);
  });
});

describe("what a section cashier sees", () => {
  it("only their items and money, whatever they ask for", async () => {
    const id = await order();
    const mine = await inQueue(drinks.token, id);
    expect(mine).toMatchObject({ total_amount: 120, section_scoped: true, other_sections: true });
    expect(mine.items).toHaveLength(1);
    expect(mine.department_dues).toEqual([expect.objectContaining({ department: "barista", subtotal: 120, settled: false })]);

    const sneaky = await as(drinks.token)(http().get("/api/orders/cashier-queue?departments=kitchen")).expect(200);
    expect(sneaky.body.data.orders.find((o: any) => o.id === id).total_amount).toBe(120);

    const list = (await as(drinks.token)(http().get("/api/orders")).expect(200)).body.data;
    expect(list.orders.find((o: any) => o.id === id)).toMatchObject({ total_amount: 120, payment_status: "pending" });
    expect((await as(drinks.token)(http().get(`/api/orders/${id}`)).expect(200)).body.data.order.items).toHaveLength(1);
    expect((await inQueue(main.token, id)).total_amount).toBe(270);
  });

  it("not orders with nothing from their section", async () => {
    const id = await order([[A.items.firfir, 1, 150]]);
    expect(await inQueue(drinks.token, id)).toBeUndefined();
    const list = (await as(drinks.token)(http().get("/api/orders")).expect(200)).body.data.orders as any[];
    expect(list.some((o) => o.id === id)).toBe(false);
    expect((await as(drinks.token)(http().get(`/api/orders/${id}`))).body.status).toBe("error");
  });
});

describe("taking payment", () => {
  it("each section pays its part; the order closes after the last one", async () => {
    const id = await order();
    const first = await settle(drinks.token, id, "barista").expect(201);
    expect(first.body.data).toMatchObject({ fully_paid: false, payment: { amount: 120 } });
    expect(await dbOrder(id)).toMatchObject({ status: "pending", payment_status: "pending" });
    expect((await dbOrder(id)).meta).toMatchObject({ section_payments: [{ department: "barista", amount: 120 }] });
    expect(await inQueue(drinks.token, id)).toBeUndefined();
    expect((await inQueue(food.token, id)).total_amount).toBe(150);
    // Another section's money never shows.
    expect((await inQueue(food.token, id)).meta.section_payments).toBeUndefined();

    expect((await settle(food.token, id, "kitchen").expect(201)).body.data.fully_paid).toBe(true);
    expect(await dbOrder(id)).toMatchObject({ status: "done", payment_status: "paid" });
    expect((await dbPays(id)).map((p) => p.amount).sort()).toEqual([120, 150]);

    const history = (await as(drinks.token)(http().get("/api/payments/history")).expect(200)).body.data.payments as any[];
    expect(history.filter((p) => p.order_id === id).map((p) => p.amount)).toEqual([120]);
  });

  it("refuses other sections and whole orders", async () => {
    const id = await order();
    await settle(drinks.token, id, "kitchen").expect(403);
    await as(drinks.token)(http().post("/api/payments"))
      .send({ order_id: id, amount: 270, payment_method: "cash", status: "paid" }).expect(403);
    await as(drinks.token)(http().post(`/api/payments/${randomUUID()}/confirm`)).send({}).expect(403);
    expect(await dbPays(id)).toHaveLength(0);
  });

  it("two taps at the same moment take the money once", async () => {
    const id = await order();
    const codes = (await Promise.all([settle(drinks.token, id, "barista"), settle(drinks.token, id, "barista")])).map((r) => r.status);
    expect(codes.sort()).toEqual([201, 400]);
    expect(await dbPays(id)).toHaveLength(1);
  });

  it("something added after a section paid can still be paid for", async () => {
    const id = await order();
    await settle(drinks.token, id, "barista").expect(201);
    await as(main.token)(http().post(`/api/orders/${id}/items`))
      .send({ items: [{ menu_item_id: A.items.tea, quantity: 1, unit_price: 35, subtotal: 35 }], updated_by: main.id }).expect(201);
    expect((await inQueue(drinks.token, id)).total_amount).toBe(35);
    expect((await settle(drinks.token, id, "barista").expect(201)).body.data.payment.amount).toBe(35);
  });

  it("the main cashier takes only what is left", async () => {
    const id = await order();
    await settle(drinks.token, id, "barista").expect(201);
    expect(await inQueue(main.token, id)).toMatchObject({ total_amount: 150, already_paid: 120 });
    const res = await as(main.token)(http().post("/api/payments"))
      .send({ order_id: id, amount: 150, payment_method: "cash", status: "paid", processed_by: main.id }).expect(201);
    expect(res.body.data.payment.amount).toBe(150);
    expect((await dbPays(id)).reduce((s, p) => s + Number(p.amount), 0)).toBe(270);
    expect((await dbOrder(id)).payment_status).toBe("paid");
  });

  it("a section cashier cancels only an order that is all theirs", async () => {
    const mixed = await order();
    const own = await order([[A.items.macchiato, 1, 60]]);
    const cancel = (id: string) => as(drinks.token)(http().put(`/api/orders/${id}/status`)).send({ status: "cancelled" });
    await cancel(mixed).expect(403);
    await cancel(own).expect(200);
    expect((await dbOrder(mixed)).status).toBe("pending");
  });
});

describe("payments sent later by a till", () => {
  it("a section payment pays only that section", async () => {
    const id = await order();
    const pay = randomUUID();
    await tillPays(id, 120, "barista", pay);
    await tillPays(id, 120, "barista", pay); // sent again: the answer got lost
    expect(await dbPays(id)).toHaveLength(1);
    expect(await dbOrder(id)).toMatchObject({ status: "pending", payment_status: "pending" });
    await tillPays(id, 150, "kitchen");
    expect(await dbOrder(id)).toMatchObject({ status: "done", payment_status: "paid" });
  });

  it("the same section taken on two tills counts once, and the till stops sending", async () => {
    const id = await order();
    await tillPays(id, 120, "barista");
    const again = randomUUID();
    const res = await tillPays(id, 120, "barista", again);
    expect(res.body.data.payments_persisted_ids).toEqual([again]);
    expect(await dbPays(id)).toHaveLength(1);
  });

  it("a whole payment after a section payment adds up to the order, not more", async () => {
    const id = await order();
    await tillPays(id, 120, "barista");
    await tillPays(id, 150);
    expect((await dbPays(id)).reduce((s, p) => s + Number(p.amount), 0)).toBe(270);
    expect((await dbOrder(id)).payment_status).toBe("paid");
  });

  it("whole payments still work as before", async () => {
    const id = await order();
    await tillPays(id, 270);
    expect((await dbPays(id)).map((p) => p.amount)).toEqual([270]);
    expect(await dbOrder(id)).toMatchObject({ status: "done", payment_status: "paid" });
  });
});

describe("a section no cashier looks after", () => {
  it("goes to the section cashiers, so no order is hidden from everyone", async () => {
    // Only the drinks cashier is left on: nobody looks after the kitchen now.
    const others = and(eq(users.branch_id, A.branchId), eq(users.role, "cashier"), ne(users.id, drinks.id));
    await db.update(users).set({ is_active: false }).where(others);
    try {
      const id = await order([[A.items.firfir, 1, 150]]);
      const q = await queue(drinks.token);
      expect(q.my_sections).toEqual(expect.arrayContaining(["barista", "kitchen", "other"]));
      expect(q.orders.find((o) => o.id === id)?.total_amount).toBe(150);
    } finally {
      await db.update(users).set({ is_active: true }).where(others);
    }
  });
});
