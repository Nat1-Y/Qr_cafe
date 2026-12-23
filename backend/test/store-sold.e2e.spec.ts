// Items sold, for storekeepers: what orders took out of THEIR stores, never
// what another store sold. Changed orders count as changed; cancelled don't.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { orders, stockMovements, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let owner: string;
let keeper: string;
let keeperId: string;
let bar: string;
let kitchen: string;
let coffee: string;
let injera: string;

const http = () => request(app.getHttpServer());
const as = (token: string) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", A.branchId).set("X-Device-Token", A.deviceToken);

async function person(role: string, branch: boolean) {
  const username = `sold-${role}-${randomUUID().slice(0, 8)}`;
  const [row] = await db
    .insert(users)
    .values({
      business_id: A.businessId,
      branch_id: branch ? A.branchId : null,
      name: role,
      username,
      password_hash: await hash("sold-pass-1", 4),
      role,
      is_active: true,
    })
    .returning({ id: users.id });
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", A.deviceToken)
    .send({ username, password: "sold-pass-1" })
    .expect(201);
  return { id: row.id, token: res.body.token.access_token as string };
}

const line = (id: string, name: string, quantity: number, main: string) => ({
  menu_item_id: id,
  menu_item_name: name,
  quantity,
  unit_price: 60,
  subtotal: 60 * quantity,
  main_category: main,
  item_type: "cafe",
});

async function sell(macchiato: number, firfir: number) {
  const items = [
    ...(macchiato ? [line(A.items.macchiato, "Macchiato", macchiato, "barista")] : []),
    ...(firfir ? [line(A.items.firfir, "Firfir", firfir, "kitchen")] : []),
  ];
  const res = await http()
    .post("/api/orders/cafe")
    .set("X-Device-Token", A.deviceToken)
    .send({
      employee_id: A.waiterId,
      waiter_id: A.waiterId,
      created_by_id: A.waiterId,
      type: "cafe",
      table_number: 3,
      items,
      total_amount: 60 * (macchiato + firfir),
    })
    .expect(201);
  return res.body.data.order.id as string;
}

type Row = { location_id: string; inventory_item_id: string; sold: number; left: number };
const sold = async (token: string, query = ""): Promise<Row[]> =>
  (await as(token)(http().get(`/api/inventory/sold${query}`)).expect(200)).body.data.items;
const brief = (rows: Row[]) => rows.map((r) => [r.location_id, r.inventory_item_id, r.sold, r.left]);

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  owner = (await person("owner", false)).token;
  ({ id: keeperId, token: keeper } = await person("storekeeper", true));

  const store = async (name: string) =>
    (await as(owner)(http().post("/api/stock-locations")).send({ name, location_type: "storage" }).expect(201)).body
      .data.location.id as string;
  const item = async (location_id: string, name: string) =>
    (
      await as(owner)(http().post("/api/inventory/store-add"))
        .send({ location_id, name: `${name} ${randomUUID().slice(0, 6)}`, unit: "piece", quantity: 100 })
        .expect(201)
    ).body.data.item.id as string;
  const recipe = (menuId: string, location: string, inventory_item_id: string, quantity: number) =>
    as(owner)(http().put(`/api/recipes/menu-item/${menuId}`))
      .send({
        deduct_strategy: "fixed_location",
        deduct_from_location_id: location,
        ingredients: [{ inventory_item_id, quantity }],
      })
      .expect(200);

  bar = await store("Bar");
  kitchen = await store("Kitchen");
  coffee = await item(bar, "Coffee");
  injera = await item(kitchen, "Injera");
  await recipe(A.items.macchiato, bar, coffee, 2);
  await recipe(A.items.firfir, kitchen, injera, 1);
  await sell(3, 4); // 6 coffee from the bar, 4 injera from the kitchen
});
beforeEach(() => resetRateLimits(app));
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Items sold from a store", () => {
  it("a storekeeper with no store sees nothing", async () => {
    expect(await sold(keeper)).toEqual([]);
  });

  it("a storekeeper sees only what their own store sold", async () => {
    await as(owner)(http().put(`/api/users/${keeperId}/stores`)).send({ store_location_ids: [bar] }).expect(200);
    expect(brief(await sold(keeper))).toEqual([[bar, coffee, 6, 94]]);
  });

  it("asking for another store by its id is refused", async () => {
    await as(keeper)(http().get(`/api/inventory/sold?location_id=${kitchen}`)).expect(403);
  });

  it("the owner sees every store", async () => {
    expect(brief(await sold(owner)).sort()).toEqual([[bar, coffee, 6, 94], [kitchen, injera, 4, 96]].sort());
  });

  it("a cancelled order doesn't count", async () => {
    const id = await sell(5, 0);
    expect((await sold(keeper))[0].sold).toBe(16);
    await as(owner)(http().put(`/api/orders/${id}/status`)).send({ status: "cancelled" }).expect(200);
    expect(brief(await sold(keeper))).toEqual([[bar, coffee, 6, 94]]);
  });

  it("an order counts on the day it was made", async () => {
    const id = await sell(1, 0);
    await db.update(orders).set({ created_at: new Date("2026-01-05T09:00:00Z") }).where(eq(orders.id, id));
    expect((await sold(keeper))[0].sold).toBe(6);
    expect((await sold(keeper, "?date_from=2026-01-05&date_to=2026-01-05"))[0].sold).toBe(2);
    expect(await sold(keeper, "?date_from=2026-01-06&date_to=2026-01-06")).toEqual([]);
  });

  it("shows what came into the store in the chosen days", async () => {
    const came = (location_id: string, movement_type: string, quantity_delta: number, created_at?: Date) =>
      db.insert(stockMovements).values({
        business_id: A.businessId,
        branch_id: A.branchId,
        inventory_item_id: coffee,
        location_id,
        movement_type,
        quantity_delta,
        ...(created_at ? { created_at } : {}),
      });
    await came(bar, "transfer_in", 20); // an item request today
    await came(bar, "purchase", 5); // bought today
    await came(bar, "transfer_in", 7, new Date("2026-01-05T09:00:00Z")); // another day
    await came(bar, "adjustment", 50); // a count fix is not "came in"
    await came(kitchen, "transfer_in", 3); // another store

    const row = (await sold(keeper))[0] as Row & { came_in: number };
    expect(row.came_in).toBe(25);
    const old = (await sold(keeper, "?date_from=2026-01-05&date_to=2026-01-05"))[0] as Row & { came_in: number };
    expect(old.came_in).toBe(7);

    type Came = { location_id: string; movement_type: string; came_in: number; came_in_after: number };
    const list = async (token: string, q: string) =>
      ((await as(token)(http().get(`/api/inventory/came-in${q}`)).expect(200)).body.data.items as Came[])
        .map((r) => [r.location_id, r.movement_type, r.came_in, r.came_in_after])
        .sort();
    // The storekeeper sees only their own store.
    expect(await list(keeper, "")).toEqual([[bar, "purchase", 5, 0], [bar, "transfer_in", 20, 0]].sort());
    // From an old day: that day's 7, and today's 20 + 5 came after it.
    expect(await list(keeper, "?date_from=2026-01-05&date_to=2026-01-05")).toEqual(
      [[bar, "purchase", 0, 5], [bar, "transfer_in", 7, 20]].sort(),
    );
    expect((await list(owner, "")).length).toBe(3);
  });

  it("a wrong date is refused", async () => {
    await as(keeper)(http().get("/api/inventory/sold?date_from=abc")).expect(400);
  });
});
