// The new Store: "New item" (name, unit, how many, low stock alert) adds to
// one store. A storekeeper sees only the stores given to them and can't add,
// move, set, edit or delete: items come in through requests.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let owner: string;
let keeper: string;
let keeperId: string;
const http = () => request(app.getHttpServer());
const as = (token: string) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", A.branchId).set("X-Device-Token", A.deviceToken);

async function person(role: string, branch = true) {
  const username = `sk-${role}-${randomUUID().slice(0, 8)}`;
  const [row] = await db
    .insert(users)
    .values({
      business_id: A.businessId,
      branch_id: branch ? A.branchId : null,
      name: role,
      username,
      password_hash: await hash("sk-pass-1234", 4),
      role,
      is_active: true,
    })
    .returning({ id: users.id });
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", A.deviceToken)
    .send({ username, password: "sk-pass-1234" })
    .expect(201);
  return { id: row.id, token: res.body.token.access_token as string };
}

let bar1: string;
let bar2: string;
let kitchen: string;

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  owner = (await person("owner", false)).token;
  ({ id: keeperId, token: keeper } = await person("storekeeper"));

  const add = async (name: string) =>
    (await as(owner)(http().post("/api/stock-locations")).send({ name, location_type: "storage" }).expect(201)).body
      .data.location.id as string;
  bar1 = await add(`Bar 1 ${randomUUID().slice(0, 4)}`);
  bar2 = await add(`Bar 2 ${randomUUID().slice(0, 4)}`);
  kitchen = await add(`Kitchen ${randomUUID().slice(0, 4)}`);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

const qtyAt = (item: { stock_by_location: { location_id: string; quantity: number }[] }, loc: string) =>
  item.stock_by_location.find((s) => s.location_id === loc)?.quantity ?? null;

describe("Signing in on a storekeeper's own phone", () => {
  const tag = randomUUID().slice(0, 8);
  const signIn = (username: string, password: string) =>
    http()
      .post("/api/auth/login")
      .set("X-Device-Token", A.deviceToken)
      .send({ username, password, portal: "staff" });

  beforeAll(async () => {
    resetRateLimits(app);
    const base = { business_id: A.businessId, branch_id: A.branchId, role: "storekeeper", is_active: true };
    await db.insert(users).values([
      { ...base, name: `Abebe Kebede ${tag}`, username: `abebe${tag}`, password_hash: await hash("4821", 4) },
      { ...base, name: `Abebe Kebede ${tag}`, username: `abebe2${tag}`, password_hash: await hash("7350", 4) },
    ]);
  });
  beforeEach(() => resetRateLimits(app));

  it("takes the username with a capital letter or a space, as phones type it", async () => {
    for (const typed of [`abebe${tag}`, `Abebe${tag}`, ` ABEBE${tag} `]) {
      const res = await signIn(typed, "4821").expect(201);
      expect(res.body.user.username).toBe(`abebe${tag}`);
    }
  });

  it("takes their full name too; the PIN picks who it is", async () => {
    expect((await signIn(`abebe kebede ${tag}`, "4821").expect(201)).body.user.username).toBe(`abebe${tag}`);
    expect((await signIn(`Abebe Kebede ${tag}`, "7350").expect(201)).body.user.username).toBe(`abebe2${tag}`);
  });

  it("still refuses a wrong PIN, part of a name, and a phone that isn't set up", async () => {
    await signIn(`Abebe${tag}`, "0000").expect(401);
    await signIn("abebe", "4821").expect(401);
    await http().post("/api/auth/login").send({ username: `abebe${tag}`, password: "4821", portal: "staff" }).expect(401);
  });
});

describe("Orders and money are not a storekeeper's", () => {
  beforeAll(() => resetRateLimits(app));

  it("refuses orders, sales totals, payments and expenses, for storekeepers and purchasers", async () => {
    const buyer = (await person("purchaser")).token;
    for (const token of [keeper, buyer]) {
      for (const path of ["orders?page=1&limit=25", "orders/z-report", "payments/history", "payments/customer", "expenses", "organizations"]) {
        await as(token)(http().get(`/api/${path}`)).expect(403);
      }
      const mine = await as(token)(http().get("/api/role-permissions/me")).expect(200);
      expect(mine.body.data.permissions.orders.read).toBe(false);
      expect(mine.body.data.permissions.payments.read).toBe(false);
      expect(mine.body.data.permissions.inventory.read).toBe(true);
    }
  });

  it("stays closed when the owner's role settings say open; managers still get in", async () => {
    // A storekeeper has fixed pages: the Roles page can't open anything for them.
    const me = await as(owner)(http().get("/api/role-permissions/me")).expect(200);
    await as(owner)(http().put("/api/role-permissions/storekeeper")).send({ permissions: me.body.data.permissions }).expect(400);
    await as(keeper)(http().get("/api/orders?page=1&limit=25")).expect(403);
    const manager = (await person("admin")).token;
    await as(manager)(http().get("/api/orders?page=1&limit=25")).expect(200);
  });
});

