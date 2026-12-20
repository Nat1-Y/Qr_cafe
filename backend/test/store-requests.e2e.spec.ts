// Storekeeper requests: Item request (another store's keeper OKs, then the
// owner, then the items move) and Purchase request (owner OKs or sends back,
// the purchaser buys, the storekeeper receives and the items go in).
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, eq, like } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { notifications, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
const http = () => request(app.getHttpServer());
const as = (token: string) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", A.branchId).set("X-Device-Token", A.deviceToken);

async function person(role: string, branch = true) {
  const username = `sr-${role}-${randomUUID().slice(0, 8)}`;
  const [row] = await db
    .insert(users)
    .values({
      business_id: A.businessId,
      branch_id: branch ? A.branchId : null,
      name: role,
      username,
      password_hash: await hash("sr-pass-1234", 4),
      role,
      is_active: true,
    })
    .returning({ id: users.id });
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", A.deviceToken)
    .send({ username, password: "sr-pass-1234" })
    .expect(201);
  return { id: row.id, token: res.body.token.access_token as string };
}

let owner: { id: string; token: string };
let keeperA: { id: string; token: string }; // Bar 1
let keeperB: { id: string; token: string }; // Bar 2
let buyer: { id: string; token: string }; // purchaser
let bar1: string;
let bar2: string;
let colaId: string;

const qtyAt = async (itemId: string, loc: string) => {
  const res = await as(owner.token)(http().get(`/api/inventory/${itemId}`)).expect(200);
  return res.body.data.item.stock_by_location.find((s: { location_id: string }) => s.location_id === loc)?.quantity ?? 0;
};

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  owner = await person("owner", false);
  keeperA = await person("storekeeper");
  keeperB = await person("storekeeper");
  buyer = await person("purchaser");

  const add = async (name: string) =>
    (await as(owner.token)(http().post("/api/stock-locations")).send({ name }).expect(201)).body.data.location.id as string;
  bar1 = await add(`Bar 1 ${randomUUID().slice(0, 4)}`);
  bar2 = await add(`Bar 2 ${randomUUID().slice(0, 4)}`);
  await as(owner.token)(http().put(`/api/users/${keeperA.id}/stores`)).send({ store_location_ids: [bar1] }).expect(200);
  await as(owner.token)(http().put(`/api/users/${keeperB.id}/stores`)).send({ store_location_ids: [bar2] }).expect(200);

  const cola = await as(owner.token)(http().post("/api/inventory/store-add"))
    .send({ location_id: bar2, name: `Cola ${randomUUID().slice(0, 4)}`, unit: "bottle", quantity: 20 })
    .expect(201);
  colaId = cola.body.data.item.id;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Item request", () => {
  let id: string;

  it("asking for more than the store has is refused", async () => {
    const res = await as(keeperA.token)(http().post("/api/store-requests"))
      .send({ kind: "item", from_location_id: bar2, to_location_id: bar1, items: [{ inventory_item_id: colaId, quantity: 99 }] })
      .expect(400);
    expect(res.body.message).toContain("only 20");
  });

  it("goes first to the other store's keeper", async () => {
    const res = await as(keeperA.token)(http().post("/api/store-requests"))
      .send({ kind: "item", from_location_id: bar2, to_location_id: bar1, note: "For tonight", items: [{ inventory_item_id: colaId, quantity: 5 }] })
      .expect(201);
    id = res.body.data.request.id;
    expect(res.body.data.request).toMatchObject({ kind: "item", status: "waiting_store", note: "For tonight" });
    expect(res.body.data.request.items[0]).toMatchObject({ quantity: 5, unit: "bottle" });

    const todo = await as(keeperB.token)(http().get("/api/store-requests?scope=todo")).expect(200);
    expect(todo.body.data.requests.map((r: { id: string }) => r.id)).toContain(id);
  });

  it("the asker can't approve it; the other keeper can, then the owner", async () => {
    await as(keeperA.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);
    const ok = await as(keeperB.token)(http().post(`/api/store-requests/${id}/approve`)).expect(201);
    expect(ok.body.data.request.status).toBe("waiting_owner");
    await as(keeperB.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);

    const done = await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(201);
    expect(done.body.data.request.status).toBe("done");
    expect(await qtyAt(colaId, bar1)).toBe(5);
    expect(await qtyAt(colaId, bar2)).toBe(15);
    // A second tap does nothing.
    await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);
    expect(await qtyAt(colaId, bar2)).toBe(15);
  });
});

