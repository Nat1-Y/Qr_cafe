// Order tablets: the platform admin switches a business from printer to
// tablet; the owner makes tablet sections; a cook on a tablet sees only their
// sections' orders, taps Start and Ready; the till is told which sections not
// to print. Other businesses and other staff stay out.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { order_items as orderItems, orders, users } from "../src/db/tables";
import { eq } from "drizzle-orm";
import { resetRateLimits, startApp } from "./helpers/app";
import { adminSignIn } from "./helpers/admin";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
let admin: string;
let owner: string;
let ownerB: string;
let cookId: string;
let cook: string;
let waiter: string;
const http = () => request(app.getHttpServer());
const as = (token: string, f: BranchFixture) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", f.branchId).set("X-Device-Token", f.deviceToken);
const claims = (t: string) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());

async function person(f: BranchFixture, role: string, branch = true) {
  const username = `sc-${role}-${randomUUID().slice(0, 8)}`;
  const [u] = await db
    .insert(users)
    .values({
      business_id: f.businessId,
      branch_id: branch ? f.branchId : null,
      name: `Test ${role}`,
      username,
      password_hash: await hash("sc-pass-1234", 4),
      role,
      is_active: true,
    })
    .returning();
  return { id: u.id, username };
}

const signIn = async (f: BranchFixture, username: string) =>
  (await http().post("/api/auth/login").set("X-Device-Token", f.deviceToken).send({ username, password: "sc-pass-1234" }).expect(201)).body;

/** An order with a kitchen dish and a coffee. */
async function order(f: BranchFixture, number: number) {
  const id = randomUUID();
  await db.insert(orders).values({
    id,
    business_id: f.businessId,
    branch_id: f.branchId,
    order_number: number,
    table_number: 7,
    waiter_id: f.waiterId,
    status: "pending",
    payment_status: "pending",
    type: "cafe",
  });
  await db.insert(orderItems).values([
    { business_id: f.businessId, branch_id: f.branchId, order_id: id, menu_item_id: f.items.firfir, quantity: 2, subtotal: 300, main_category: "kitchen", note: "No onion" },
    { business_id: f.businessId, branch_id: f.branchId, order_id: id, menu_item_id: f.items.macchiato, quantity: 1, subtotal: 60, main_category: "barista" },
  ]);
  return id;
}

