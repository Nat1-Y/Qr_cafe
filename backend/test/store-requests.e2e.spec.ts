// Storekeeper requests: Item request (another store's keeper OKs, then the
// owner, then the items move) and Purchase request (owner OKs or sends back,
// the purchaser buys, the storekeeper receives and the items go in).
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, eq, like } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { inventoryItems, notifications, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { adminSignIn } from "./helpers/admin";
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

  it("the asker sees what the other store's items are, but not how many", async () => {
    const colaIn = async (token: string) => {
      const res = await as(token)(http().get("/api/store-requests/catalog")).expect(200);
      const store = res.body.data.stores.find((s: { id: string }) => s.id === bar2);
      return store.items.find((i: { id: string }) => i.id === colaId);
    };
    expect(await colaIn(keeperA.token)).toMatchObject({ quantity: null, unit: "bottle" });
    // Its own keeper and the owner do see it.
    expect((await colaIn(keeperB.token)).quantity).toBe(20);
    expect((await colaIn(owner.token)).quantity).toBe(20);
  });

  it("asking for too many goes through without saying the amount; the other keeper sees it and sends it back", async () => {
    const res = await as(keeperA.token)(http().post("/api/store-requests"))
      .send({ kind: "item", from_location_id: bar2, to_location_id: bar1, items: [{ inventory_item_id: colaId, quantity: 99 }] })
      .expect(201);
    const big = res.body.data.request;
    expect(big.items[0].in_store).toBeNull();

    const seen = await as(keeperB.token)(http().get(`/api/store-requests/${big.id}`)).expect(200);
    expect(seen.body.data.request.items[0].in_store).toBe(20);
    const no = await as(keeperB.token)(http().post(`/api/store-requests/${big.id}/approve`)).expect(400);
    expect(no.body.message).toContain("only 20");
    await as(keeperB.token)(http().post(`/api/store-requests/${big.id}/send-back`)).send({ note: "Ask for less" }).expect(201);
    await as(keeperA.token)(http().post(`/api/store-requests/${big.id}/cancel`)).expect(201);

    // The owner sees the amount while asking, so they are told right away.
    await as(owner.token)(http().post("/api/store-requests"))
      .send({ kind: "item", from_location_id: bar2, to_location_id: bar1, items: [{ inventory_item_id: colaId, quantity: 99 }] })
      .expect(400);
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

describe("Item request: the giving store changes the amounts", () => {
  let fantaId: string;
  const ask = async (cola: number, fanta: number) => {
    const res = await as(keeperA.token)(http().post("/api/store-requests"))
      .send({
        kind: "item",
        from_location_id: bar2,
        to_location_id: bar1,
        items: [
          { inventory_item_id: colaId, quantity: cola },
          { inventory_item_id: fantaId, quantity: fanta },
        ],
      })
      .expect(201);
    return res.body.data.request as { id: string; items: { id: string }[]; can: { change_amounts: boolean } };
  };
  const approve = (token: string, id: string, items?: unknown) =>
    as(token)(http().post(`/api/store-requests/${id}/approve`)).send(items === undefined ? {} : { items });

  beforeAll(async () => {
    const res = await as(owner.token)(http().post("/api/inventory/store-add"))
      .send({ location_id: bar2, name: `Fanta ${randomUUID().slice(0, 4)}`, unit: "bottle", quantity: 4 })
      .expect(201);
    fantaId = res.body.data.item.id;
  });

  it("gives less of one and none of another; the owner's OK moves just that, at once", async () => {
    const [cola1, cola2, fanta2] = [await qtyAt(colaId, bar1), await qtyAt(colaId, bar2), await qtyAt(fantaId, bar2)];
    const r = await ask(10, 30);
    expect(r.can.change_amounts).toBe(false); // the asker
    const seen = await as(keeperB.token)(http().get(`/api/store-requests/${r.id}`)).expect(200);
    expect(seen.body.data.request.can.change_amounts).toBe(true);

    const items = [
      { id: r.items[0].id, quantity: 6 },
      { id: r.items[1].id, quantity: 0 },
    ];
    await approve(keeperA.token, r.id, items).expect(403);
    const ok = await approve(keeperB.token, r.id, items).expect(201);
    expect(ok.body.data.request.status).toBe("waiting_owner");
    expect(ok.body.data.request.items).toMatchObject([
      { quantity: 6, asked_quantity: 10 },
      { quantity: 0, asked_quantity: 30 },
    ]);
    expect(await qtyAt(colaId, bar2)).toBe(cola2); // nothing moves before the owner
    await approve(keeperB.token, r.id, items).expect(403); // and no change after the OK
    await approve(owner.token, r.id, items).expect(400); // an old screen: look again first

    const done = await approve(owner.token, r.id).expect(201);
    expect(done.body.data.request.status).toBe("done");
    expect(await qtyAt(colaId, bar1)).toBe(cola1 + 6);
    expect(await qtyAt(colaId, bar2)).toBe(cola2 - 6);
    expect(await qtyAt(fantaId, bar1)).toBe(0);
    expect(await qtyAt(fantaId, bar2)).toBe(fanta2);

    const [alert] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.user_id, keeperA.id), like(notifications.body, "%changed some amounts.")));
    expect(alert).toBeTruthy();
  });

  it("refuses wrong amounts and leaves the request as it was", async () => {
    const r = await ask(2, 1);
    const [cola, fanta] = r.items.map((i) => i.id);
    for (const items of [
      [{ id: cola, quantity: 999 }],
      [{ id: cola, quantity: -1 }],
      [{ id: cola, quantity: 1.5 }],
      [{ id: cola, quantity: null }],
      [{ id: cola, quantity: 0 }, { id: fanta, quantity: 0 }],
      [{ id: randomUUID(), quantity: 1 }],
      "all",
    ]) {
      await approve(keeperB.token, r.id, items).expect(400);
    }
    const same = await as(keeperB.token)(http().get(`/api/store-requests/${r.id}`)).expect(200);
    expect(same.body.data.request).toMatchObject({
      status: "waiting_store",
      items: [{ quantity: 2, asked_quantity: null }, { quantity: 1, asked_quantity: null }],
    });
    await as(keeperA.token)(http().post(`/api/store-requests/${r.id}/cancel`)).expect(201);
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
    expect(await qtyAt(colaId, bar1)).toBe(21); // 5 + 2 + 6 from Bar 2, 8 bought

    const lemonId = r.body.data.request.items[1].inventory_item_id;
    expect(lemonId).toBeTruthy();
    expect(await qtyAt(lemonId, bar1)).toBe(3);
    await as(keeperA.token)(http().post(`/api/store-requests/${id}/receive`)).expect(403);
  });

  it("history shows the storekeeper their requests", async () => {
    const res = await as(keeperA.token)(http().get("/api/store-requests?scope=all")).expect(200);
    const statuses = res.body.data.requests.map((r: { status: string }) => r.status).sort();
    expect(statuses).toEqual(["cancelled", "cancelled", "cancelled", "done", "done", "done", "received"]);
  });
});