describe("Item request final approver", () => {
  const settings = (token: string) =>
    as(token)(http().get("/api/settings/system/item-request-final-approver")).set("X-App-Client", "tauri-pos-app");
  const save = (token: string, final_approver: string) =>
    as(token)(http().put("/api/settings/system/item-request-final-approver"))
      .set("X-App-Client", "tauri-pos-app")
      .send({ final_approver });

  afterAll(async () => {
    await save(owner.token, "owner").expect(200);
  });

  it("defaults to the owner, and a storekeeper cannot change it", async () => {
    const got = await settings(owner.token).expect(200);
    expect(got.body.data.final_approver).toBe("owner");
    await settings(keeperA.token).expect(403);
    await save(keeperA.token, "store").expect(403);
  });

  it("when the store is the final approver, that store's OK moves the items", async () => {
    await save(owner.token, "store").expect(200);
    const beforeA = await qtyAt(colaId, bar1);
    const beforeB = await qtyAt(colaId, bar2);
    const created = await as(keeperA.token)(http().post("/api/store-requests"))
      .send({ kind: "item", from_location_id: bar2, to_location_id: bar1, items: [{ inventory_item_id: colaId, quantity: 2 }] })
      .expect(201);
    const id = created.body.data.request.id as string;
    expect(created.body.data.request.status).toBe("waiting_store");

    await as(keeperA.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);
    const done = await as(keeperB.token)(http().post(`/api/store-requests/${id}/approve`)).expect(201);
    expect(done.body.data.request.status).toBe("done");
    expect(await qtyAt(colaId, bar1)).toBe(beforeA + 2);
    expect(await qtyAt(colaId, bar2)).toBe(beforeB - 2);
    await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);
  });

  it("purchase requests still wait for the owner", async () => {
    await save(owner.token, "store").expect(200);
    const res = await as(keeperA.token)(http().post("/api/store-requests"))
      .send({ kind: "purchase", to_location_id: bar1, items: [{ inventory_item_id: colaId, quantity: 1 }] })
      .expect(201);
    expect(res.body.data.request.status).toBe("waiting_owner");
    await as(owner.token)(http().post(`/api/store-requests/${res.body.data.request.id}/cancel`)).expect(201);
  });

  it("another business keeps its own final approver", async () => {
    await save(owner.token, "store").expect(200);
    const B = await seedBranch();
    const username = `sr-ownerb-${randomUUID().slice(0, 8)}`;
    await db.insert(users).values({
      business_id: B.businessId,
      branch_id: null,
      name: "owner",
      username,
      password_hash: await hash("sr-pass-1234", 4),
      role: "owner",
      is_active: true,
    });
    const login = await http()
      .post("/api/auth/login")
      .set("X-Device-Token", B.deviceToken)
      .send({ username, password: "sr-pass-1234" })
      .expect(201);
    const got = await http()
      .get("/api/settings/system/item-request-final-approver")
      .set("Authorization", `Bearer ${login.body.token.access_token}`)
      .set("X-Branch-Id", B.branchId)
      .set("X-Device-Token", B.deviceToken)
      .set("X-App-Client", "tauri-pos-app")
      .expect(200);
    expect(got.body.data.final_approver).toBe("owner");
  });
});