const mine = (tok: string, f = A) => as(tok, f)(http().get("/api/screens/mine")).expect(200).then((r) => r.body.data);

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch({ name: "Tablet Café A" });
  B = await seedBranch({ name: "Tablet Café B" });
  const tag = randomUUID().slice(0, 8);
  await db.insert(users).values({ name: "Admin", username: `sc-admin-${tag}`, password_hash: await hash("admin-pass", 4), role: "super_admin", is_active: true });
  admin = await adminSignIn(http, `sc-admin-${tag}`, "admin-pass");
  owner = (await signIn(A, (await person(A, "owner", false)).username)).token.access_token;
  ownerB = (await signIn(B, (await person(B, "owner", false)).username)).token.access_token;
  const c = await person(A, "kitchen_staff");
  cookId = c.id;
  cook = c.username;
  waiter = (await signIn(A, (await person(A, "cafe_waiter")).username)).token.access_token;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Order tablets", () => {
  it("is printer until the platform admin turns tablets on", async () => {
    const setup = await as(owner, A)(http().get("/api/screens/setup")).expect(200);
    expect(setup.body.data.mode).toBe("printer");
    expect(setup.body.data.staff.map((s: any) => s.id)).toEqual([cookId]);
    await as(owner, A)(http().put("/api/screens/setup")).send({ screens: [] }).expect(403);
    await as(owner, A)(http().get("/api/screens/mine")).expect(403);

    // Only the platform admin chooses.
    await as(owner, A)(http().put(`/api/platform/businesses/${A.businessId}/order-screen`)).send({ mode: "tablet" }).expect(403);
    await http().put(`/api/platform/businesses/${A.businessId}/order-screen`).set("Authorization", `Bearer ${admin}`).send({ mode: "x" }).expect(400);
    await http().put(`/api/platform/businesses/${randomUUID()}/order-screen`).set("Authorization", `Bearer ${admin}`).send({ mode: "tablet" }).expect(404);
    const on = await http().put(`/api/platform/businesses/${A.businessId}/order-screen`).set("Authorization", `Bearer ${admin}`).send({ mode: "tablet" }).expect(200);
    expect(on.body.data.mode).toBe("tablet");
  });

  it("the owner makes tablet sections; bad lists are refused", async () => {
    const put = (body: unknown) => as(owner, A)(http().put("/api/screens/setup")).send(body);
    await put({ screens: [{ name: "Kitchen", sections: [] }] }).expect(400);
    await put({ screens: [{ name: "Kitchen", sections: ["kitchen"], people: [randomUUID()] }] }).expect(400);
    // Staff can't change the tablets.
    await as(waiter, A)(http().put("/api/screens/setup")).send({ screens: [] }).expect(403);

    const saved = await put({ screens: [{ name: "Kitchen", sections: ["Kitchen"], people: [cookId] }, { name: "Bar", sections: ["barista"] }] }).expect(200);
    expect(saved.body.data.screens.map((s: any) => [s.name, s.sections, s.people])).toEqual([
      ["Kitchen", ["kitchen"], [cookId]],
      ["Bar", ["barista"], []],
    ]);

    // The till learns which sections not to print.
    const routing = await as(owner, A)(http().get("/api/settings/system/printer-routing").set("X-App-Client", "tauri-pos-app")).expect(200);
    // Slugs and the sections' names: the till matches what its items hold.
    expect(routing.body.data.tablet_departments).toEqual(["kitchen", "food", "barista", "drinks"]);
    // Business B is still on printers.
    const other = await as(ownerB, B)(http().get("/api/settings/system/printer-routing").set("X-App-Client", "tauri-pos-app")).expect(200);
    expect(other.body.data.tablet_departments).toEqual([]);
  });

  it("a cook on a tablet stays signed in there and lands on the tablet", async () => {
    const body = await signIn(A, cook);
    expect(body.user.screen).toBe(true);
    const c = claims(body.token.access_token);
    expect(c.screen).toBe(true);
    expect(c.device_id).toBeTruthy();
    expect(c.exp - c.iat).toBeGreaterThan(300 * 86400);
    cook = body.token.access_token;
    // A waiter is not a tablet person.
    expect(claims(waiter).screen).toBeUndefined();
  });

  it("shows the cook only the kitchen part, and moves it on with Start and Ready", async () => {
    const id = await order(A, 41);
    await order(B, 41); // another business: never seen here

    let data = await mine(cook);
    expect(data.screen.name).toBe("Kitchen");
    expect(data.orders).toHaveLength(1);
    expect(data.orders[0]).toMatchObject({ id, status: "new", table_number: 7 });
    expect(data.orders[0].items.map((i: any) => [i.name, i.quantity, i.note])).toEqual([["Firfir", 2, "No onion"]]);

    const tap = (status: string) => as(cook, A)(http().post(`/api/screens/orders/${id}`)).send({ status });
    await tap("eaten").expect(400);
    await tap("cooking").expect(201);
    data = await mine(cook);
    expect(data.orders[0].status).toBe("cooking");
    // The guest's tracker moved on.
    const [row] = await db.select({ meta: orders.meta }).from(orders).where(eq(orders.id, id));
    expect((row.meta as any).printed_at).toBeTruthy();

    await tap("ready").expect(201);
    data = await mine(cook);
    expect(data.orders[0].status).toBe("ready");

    // The Bar tablet has its own state: the coffee is still new there.
    const setup = await as(owner, A)(http().get("/api/screens/setup")).expect(200);
    const bar = setup.body.data.screens.find((s: any) => s.name === "Bar").id;
    const barView = await as(owner, A)(http().get(`/api/screens/mine?tablet=${bar}`)).expect(200);
    expect(barView.body.data.orders[0].status).toBe("new");
    expect(barView.body.data.orders[0].items.map((i: any) => i.name)).toEqual(["Macchiato"]);

    // More food after Ready: back to new, with the new dish marked.
    await db.insert(orderItems).values({ business_id: A.businessId, branch_id: A.branchId, order_id: id, menu_item_id: A.items.firfir, quantity: 1, subtotal: 150, main_category: "kitchen", created_at: new Date(Date.now() + 5000) });
    data = await mine(cook);
    expect(data.orders[0].status).toBe("new");
    expect(data.orders[0].items.map((i: any) => [i.added, i.done])).toEqual([[true, false], [false, true]]);

    // Ready, then Undo: only the last step goes back.
    await tap("ready").expect(201);
    expect((await mine(cook)).orders[0].status).toBe("ready");
    await tap("new").expect(201);
    data = await mine(cook);
    expect(data.orders[0].items.map((i: any) => [i.quantity, i.added, i.done])).toEqual([[1, true, false], [2, false, true]]);

    // A tap for another tablet is refused.
    await as(cook, A)(http().post(`/api/screens/orders/${id}`)).send({ status: "ready", screen_id: bar }).expect(403);
    // A tablet the owner picked on this device before: the cook still sees their own.
    const stale = await as(cook, A)(http().get(`/api/screens/mine?tablet=${bar}`)).expect(200);
    expect(stale.body.data.screen.name).toBe("Kitchen");
  });

  it("one more of the same dish, added by the waiter after Ready, comes back as new", async () => {
    const id = await order(A, 51);
    const one = async () => (await mine(cook)).orders.find((o: any) => o.id === id);
    await as(cook, A)(http().post(`/api/screens/orders/${id}`)).send({ status: "ready" }).expect(201);
    await as(owner, A)(http().post(`/api/orders/${id}/items`))
      .send({ items: [{ menu_item_id: A.items.firfir, quantity: 1, unit_price: 150, note: "No onion" }] })
      .expect(201);
    let o = await one();
    expect(o.status).toBe("new");
    expect(o.items.map((i: any) => [i.name, i.quantity, i.added, i.done])).toEqual([["Firfir", 1, true, false], ["Firfir", 2, false, true]]);
    // A late Ready that only saw the first two changes nothing for the new one.
    await as(cook, A)(http().post(`/api/screens/orders/${id}`)).send({ status: "ready", items: { [o.items[0].key]: 2 } }).expect(201);
    expect((await one()).status).toBe("new");

    // Printed on paper by a till with no internet: not asked for again.
    await as(cook, A)(http().post(`/api/screens/orders/${id}`)).send({ status: "ready" }).expect(201);
    await as(owner, A)(http().post(`/api/orders/${id}/items`))
      .send({ on_paper: true, items: [{ menu_item_id: A.items.firfir, quantity: 1, unit_price: 150, note: "No onion" }] })
      .expect(201);
    o = await one();
    expect(o.status).toBe("ready");
    expect(o.items.reduce((n: number, i: any) => n + i.quantity, 0)).toBe(4);
  });

  it("the waiter adds one more of the same dish before any tap: it comes with its own time", async () => {
    const id = await order(A, 52);
    // The order came 20 minutes ago (long after "hide after").
    const old = new Date(Date.now() - 20 * 60_000);
    await db.update(orderItems).set({ created_at: old }).where(eq(orderItems.order_id, id));
    const add = (more: object = {}) =>
      as(owner, A)(http().post(`/api/orders/${id}/items`))
        .send({ items: [{ menu_item_id: A.items.firfir, quantity: 1, unit_price: 150, note: "No onion" }], ...more })
        .expect(201);
    const lines = async () =>
      (await mine(cook)).orders
        .find((o: any) => o.id === id)
        .items.map((i: any) => [i.quantity, i.added, i.done, Date.now() - Date.parse(i.created_at) < 60_000]);
    await add();
    expect(await lines()).toEqual([[2, false, false, false], [1, true, false, true]]);
    // Printed on paper by the till: not new for the tablet.
    await add({ on_paper: true });
    expect((await lines()).filter((l: any) => l[3] && !l[2])).toEqual([[1, true, false, true]]);
  });

  it("till orders reach the tablet by sync; paper ones and held QR orders do not", async () => {
    const send = (more: object) => {
      const id = randomUUID();
      return as(owner, A)(http().post("/api/orders/sync").set("X-App-Client", "tauri-pos-app"))
        .send({
          orders: [{
            id, employee_id: A.waiterId, waiter_id: A.waiterId, table_number: 3, status: "pending", type: "cafe", total_amount: 150, created_at: new Date().toISOString(),
            items: [{ id: randomUUID(), menu_item_id: A.items.firfir, quantity: 1, unit_price: 150, subtotal: 150, main_category: "kitchen", note: "Hot" }],
            ...more,
          }],
          payments: [],
        })
        .expect(201)
        .then(() => id);
    };
    const live = await send({});
    const paper = await send({ on_paper: [{ menu_item_id: A.items.firfir, quantity: 1, note: "Hot" }] });
    const held = await order(A, 61);
    await db.update(orders).set({ source: "qr", meta: { awaiting_accept: true } }).where(eq(orders.id, held));
    let ids = (await mine(cook)).orders.map((o: any) => o.id);
    expect(ids).toContain(live);
    expect(ids).not.toContain(paper);
    expect(ids).not.toContain(held);

    await as(owner, A)(http().post(`/api/orders/${held}/accept`)).expect(201);
    ids = (await mine(cook)).orders.map((o: any) => o.id);
    expect(ids).toContain(held);

    // An order from before the tablet was set up stays off it.
    const old = await order(A, 62);
    await db.update(orders).set({ created_at: new Date(Date.now() - 3600_000) }).where(eq(orders.id, old));
    expect((await mine(cook)).orders.map((o: any) => o.id)).not.toContain(old);
  });

  it("keeps everyone else out", async () => {
    const id = await order(A, 42);
    // A waiter is on no tablet.
    const w = await mine(waiter);
    expect(w.screen).toBeNull();
    expect(w.orders).toEqual([]);
    await as(waiter, A)(http().post(`/api/screens/orders/${id}`)).send({ status: "ready" }).expect(403);
    // Business B (printers) has no tablets.
    await as(ownerB, B)(http().get("/api/screens/mine")).expect(403);
    // Cancelled orders leave the tablet.
    await db.update(orders).set({ status: "cancelled" }).where(eq(orders.id, id));
    expect((await mine(cook)).orders.some((o: any) => o.id === id)).toBe(false);
  });

  it("back to printers: the till prints everything again", async () => {
    await http().put(`/api/platform/businesses/${A.businessId}/order-screen`).set("Authorization", `Bearer ${admin}`).send({ mode: "printer" }).expect(200);
    const routing = await as(owner, A)(http().get("/api/settings/system/printer-routing").set("X-App-Client", "tauri-pos-app")).expect(200);
    expect(routing.body.data.tablet_departments).toEqual([]);
    // A Tablet person still gets the tablet page, never the dashboard (the
    // page then says they're on no tablet): see AuthController.signInFor.
    resetRateLimits(app);
    const [u] = await db.select({ username: users.username }).from(users).where(eq(users.id, cookId));
    const body = await signIn(A, u.username!);
    expect(body.user.screen).toBe(true);
  });
});
