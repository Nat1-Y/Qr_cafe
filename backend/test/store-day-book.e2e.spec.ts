// Store day book: how many of each item there were on any day. The past is
// worked out backwards from today's amount, so every line must add up:
// was + came in - sold - given + fixed = left. Owners only.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { inventoryItems, inventoryStock, stockMovements, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let owner: string;
let keeper: string;
let manager: string;
let bar: string;
let kitchen: string;
let beer: string;

const get = (token: string, query: string, branch = A) =>
  request(app.getHttpServer())
    .get(`/api/inventory/day-book?${query}`)
    .set("Authorization", `Bearer ${token}`)
    .set("X-Branch-Id", branch.branchId)
    .set("X-Device-Token", branch.deviceToken);

async function person(role: string, at: BranchFixture, branch: boolean) {
  const username = `book-${role}-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: at.businessId,
    branch_id: branch ? at.branchId : null,
    name: role,
    username,
    password_hash: await hash("book-pass-1", 4),
    role,
    is_active: true,
  });
  const res = await request(app.getHttpServer())
    .post("/api/auth/login")
    .set("X-Device-Token", at.deviceToken)
    .send({ username, password: "book-pass-1" })
    .expect(201);
  return res.body.token.access_token as string;
}

type Line = { was: number; came_in: number; sold: number; given: number; fixed: number; left: number };
const nums = (l: Line) => [l.was, l.came_in, l.sold, l.given, l.fixed, l.left];
const read = async (query: string) =>
  (await get(owner, query).expect(200)).body.data as {
    items: (Line & { location_id: string; inventory_item_id: string })[];
    days: (Line & { day: string })[];
  };
const at = async (location: string, query: string) =>
  nums((await read(query)).items.find((i) => i.location_id === location && i.inventory_item_id === beer)!);

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  owner = await person("owner", A, false);
  keeper = await person("storekeeper", A, true);
  manager = await person("admin", A, true);
  const store = async (name: string) =>
    (
      await request(app.getHttpServer())
        .post("/api/stock-locations")
        .set("Authorization", `Bearer ${owner}`)
        .set("X-Branch-Id", A.branchId)
        .set("X-Device-Token", A.deviceToken)
        .send({ name, location_type: "storage" })
        .expect(201)
    ).body.data.location.id as string;
  bar = await store("Bar");
  kitchen = await store("Kitchen");

  const tenant = { business_id: A.businessId, branch_id: A.branchId };
  const [item] = await db
    .insert(inventoryItems)
    .values({ ...tenant, name: "Beer", unit: "piece", base_unit: "piece" })
    .returning({ id: inventoryItems.id });
  beer = item.id;
  const move = (location_id: string, movement_type: string, quantity_delta: number, when: string) =>
    db.insert(stockMovements).values({
      ...tenant,
      inventory_item_id: beer,
      location_id,
      movement_type,
      quantity_delta,
      created_at: new Date(when),
    });
  await move(bar, "initial", 100, "2026-01-05T06:00:00Z");
  await move(bar, "sale", -10, "2026-01-05T12:00:00Z");
  // 22:30 UTC on the 5th is 01:30 on the 6th in Addis Ababa.
  await move(bar, "sale", -5, "2026-01-05T22:30:00Z");
  await move(bar, "sale_reversal", 2, "2026-01-06T09:00:00Z");
  await move(bar, "transfer_out", -20, "2026-01-06T10:00:00Z");
  await move(kitchen, "transfer_in", 20, "2026-01-06T10:00:00Z");
  await move(bar, "purchase", 30, "2026-01-08T09:00:00Z");
  await move(bar, "count", -4, "2026-01-08T10:00:00Z");
  await db.insert(inventoryStock).values({ ...tenant, inventory_item_id: beer, location_id: bar, quantity: 93 });
  // The kitchen's 20 were taken out later and its stock row is gone.
  await move(kitchen, "adjustment", -20, "2026-01-09T10:00:00Z");
});
beforeEach(() => resetRateLimits(app));
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Store day book", () => {
  it("shows one day, counted in the cafe's own time", async () => {
    expect(await at(bar, "date_from=2026-01-05&date_to=2026-01-05")).toEqual([0, 100, 10, 0, 0, 90]);
    expect(await at(bar, "date_from=2026-01-06&date_to=2026-01-06")).toEqual([90, 0, 3, 20, 0, 67]);
    expect(await at(bar, "date_from=2026-01-07&date_to=2026-01-07")).toEqual([67, 0, 0, 0, 0, 67]);
  });

  it("adds up many days, and today ends with the amount in the store", async () => {
    expect(await at(bar, "date_from=2026-01-05&date_to=2026-01-08")).toEqual([0, 130, 13, 20, -4, 93]);
    expect(await at(bar, "date_from=2026-01-08&date_to=2026-01-05")).toEqual([0, 130, 13, 20, -4, 93]);
    expect(await at(bar, "")).toEqual([93, 0, 0, 0, 0, 93]);
  });

  it("still shows an item that has since left the store", async () => {
    expect(await at(kitchen, "date_from=2026-01-07&date_to=2026-01-07")).toEqual([20, 0, 0, 0, 0, 20]);
  });

  it("shows one item day by day, newest first", async () => {
    const { days, items } = await read(`date_from=2026-01-05&date_to=2026-01-08&item_id=${beer}&location_id=${bar}`);
    expect(items).toHaveLength(1);
    expect(days.map((d) => [d.day, ...nums(d)])).toEqual([
      ["2026-01-08", 67, 30, 0, 0, -4, 93],
      ["2026-01-07", 67, 0, 0, 0, 0, 67],
      ["2026-01-06", 90, 0, 3, 20, 0, 67],
      ["2026-01-05", 0, 100, 10, 0, 0, 90],
    ]);
  });

  it("is for the owner only, and only their own business", async () => {
    await get(keeper, "").expect(403);
    await get(manager, "").expect(403);
    const B = await seedBranch();
    const other = await person("owner", B, false);
    const res = await get(other, `item_id=${beer}&date_from=2026-01-05&date_to=2026-01-08`, B).expect(200);
    expect(res.body.data.items).toEqual([]);
  });

  it("refuses a wrong date", async () => {
    await get(owner, "date_from=abc").expect(400);
    await get(owner, "date_from=2026-13-45").expect(400);
  });
});