// "F&B manager checks purchases" (platform admin → Businesses): after the
// purchaser buys, the F&B manager measures and checks, then the owner gives
// the final OK and the items go into the store at once.
describe("Purchase request with the F&B check", () => {
  let adminToken: string;
  let fbm: { id: string; token: string };
  let id: string;
  let mintName: string;
  let colaBefore: number;

  const setFbCheck = (on: unknown) =>
    http()
      .patch(`/api/platform/businesses/${A.businessId}`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ purchase_fb_check: on });
  const alertsTo = (userId: string, title: string) =>
    db
      .select()
      .from(notifications)
      .where(and(eq(notifications.user_id, userId), like(notifications.title, title)));

  beforeAll(async () => {
    const username = `sr-admin-${randomUUID().slice(0, 8)}`;
    await db.insert(users).values({
      name: "Admin",
      username,
      password_hash: await hash("admin-pass", 4),
      role: "super_admin",
      is_active: true,
    });
    adminToken = await adminSignIn(http, username, "admin-pass");
    fbm = await person("fb_manager");
    mintName = `Mint ${randomUUID().slice(0, 4)}`;
  });
  afterAll(async () => {
    await setFbCheck(false);
  });

  it("only the platform admin turns it on, and only with on or off", async () => {
    await as(owner.token)(http().patch(`/api/platform/businesses/${A.businessId}`))
      .send({ purchase_fb_check: true })
      .expect(403);
    await setFbCheck("yes").expect(400);
    const res = await setFbCheck(true).expect(200);
    expect(res.body.meta).toMatchObject({ purchase_fb_check: true });

    const sum = await as(owner.token)(http().get("/api/store-requests/summary")).expect(200);
    expect(sum.body.data.fb_check).toBe(true);
  });

  it("after Bought it goes to the F&B manager, not to the storekeeper", async () => {
    const res = await as(keeperB.token)(http().post("/api/store-requests"))
      .send({
        kind: "purchase",
        to_location_id: bar2,
        items: [
          { inventory_item_id: colaId, quantity: 10 },
          { name: mintName, unit: "bunch", quantity: 4 },
        ],
      })
      .expect(201);
    id = res.body.data.request.id;
    expect(res.body.data.request).toMatchObject({ status: "waiting_owner", fb_check: true });

    await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(201);
    const b = await as(buyer.token)(http().post(`/api/store-requests/${id}/bought`)).expect(201);
    expect(b.body.data.request.status).toBe("checking");

    expect(await alertsTo(fbm.id, `Bought: request #${b.body.data.request.number}%`)).toHaveLength(1);
    expect(await alertsTo(keeperB.id, `Bought: request #${b.body.data.request.number}%`)).toHaveLength(0);
  });

  it("only the F&B manager can check it: not the owner, the storekeeper or the purchaser", async () => {
    await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);
    await as(keeperB.token)(http().post(`/api/store-requests/${id}/receive`)).expect(403);
    await as(keeperB.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);
    await as(buyer.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);

    const todo = await as(fbm.token)(http().get("/api/store-requests?scope=todo")).expect(200);
    const mine = todo.body.data.requests.find((r: { id: string }) => r.id === id);
    expect(mine.can).toMatchObject({ approve: true, change_amounts: true, send_back: true });
    const sum = await as(fbm.token)(http().get("/api/store-requests/summary")).expect(200);
    expect(sum.body.data).toMatchObject({ to_check: 1, fb_check: true });
  });

  it("the F&B manager can send it back to the purchaser, who buys again", async () => {
    const back = await as(fbm.token)(http().post(`/api/store-requests/${id}/send-back`))
      .send({ note: "Only 9 cola came" })
      .expect(201);
    expect(back.body.data.request).toMatchObject({ status: "approved", back_note: "Only 9 cola came" });
    expect(await alertsTo(buyer.id, `Request #${back.body.data.request.number} was sent back to you%`)).toHaveLength(1);

    const again = await as(buyer.token)(http().post(`/api/store-requests/${id}/bought`)).expect(201);
    expect(again.body.data.request).toMatchObject({ status: "checking", back_note: null });
  });

  it("the F&B manager types what really came; the owner sees both amounts", async () => {
    const r = (await as(fbm.token)(http().get(`/api/store-requests/${id}`)).expect(200)).body.data.request;
    const [cola, mint] = r.items;
    await as(fbm.token)(http().post(`/api/store-requests/${id}/approve`))
      .send({ items: [{ id: cola.id, quantity: -1 }, { id: mint.id, quantity: 4 }] })
      .expect(400);

    const res = await as(fbm.token)(http().post(`/api/store-requests/${id}/approve`))
      .send({ items: [{ id: cola.id, quantity: 9 }, { id: mint.id, quantity: 4 }] })
      .expect(201);
    expect(res.body.data.request).toMatchObject({ status: "final_check", checked_by_name: "fb_manager" });
    expect(res.body.data.request.items.map((l: { quantity: number; asked_quantity: number | null }) => [l.quantity, l.asked_quantity])).toEqual([
      [9, 10],
      [4, null],
    ]);
    const [alert] = await alertsTo(owner.id, `F&B checked request #${res.body.data.request.number}%`);
    expect(alert?.body).toBe("F&B changed some amounts.");

    // Checked once: the F&B manager can't do it again, nothing is in the store yet.
    await as(fbm.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);
    colaBefore = await qtyAt(colaId, bar2);
  });

  it("the owner can send it back to the F&B manager to check again", async () => {
    const back = await as(owner.token)(http().post(`/api/store-requests/${id}/send-back`))
      .send({ note: "Count the cola again" })
      .expect(201);
    expect(back.body.data.request).toMatchObject({ status: "checking", back_note: "Count the cola again" });
    expect(await alertsTo(fbm.id, `Request #${back.body.data.request.number} was sent back to you%`)).toHaveLength(1);

    const ok = await as(fbm.token)(http().post(`/api/store-requests/${id}/approve`)).expect(201);
    expect(ok.body.data.request).toMatchObject({ status: "final_check", back_note: null });
    expect(ok.body.data.request.items[0]).toMatchObject({ quantity: 9, asked_quantity: 10 });
  });

  it("the owner's final OK puts what the F&B manager measured into the store at once", async () => {
    const res = await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(201);
    expect(res.body.data.request).toMatchObject({ status: "received", received_by_name: "owner" });
    expect(await qtyAt(colaId, bar2)).toBe(colaBefore + 9);
    const mintId = res.body.data.request.items[1].inventory_item_id;
    expect(mintId).toBeTruthy();
    expect(await qtyAt(mintId, bar2)).toBe(4);
    expect(await alertsTo(keeperB.id, `Request #${res.body.data.request.number} is done%`)).toHaveLength(1);

    await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);
    await as(keeperB.token)(http().post(`/api/store-requests/${id}/receive`)).expect(403);
  });

  it("the F&B manager's history shows what they checked", async () => {
    const res = await as(fbm.token)(http().get("/api/store-requests?scope=all")).expect(200);
    expect(res.body.data.requests.map((r: { id: string }) => r.id)).toEqual([id]);
  });

  it("turning it off changes new requests only; ones already sent keep the F&B check", async () => {
    const send = async () =>
      (
        await as(keeperB.token)(http().post("/api/store-requests"))
          .send({ kind: "purchase", to_location_id: bar2, items: [{ inventory_item_id: colaId, quantity: 2 }] })
          .expect(201)
      ).body.data.request.id as string;
    const before = await send();
    await setFbCheck(false).expect(200);
    const after = await send();

    for (const rid of [before, after]) await as(owner.token)(http().post(`/api/store-requests/${rid}/approve`)).expect(201);
    const b1 = await as(buyer.token)(http().post(`/api/store-requests/${before}/bought`)).expect(201);
    const b2 = await as(buyer.token)(http().post(`/api/store-requests/${after}/bought`)).expect(201);
    expect(b1.body.data.request).toMatchObject({ status: "checking", fb_check: true });
    expect(b2.body.data.request).toMatchObject({ status: "bought", fb_check: false });

    const sum = await as(owner.token)(http().get("/api/store-requests/summary")).expect(200);
    expect(sum.body.data.fb_check).toBe(false);
  });
});

