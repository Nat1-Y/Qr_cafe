// The owner's Store: locations can be edited (and keep the type picked), and
// Item history for "today" really shows today's changes. It used to stop at
// the first second of the day, so "today" was always empty.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { users } from "../src/db/tables";
import { resolveBranchTimezone, todayInZone } from "../src/common/time/branch-timezone";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let token: string;
const http = () => request(app.getHttpServer());
const as = (r: request.Test) => r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", A.branchId);

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  const username = `store-owner-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: A.businessId,
    name: "Owner",
    username,
    password_hash: await hash("owner-pass", 4),
    role: "owner",
    is_active: true,
  });
  token = (await http().post("/api/auth/login").send({ username, password: "owner-pass" }).expect(201)).body.token
    .access_token;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Store", () => {
  let locationId: string;
  const itemName = `Store test sugar ${randomUUID().slice(0, 6)}`;

  it("adds a location, then edits its name and type", async () => {
    const created = await as(http().post("/api/stock-locations"))
      .send({ name: "Back room", location_type: "storage" })
      .expect(201);
    locationId = created.body.data.location.id;

    const saved = await as(http().put(`/api/stock-locations/${locationId}`))
      .send({ name: "Cold room", location_type: "cold_storage", description: "Drinks fridge" })
      .expect(200);
    expect(saved.body.data.location).toMatchObject({
      name: "Cold room",
      location_type: "cold_storage",
      description: "Drinks fridge",
    });
  });

  it("refuses a type the server does not know", async () => {
    await as(http().put(`/api/stock-locations/${locationId}`)).send({ location_type: "kitchen" }).expect(400);
  });

  it("Item history for today shows today's changes", async () => {
    await as(http().post("/api/inventory"))
      .send({
        name: itemName,
        unit: "kg",
        base_unit: "g",
        pieces_per_unit: 1000,
        min_quantity: 0,
        stock_by_location: [{ location_id: locationId, quantity: 500 }],
      })
      .expect(201);

    const today = todayInZone(await resolveBranchTimezone(A.branchId));
    const res = await as(http().get(`/api/inventory/ledger?date_from=${today}&date_to=${today}&limit=50`)).expect(200);
    const names = res.body.data.movements.map((m: { item_name: string }) => m.item_name);
    expect(names).toContain(itemName);

    // A day long ago has none of it.
    const old = await as(http().get("/api/inventory/ledger?date_from=2020-01-01&date_to=2020-01-01")).expect(200);
    expect(old.body.data.movements.map((m: { item_name: string }) => m.item_name)).not.toContain(itemName);
  });
});