describe("Purchase request", () => {
  let id: string;
  const lemon = `Lemon ${randomUUID().slice(0, 4)}`;

  it("only storekeepers and the owner can ask", async () => {
    await as(buyer.token)(http().post("/api/store-requests"))
      .send({ kind: "purchase", to_location_id: bar1, items: [{ inventory_item_id: colaId, quantity: 1 }] })
      .expect(403);
    // Not your store.
    await as(keeperA.token)(http().post("/api/store-requests"))
      .send({ kind: "purchase", to_location_id: bar2, items: [{ inventory_item_id: colaId, quantity: 1 }] })
      .expect(403);
  });

  it("goes to the owner, who can send it back with a note", async () => {
    const res = await as(keeperA.token)(http().post("/api/store-requests"))
      .send({
        kind: "purchase",
        to_location_id: bar1,
        items: [
          { inventory_item_id: colaId, quantity: 10 },
          { name: lemon, unit: "kg", quantity: 3 },
        ],
      })
      .expect(201);
    id = res.body.data.request.id;
    expect(res.body.data.request.status).toBe("waiting_owner");

    await as(owner.token)(http().post(`/api/store-requests/${id}/send-back`)).send({ note: "" }).expect(400);
    const back = await as(owner.token)(http().post(`/api/store-requests/${id}/send-back`))
      .send({ note: "Too many cola, make it 8" })
      .expect(201);
    expect(back.body.data.request).toMatchObject({ status: "sent_back", back_note: "Too many cola, make it 8" });
    expect(back.body.data.request.can.edit).toBe(false); // the owner sees it, the asker fixes it
  });

  it("the storekeeper fixes it and sends it again", async () => {
    const res = await as(keeperA.token)(http().put(`/api/store-requests/${id}`))
      .send({
        to_location_id: bar1,
        items: [
          { inventory_item_id: colaId, quantity: 8 },
          { name: lemon, unit: "kg", quantity: 3 },
        ],
      })
      .expect(200);
    expect(res.body.data.request).toMatchObject({ status: "waiting_owner", rounds: 2 });
    expect(res.body.data.request.items.map((i: { quantity: number }) => i.quantity)).toEqual([8, 3]);
  });

  it("owner approves; the purchaser sees it and marks it bought", async () => {
    await as(buyer.token)(http().post(`/api/store-requests/${id}/bought`)).expect(403);
    await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(201);

    const todo = await as(buyer.token)(http().get("/api/store-requests?scope=todo")).expect(200);
    const mine = todo.body.data.requests.find((r: { id: string }) => r.id === id);
    expect(mine).toMatchObject({ requested_by_name: "storekeeper", to: { id: bar1 } });

    await as(keeperA.token)(http().post(`/api/store-requests/${id}/bought`)).expect(403);
    const b = await as(buyer.token)(http().post(`/api/store-requests/${id}/bought`)).send({ note: "Merkato shop" }).expect(201);
    expect(b.body.data.request).toMatchObject({ status: "bought", bought_note: "Merkato shop" });

    const [alert] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.user_id, keeperA.id), like(notifications.title, "Bought:%")));
    expect(alert).toBeTruthy();
  });

  it("only that store's keeper receives it, and the items go in", async () => {
    await as(keeperB.token)(http().post(`/api/store-requests/${id}/receive`)).expect(403);
    const r = await as(keeperA.token)(http().post(`/api/store-requests/${id}/receive`)).expect(201);
    expect(r.body.data.request.status).toBe("received");
    expect(await qtyAt(colaId, bar1)).toBe(15);

    const lemonId = r.body.data.request.items[1].inventory_item_id;
    expect(lemonId).toBeTruthy();
    expect(await qtyAt(lemonId, bar1)).toBe(3);
    await as(keeperA.token)(http().post(`/api/store-requests/${id}/receive`)).expect(403);
  });

  it("history shows the storekeeper their requests", async () => {
    const res = await as(keeperA.token)(http().get("/api/store-requests?scope=all")).expect(200);
    const statuses = res.body.data.requests.map((r: { status: string }) => r.status).sort();
    expect(statuses).toEqual(["cancelled", "done", "done", "received"]);
  });
});