describe("Purchase request with Workflow A (prices, one-by-one buying)", () => {
  let fbm: { id: string; token: string };
  let id: string;
  let number: number;
  let cola: string; // line ids
  let sugar: string;
  let mint: string;
  let colaBefore: number;

  const setA = (token: string, on: unknown) => as(token)(http().put("/api/store-requests/steps")).send({ workflow_a: on });
  const alertsTo = (userId: string, title: string) =>
    db
      .select()
      .from(notifications)
      .where(and(eq(notifications.user_id, userId), like(notifications.title, title)));
  const tick = (lineId: string, bought: boolean, token = buyer.token) =>
    as(token)(http().post(`/api/store-requests/${id}/tick`)).send({ line_id: lineId, bought });

  beforeAll(async () => {
    fbm = await person("fb_manager");
  });
  afterAll(async () => {
    await setA(owner.token, false);
  });

  it("only the owner turns it on, and only with on or off", async () => {
    await setA(keeperB.token, true).expect(403);
    await setA(buyer.token, true).expect(403);
    await setA(owner.token, "yes").expect(400);
    const res = await setA(owner.token, true).expect(200);
    expect(res.body.data).toMatchObject({ workflow_a: true, has_fb_manager: true, has_purchaser: true });
    const sum = await as(keeperB.token)(http().get("/api/store-requests/summary")).expect(200);
    expect(sum.body.data).toMatchObject({ workflow_a: true, fb_check: true });
  });

  it("the owner must type a price for every item; the system works out each line and the total", async () => {
    const res = await as(keeperB.token)(http().post("/api/store-requests"))
      .send({
        kind: "purchase",
        to_location_id: bar2,
        items: [
          { inventory_item_id: colaId, quantity: 10 },
          { name: `Sugar ${randomUUID().slice(0, 4)}`, unit: "kg", quantity: 5 },
          { name: `Mint ${randomUUID().slice(0, 4)}`, unit: "bunch", quantity: 4 },
        ],
      })
      .expect(201);
    const r = res.body.data.request;
    id = r.id;
    number = r.number;
    expect(r).toMatchObject({ status: "waiting_owner", flow_a: true, fb_check: true, money: null });
    [cola, sugar, mint] = r.items.map((l: { id: string }) => l.id);

    const ownerView = (await as(owner.token)(http().get(`/api/store-requests/${id}`)).expect(200)).body.data.request;
    expect(ownerView.can).toMatchObject({ approve: true, set_prices: true });

    // No prices, a missing price, or a wrong price: nothing changes.
    await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(400);
    await as(owner.token)(http().post(`/api/store-requests/${id}/approve`))
      .send({ prices: [{ id: cola, unit_price: 50 }, { id: sugar, unit_price: 120 }] })
      .expect(400);
    await as(owner.token)(http().post(`/api/store-requests/${id}/approve`))
      .send({ prices: [{ id: cola, unit_price: 50 }, { id: sugar, unit_price: -1 }, { id: mint, unit_price: 25 }] })
      .expect(400);

    const ok = await as(owner.token)(http().post(`/api/store-requests/${id}/approve`))
      .send({ prices: [{ id: cola, unit_price: 50 }, { id: sugar, unit_price: 120.5 }, { id: mint, unit_price: 25 }] })
      .expect(201);
    const a = ok.body.data.request;
    expect(a.status).toBe("approved");
    expect(a.items.map((l: { unit_price: number; line_total: number }) => [l.unit_price, l.line_total])).toEqual([
      [50, 500],
      [120.5, 602.5],
      [25, 100],
    ]);
    expect(a.money).toEqual({ total: 1202.5, spent: 0, left: 1202.5 });
    expect(await alertsTo(buyer.id, `The owner approved request #${number}. Buy the items for 1,202.50 birr.`)).toHaveLength(1);
  });

  it("the storekeeper and the F&B manager never see the money", async () => {
    for (const p of [keeperB, fbm]) {
      const r = (await as(p.token)(http().get(`/api/store-requests/${id}`)).expect(200)).body.data.request;
      expect(r.money).toBeNull();
      expect(r.items.every((l: { unit_price: unknown; line_total: unknown }) => l.unit_price === null && l.line_total === null)).toBe(true);
    }
    // Money is out: the storekeeper can't cancel it any more.
    await as(keeperB.token)(http().post(`/api/store-requests/${id}/cancel`)).expect(403);
  });

  it("the purchaser ticks items one by one; the system adds up spent and left", async () => {
    await as(buyer.token)(http().post(`/api/store-requests/${id}/bought`)).expect(400); // nothing ticked yet
    await tick(cola, true, keeperB.token).expect(403);
    await tick(randomUUID(), true).expect(400);

    await tick(cola, true).expect(201);
    await tick(mint, true).expect(201);
    await tick(sugar, true).expect(201);
    const r = (await tick(sugar, false).expect(201)).body.data.request;
    expect(r.items.map((l: { bought: boolean | null }) => l.bought)).toEqual([true, false, true]);
    expect(r.money).toEqual({ total: 1202.5, spent: 600, left: 602.5 });
  });

  it("Send to owner: the owner sees what was spent and what is still with the purchaser", async () => {
    const b = await as(buyer.token)(http().post(`/api/store-requests/${id}/bought`)).expect(201);
    expect(b.body.data.request.status).toBe("buy_check");
    const [alert] = await alertsTo(owner.id, `Bought: request #${number}. Spent 600 of 1,202.50 birr.%`);
    expect(alert?.body).toBe("602.50 birr is still with the purchaser.");
    // Not to the F&B manager yet, and no more ticks.
    expect(await alertsTo(fbm.id, `Bought: request #${number}%`)).toHaveLength(0);
    await tick(sugar, true).expect(403);
    await as(fbm.token)(http().post(`/api/store-requests/${id}/approve`)).expect(403);

    const todo = await as(owner.token)(http().get("/api/store-requests?scope=todo")).expect(200);
    const mine = todo.body.data.requests.find((r: { id: string }) => r.id === id);
    expect(mine.can).toMatchObject({ approve: true, send_back: true, set_prices: false });
  });

  it("the owner can send the buying back; the purchaser buys again", async () => {
    const back = await as(owner.token)(http().post(`/api/store-requests/${id}/send-back`))
      .send({ note: "Buy the sugar too" })
      .expect(201);
    expect(back.body.data.request).toMatchObject({ status: "approved", back_note: "Buy the sugar too" });
    expect(await alertsTo(buyer.id, `Request #${number} was sent back to you%`)).toHaveLength(1);
    await tick(sugar, true).expect(201);
    await tick(sugar, false).expect(201); // still could not find sugar
    await as(buyer.token)(http().post(`/api/store-requests/${id}/bought`)).expect(201);
  });

  it("owner OK → F&B measures only what was bought → owner's final OK puts it in the store", async () => {
    const ok = await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(201);
    expect(ok.body.data.request).toMatchObject({ status: "checking", buy_ok_by_name: "owner" });
    expect(await alertsTo(fbm.id, `Bought: request #${number} for %. Please check it.`)).toHaveLength(1);

    const f = (await as(fbm.token)(http().get(`/api/store-requests/${id}`)).expect(200)).body.data.request;
    expect(f.can).toMatchObject({ approve: true, change_amounts: true });
    // The F&B manager sends only the bought lines; one cola is missing.
    const checked = await as(fbm.token)(http().post(`/api/store-requests/${id}/approve`))
      .send({ items: [{ id: cola, quantity: 9 }, { id: mint, quantity: 4 }] })
      .expect(201);
    expect(checked.body.data.request.status).toBe("final_check");
    colaBefore = await qtyAt(colaId, bar2);

    // The money stays what the owner and purchaser agreed, even after F&B.
    const final = await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(201);
    const r = final.body.data.request;
    expect(r.status).toBe("received");
    expect(r.money).toEqual({ total: 1202.5, spent: 600, left: 602.5 });
    expect(await qtyAt(colaId, bar2)).toBe(colaBefore + 9);
    const [, sugarLine, mintLine] = r.items;
    expect(sugarLine.inventory_item_id).toBeNull(); // not bought: nothing added
    expect(await qtyAt(mintLine.inventory_item_id, bar2)).toBe(4);
  });

  it("turning it off changes new requests only", async () => {
    await setA(owner.token, false).expect(200);
    const res = await as(keeperB.token)(http().post("/api/store-requests"))
      .send({ kind: "purchase", to_location_id: bar2, items: [{ inventory_item_id: colaId, quantity: 2 }] })
      .expect(201);
    expect(res.body.data.request).toMatchObject({ flow_a: false, fb_check: false });
    const ok = await as(owner.token)(http().post(`/api/store-requests/${res.body.data.request.id}/approve`)).expect(201);
    expect(ok.body.data.request.status).toBe("approved");
  });
});

