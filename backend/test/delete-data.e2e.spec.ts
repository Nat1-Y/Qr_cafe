// Deleting a cafe's data: the owner's "Delete old data" button, the
// delete-business-data command, and the tills, which keep their own copy and
// must be told to clear it.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import { Client } from "pg";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import {
  branchDevices,
  debtPeople,
  expenses,
  inventoryItems,
  inventoryStock,
  menuItems,
  orderCounters,
  orders,
  payments,
  recipeIngredients,
  recipes,
  role_permissions,
  stockLocations,
  stockMovements,
  users,
} from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const script = require("../scripts/delete-business-data.js");

let app: INestApplication;
const http = () => request(app.getHttpServer());
const ago = (ms: number) => new Date(Date.now() - ms);
const HOUR = 3_600_000;

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

async function ownerOf(f: BranchFixture) {
  const username = `dd-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: f.businessId, name: "Owner", username,
    password_hash: await hash("dd-pass-1234", 4), role: "owner", is_active: true,
  });
  const res = await http().post("/api/auth/login").set("X-Device-Token", f.deviceToken)
    .send({ username, password: "dd-pass-1234" }).expect(201);
  return res.body.token.access_token as string;
}

async function order(f: BranchFixture, createdAt: Date) {
  const id = randomUUID();
  await db.insert(orders).values({
    id, business_id: f.businessId, branch_id: f.branchId, employee_id: f.waiterId,
    status: "pending", payment_status: "pending", total_amount: 60, created_at: createdAt,
  });
  return id;
}
const orderIds = async (f: BranchFixture) =>
  (await db.select({ id: orders.id }).from(orders).where(eq(orders.branch_id, f.branchId))).map((o) => o.id);

const till = (f: BranchFixture) => ({
  waiting: async () =>
    (await http().get("/api/data-cleanup/requests/active").set("X-Device-Token", f.deviceToken).expect(200)).body,
  complete: (id: string) =>
    http().post(`/api/data-cleanup/requests/${id}/complete`).set("X-Device-Token", f.deviceToken).expect(201),
  sendPayment: async (orderId: string, paidAt: Date) => {
    const id = randomUUID();
    const res = await http().post("/api/orders/sync").set("X-Device-Token", f.deviceToken).send({
      orders: [],
      payments: [{ id, order_id: orderId, amount: 60, payment_method: "cash", status: "paid", paid_at: paidAt.toISOString() }],
    });
    expect(res.status).toBeLessThan(300);
    return (res.body.data ?? res.body).payments_persisted_ids.includes(id) as boolean;
  },
});

const deleteButton = (f: BranchFixture, jwt: string) =>
  http().post("/api/settings/cleanup-data").set("Authorization", `Bearer ${jwt}`)
    .set("X-Branch-Id", f.branchId).set("x-app-client", "tauri-pos-app").send({}).expect(201);

describe("Delete old data button", () => {
  it("deletes the orders and tells the till to clear its copy", async () => {
    const A = await seedBranch();
    const other = await seedBranch();
    const jwt = await ownerOf(A);
    await order(A, ago(HOUR));
    const kept = await order(other, ago(HOUR));
    await db.insert(branchDevices).values({
      business_id: A.businessId, branch_id: A.branchId, name: "Phone", token_hash: randomUUID(), status: "active", kind: "web",
    });
    expect(await till(A).waiting()).toEqual({});

    await deleteButton(A, jwt);
    expect(await orderIds(A)).toEqual([]);
    expect(await orderIds(other)).toEqual([kept]);
    expect((await till(A).waiting()).status).toBe("approved");
    expect(await till(other).waiting()).toEqual({});

    // Pressed twice: still one request, for the till only.
    await deleteButton(A, jwt);
    const list = await http().get("/api/data-cleanup/requests").query({ branch_id: A.branchId })
      .set("Authorization", `Bearer ${jwt}`).expect(200);
    expect(list.body.requests.map((r: any) => r.device_name)).toEqual(["POS"]);
  });

  it("a till that comes online late doesn't take new orders with it", async () => {
    const A = await seedBranch();
    await deleteButton(A, await ownerOf(A));
    const request = await till(A).waiting();
    await order(A, ago(HOUR)); // an old one the till sent just before clearing
    const fresh = await order(A, new Date(Date.now() + 1000));
    await till(A).complete(request.id);
    expect(await orderIds(A)).toEqual([fresh]);
    expect(await till(A).waiting()).toEqual({});
  });

  it("a payment for a deleted order doesn't hold the till up", async () => {
    const A = await seedBranch();
    const gone = randomUUID();
    // No clear waiting: the till must keep the payment and try again.
    expect(await till(A).sendPayment(gone, ago(HOUR))).toBe(false);
    await deleteButton(A, await ownerOf(A));
    expect(await till(A).sendPayment(gone, ago(HOUR))).toBe(true);
    expect(await till(A).sendPayment(gone, new Date(Date.now() + HOUR))).toBe(false);
  });
});

describe("delete-business-data command", () => {
  let client: Client;
  beforeAll(async () => {
    client = new Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
  });
  afterAll(() => client.end());

  it("knows every table that belongs to a business", async () => {
    const present = await script.presentTables(client);
    const known = [...script.DELETE, ...script.KEEP];
    expect([...present].filter((t) => !known.includes(t))).toEqual([]);
    expect(script.DELETE.filter((t: string) => script.KEEP.includes(t))).toEqual([]);
    expect(script.STORE.filter((t: string) => !script.KEEP.includes(t))).toEqual([]);
  });

  it("shows first, then deletes one business only and keeps its setup", async () => {
    const A = await seedBranch();
    const B = await seedBranch();
    for (const f of [A, B]) {
      const t = { business_id: f.businessId, branch_id: f.branchId };
      const id = await order(f, ago(HOUR));
      await db.insert(payments).values({ ...t, order_id: id, amount: 60, status: "paid" });
      await db.insert(expenses).values({ ...t, category: "rent", amount: 10 } as any);
      await db.insert(debtPeople).values({ ...t, name: "Abebe" } as any);
      await db.insert(orderCounters).values({ branch_id: f.branchId, last_number: 41 });
      const [loc] = await db.insert(stockLocations).values({ ...t, name: "Main", slug: "main" } as any).returning();
      const [item] = await db.insert(inventoryItems).values({ ...t, name: "Beer", unit: "pcs" } as any).returning();
      await db.insert(inventoryStock).values({ ...t, inventory_item_id: item.id, location_id: loc.id, quantity: 24 });
      await db.insert(stockMovements).values({ ...t, inventory_item_id: item.id, location_id: loc.id, order_id: id, movement_type: "sale", quantity_delta: -1 });
    }
    const count = async (table: any, f: BranchFixture) =>
      (await db.select().from(table).where(eq(table.business_id, f.businessId))).length;
    const stock = async (f: BranchFixture) =>
      (await db.select().from(inventoryStock).where(eq(inventoryStock.business_id, f.businessId)))[0].quantity;

    const dry = await script.deleteBusinessData(client, A.businessId);
    expect(Object.fromEntries(dry.done)).toMatchObject({ orders: 1, payments: 1, expenses: 1, debt_people: 1 });
    expect(await count(orders, A)).toBe(1);
    expect(await till(A).waiting()).toEqual({});

    const real = await script.deleteBusinessData(client, A.businessId, { apply: true });
    expect(real.tills).toEqual(["POS"]);
    for (const table of [orders, payments, expenses, debtPeople]) {
      expect(await count(table, A)).toBe(0);
      expect(await count(table, B)).toBe(1);
    }
    // The store stays exactly as it was: items, amounts and history.
    expect([await stock(A), await stock(B)]).toEqual([24, 24]);
    expect(await count(inventoryItems, A)).toBe(1);
    expect(await count(stockMovements, A)).toBe(1);
    expect(await count(menuItems, A)).toBe(5);
    expect(await count(users, A)).toBe(2);

    // The time it wrote is the same clock the server uses.
    const waiting = await till(A).waiting();
    expect(Math.abs(new Date(waiting.reviewed_at).getTime() - Date.now())).toBeLessThan(60_000);
    expect(await till(B).waiting()).toEqual({});
  });

  it("with the store: stores and items go too, and the menu can still be sold", async () => {
    const A = await seedBranch();
    const B = await seedBranch();
    const items: Record<string, string> = {};
    for (const f of [A, B]) {
      const t = { business_id: f.businessId, branch_id: f.branchId };
      const [loc] = await db.insert(stockLocations).values({ ...t, name: "Bar", slug: "bar" }).returning();
      const [item] = await db.insert(inventoryItems).values({ ...t, name: "Milk", unit: "ml" } as any).returning();
      items[f.branchId] = item.id;
      await db.insert(inventoryStock).values({ ...t, inventory_item_id: item.id, location_id: loc.id, quantity: 500 });
      await db.insert(stockMovements).values({ ...t, inventory_item_id: item.id, location_id: loc.id, movement_type: "restock", quantity_delta: 500 });
      const [recipe] = await db.insert(recipes).values({
        ...t, menu_item_id: f.items.macchiato, name: "Macchiato", deduct_from_location_id: loc.id, deduct_strategy: "fixed_location",
      }).returning();
      await db.insert(recipeIngredients).values({ ...t, recipe_id: recipe.id, inventory_item_id: item.id, quantity: 50, unit: "ml" } as any);
      await db.update(users).set({ meta: { store_location_ids: [loc.id], note: "keep" } }).where(eq(users.id, f.waiterId));
      await db.insert(role_permissions).values({
        business_id: f.businessId, role: "admin",
        permissions: { inventory: { read: true, write: true, update: true, delete: false, locations: [loc.id] } } as any,
      });
    }
    const count = async (table: any, f: BranchFixture) =>
      (await db.select().from(table).where(eq(table.business_id, f.businessId))).length;
    const store = [stockLocations, inventoryItems, inventoryStock, stockMovements, recipeIngredients];

    await script.deleteBusinessData(client, A.businessId, { withStore: true }); // only shows
    for (const table of store) expect(await count(table, A)).toBe(1);

    await script.deleteBusinessData(client, A.businessId, { apply: true, withStore: true });
    for (const table of store) {
      expect(await count(table, A)).toBe(0);
      expect(await count(table, B)).toBe(1);
    }
    expect(await count(menuItems, A)).toBe(5);
    const [waiter] = await db.select().from(users).where(eq(users.id, A.waiterId));
    expect(waiter.meta).toEqual({ note: "keep" });
    const [role] = await db.select().from(role_permissions).where(eq(role_permissions.business_id, A.businessId));
    expect(role.permissions).toEqual({ inventory: { read: true, write: true, update: true, delete: false } });

    const id = randomUUID();
    const res = await http().post("/api/orders/sync").set("X-Device-Token", A.deviceToken).send({
      orders: [{
        id, employee_id: A.waiterId, type: "cafe", status: "pending", payment_status: "pending", total_amount: 60,
        created_at: new Date().toISOString(),
        items: [{ id: randomUUID(), menu_item_id: A.items.macchiato, quantity: 1, unit_price: 60, subtotal: 60 }],
      }],
      payments: [],
    });
    expect((res.body.data ?? res.body).persisted_ids).toEqual([id]);
    expect(await orderIds(A)).toEqual([id]);
  });

  it("refuses a name that doesn't match exactly one business", async () => {
    await expect(script.findBusiness(client, "no such cafe")).rejects.toThrow(/No business/);
    await seedBranch();
    await seedBranch();
    await expect(script.findBusiness(client, "Test Biz")).rejects.toThrow(/More than one/);
  });
});