describe("New item in a store", () => {
  const sugar = `Sugar ${randomUUID().slice(0, 6)}`;
  let sugarId: string;

  it("makes a new item with its unit, amount and low stock alert", async () => {
    const res = await as(owner)(http().post("/api/inventory/store-add"))
      .send({ location_id: bar1, name: sugar, unit: "kg", quantity: 10, min_quantity: 3 })
      .expect(201);
    expect(res.body.data.created).toBe(true);
    const item = res.body.data.item;
    sugarId = item.id;
    expect(item).toMatchObject({ name: sugar, unit: "kg", base_unit: "kg", min_quantity: 3 });
    expect(qtyAt(item, bar1)).toBe(10);
  });

  it("the same name (any case) adds to the same item, not a new one", async () => {
    const res = await as(owner)(http().post("/api/inventory/store-add"))
      .send({ location_id: bar1, name: `  ${sugar.toUpperCase()} `, unit: "kg", quantity: 5 })
      .expect(201);
    expect(res.body.data.created).toBe(false);
    expect(res.body.data.item.id).toBe(sugarId);
    expect(qtyAt(res.body.data.item, bar1)).toBe(15);
  });

  it("refuses a missing name or a bad amount", async () => {
    await as(owner)(http().post("/api/inventory/store-add")).send({ location_id: bar1, name: " ", unit: "kg", quantity: 1 }).expect(400);
    await as(owner)(http().post("/api/inventory/store-add")).send({ location_id: bar1, name: "X", unit: "kg", quantity: -2 }).expect(400);
  });
});

describe("Storekeeper", () => {
  const milk = `Milk ${randomUUID().slice(0, 6)}`;
  let milkId: string;

  it("with no stores given, sees no stores", async () => {
    const res = await as(keeper)(http().get("/api/stock-locations")).expect(200);
    expect(res.body.data.locations).toEqual([]);
  });

  it("the owner gives Bar 1 and Bar 2; only real stores are kept", async () => {
    const res = await as(owner)(http().put(`/api/users/${keeperId}/stores`))
      .send({ store_location_ids: [bar1, bar2, randomUUID()] })
      .expect(200);
    expect(res.body.data.store_location_ids.sort()).toEqual([bar1, bar2].sort());
    const user = await as(owner)(http().get(`/api/users/${keeperId}`)).expect(200);
    expect(user.body.data.user.store_location_ids.sort()).toEqual([bar1, bar2].sort());
  });

  it("sees only Bar 1 and Bar 2", async () => {
    const res = await as(keeper)(http().get("/api/stock-locations")).expect(200);
    const ids = res.body.data.locations.map((l: { id: string }) => l.id).sort();
    expect(ids).toEqual([bar1, bar2].sort());
    await as(keeper)(http().get(`/api/stock-locations/${kitchen}`)).expect(404);
  });

  it("can't add a new item, more of one, or move items, even in their own store", async () => {
    const made = await as(owner)(http().post("/api/inventory/store-add"))
      .send({ location_id: bar2, name: milk, unit: "l", quantity: 10, min_quantity: 2 })
      .expect(201);
    milkId = made.body.data.item.id;

    const res = await as(keeper)(http().post("/api/inventory/store-add"))
      .send({ location_id: bar2, name: "My new item", unit: "l", quantity: 6 })
      .expect(403);
    expect(res.body.message).toContain("Send an item request or a purchase request");
    await as(keeper)(http().post("/api/inventory/store-add"))
      .send({ location_id: bar2, item_id: milkId, name: milk, unit: "l", quantity: 4 })
      .expect(403);
    await as(keeper)(http().post("/api/inventory"))
      .send({ name: "My new item", unit: "l", stock_by_location: [{ location_id: bar2, quantity: 5 }] })
      .expect(403);
    await as(keeper)(http().put(`/api/inventory/${milkId}/quantity`)).send({ location_id: bar2, delta: 1 }).expect(403);
    await as(keeper)(http().post("/api/inventory/transfers"))
      .send({ from_location_id: bar2, to_location_id: bar1, items: [{ inventory_item_id: milkId, quantity: 1 }] })
      .expect(403);

    const after = await as(owner)(http().get(`/api/inventory/${milkId}`)).expect(200);
    expect(qtyAt(after.body.data.item, bar2)).toBe(10);
  });

  it("can't set, lower, edit or delete", async () => {
    await as(keeper)(http().put(`/api/inventory/${milkId}/quantity`)).send({ location_id: bar2, quantity: 0 }).expect(403);
    await as(keeper)(http().put(`/api/inventory/${milkId}/quantity`)).send({ location_id: bar2, delta: -3 }).expect(403);
    await as(keeper)(http().put(`/api/inventory/${milkId}`)).send({ name: "Renamed" }).expect(403);
    await as(keeper)(http().delete(`/api/inventory/${milkId}`)).expect(403);
    await as(keeper)(http().post("/api/stock-locations")).send({ name: "My own store" }).expect(403);
    await as(keeper)(http().put(`/api/stock-locations/${bar2}`)).send({ name: "Renamed" }).expect(403);
  });

  it("sees amounts only for their stores", async () => {
    // The owner puts milk in the kitchen too.
    await as(owner)(http().post("/api/inventory/store-add"))
      .send({ location_id: kitchen, item_id: milkId, name: milk, unit: "l", quantity: 9 })
      .expect(201);
    const res = await as(keeper)(http().get(`/api/inventory/${milkId}`)).expect(200);
    const locs = res.body.data.item.stock_by_location.map((s: { location_id: string }) => s.location_id);
    expect(locs).toEqual([bar2]);
  });

  it("taking a store away hides it", async () => {
    await as(owner)(http().put(`/api/users/${keeperId}/stores`)).send({ store_location_ids: [bar1] }).expect(200);
    const res = await as(keeper)(http().get("/api/stock-locations")).expect(200);
    expect(res.body.data.locations.map((l: { id: string }) => l.id)).toEqual([bar1]);
    const [row] = await db.select({ meta: users.meta }).from(users).where(eq(users.id, keeperId));
    expect((row.meta as { store_location_ids: string[] }).store_location_ids).toEqual([bar1]);
  });
});