describe("Purchase request with No purchaser (the owner's OK puts the items in the store)", () => {
  const setMode = (token: string, mode: unknown) => as(token)(http().put("/api/store-requests/steps")).send({ mode });
  const alertsTo = (userId: string, title: string) =>
    db
      .select()
      .from(notifications)
      .where(and(eq(notifications.user_id, userId), like(notifications.title, title)));
  afterAll(async () => {
    await setMode(owner.token, "normal");
  });

  it("only the owner picks it, and only one of the three ways", async () => {
    await setMode(keeperB.token, "direct").expect(403);
    await setMode(owner.token, "fast").expect(400);
    // Picking it turns Workflow A off.
    await setMode(owner.token, "workflow_a").expect(200);
    const res = await setMode(owner.token, "direct").expect(200);
    expect(res.body.data).toMatchObject({ mode: "direct", direct: true, workflow_a: false });
    const sum = await as(keeperB.token)(http().get("/api/store-requests/summary")).expect(200);
    expect(sum.body.data).toMatchObject({ direct: true, workflow_a: false });
  });

  it("the owner approves and the items are in the asking store at once; no purchaser is asked", async () => {
    const before = await qtyAt(colaId, bar2);
    const sent = await as(keeperB.token)(http().post("/api/store-requests"))
      .send({
        kind: "purchase",
        to_location_id: bar2,
        items: [
          { inventory_item_id: colaId, quantity: 6 },
          { name: `Lemon ${randomUUID().slice(0, 4)}`, unit: "kg", quantity: 3 },
        ],
      })
      .expect(201);
    const r = sent.body.data.request;
    expect(r).toMatchObject({ status: "waiting_owner", direct: true, flow_a: false, fb_check: false });
    await as(keeperB.token)(http().post(`/api/store-requests/${r.id}/approve`)).expect(403);

    const ok = await as(owner.token)(http().post(`/api/store-requests/${r.id}/approve`)).expect(201);
    const done = ok.body.data.request;
    expect(done).toMatchObject({ status: "received", owner_ok_by_name: "owner", received_by_name: "owner" });
    expect(await qtyAt(colaId, bar2)).toBe(before + 6);
    expect(await qtyAt(done.items[1].inventory_item_id, bar2)).toBe(3);
    expect(await alertsTo(keeperB.id, `Request #${r.number} is done. The items are in %`)).toHaveLength(1);
    expect(await alertsTo(buyer.id, `%request #${r.number}%`)).toHaveLength(0);
    // A second tap does nothing.
    await as(owner.token)(http().post(`/api/store-requests/${r.id}/approve`)).expect(403);
    expect(await qtyAt(colaId, bar2)).toBe(before + 6);
  });

  it("the owner can still send it back; picking another way changes new requests only", async () => {
    const sent = await as(keeperB.token)(http().post("/api/store-requests"))
      .send({ kind: "purchase", to_location_id: bar2, items: [{ inventory_item_id: colaId, quantity: 1 }] })
      .expect(201);
    const id = sent.body.data.request.id;
    await as(owner.token)(http().post(`/api/store-requests/${id}/send-back`)).send({ note: "Not now" }).expect(201);
    await setMode(owner.token, "normal").expect(200);
    const again = await as(keeperB.token)(http().put(`/api/store-requests/${id}`))
      .send({ to_location_id: bar2, items: [{ inventory_item_id: colaId, quantity: 1 }] })
      .expect(200);
    // Sent again after the change: it follows the new way.
    expect(again.body.data.request.direct).toBe(false);
    const ok = await as(owner.token)(http().post(`/api/store-requests/${id}/approve`)).expect(201);
    expect(ok.body.data.request.status).toBe("approved");
  });
});

describe("Whisky by the bottle and by the shot", () => {
  it("sends the bottle size, so people can ask in bottles and shots; each step tells the people around it", async () => {
    const add = await as(owner.token)(http().post("/api/inventory/store-add"))
      .send({ location_id: bar2, name: `Whisky ${randomUUID().slice(0, 4)}`, unit: "shot", quantity: 100 })
      .expect(201);
    const whiskyId = add.body.data.item.id as string;
    await db.update(inventoryItems).set({ unit: "bottle", base_unit: "shot", pieces_per_unit: 40 }).where(eq(inventoryItems.id, whiskyId));

    const cat = await as(keeperA.token)(http().get("/api/store-requests/catalog")).expect(200);
    const item = cat.body.data.stores
      .find((s: { id: string }) => s.id === bar2)
      .items.find((i: { id: string }) => i.id === whiskyId);
    expect(item).toMatchObject({ unit: "shot", big_unit: "bottle", per_big: 40, quantity: null });

    // 1 bottle + 5 shots = 45 shots.
    const sent = await as(keeperA.token)(http().post("/api/store-requests"))
      .send({ kind: "item", from_location_id: bar2, to_location_id: bar1, items: [{ inventory_item_id: whiskyId, quantity: 45 }] })
      .expect(201);
    const r = sent.body.data.request;
    expect(r.items[0]).toMatchObject({ quantity: 45, unit: "shot", big_unit: "bottle", per_big: 40 });

    const asked = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.user_id, keeperB.id), like(notifications.title, `%#${r.number}:%asks for items%`)));
    expect(asked).toHaveLength(1);

    await as(keeperB.token)(http().post(`/api/store-requests/${r.id}/approve`)).expect(201);
    const toAsker = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.user_id, keeperA.id), like(notifications.title, `%said OK to request #${r.number}.%`)));
    expect(toAsker).toHaveLength(1);

    await as(owner.token)(http().post(`/api/store-requests/${r.id}/approve`)).expect(201);
    const toGiver = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.user_id, keeperB.id), like(notifications.title, `Item request #${r.number} is done. The items went from%`)));
    expect(toGiver).toHaveLength(1);
    expect(await qtyAt(whiskyId, bar2)).toBe(55);
  });

  it("tells the asker when someone else cancels", async () => {
    const sent = await as(keeperA.token)(http().post("/api/store-requests"))
      .send({ kind: "item", from_location_id: bar2, to_location_id: bar1, items: [{ inventory_item_id: colaId, quantity: 1 }] })
      .expect(201);
    const r = sent.body.data.request;
    await as(owner.token)(http().post(`/api/store-requests/${r.id}/cancel`)).expect(201);
    const told = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.user_id, keeperA.id), like(notifications.title, `Item request #${r.number} was cancelled`)));
    expect(told).toHaveLength(1);
  });
});
