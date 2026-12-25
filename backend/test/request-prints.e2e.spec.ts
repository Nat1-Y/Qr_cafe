// Request printing: the owner picks a till's printer; new requests wait there
// as papers, the till takes them, prints them and says so. Print buttons work
// for what a person may see, and prices are never on a paper.
import request from "supertest";
import { createHash, randomBytes, randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { branchDevices, requestPrints, users } from "../src/db/tables";
import { startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
type Person = { id: string; token: string };
const http = () => request(app.getHttpServer());
const as = (p: Person) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${p.token}`).set("X-Branch-Id", A.branchId).set("X-Device-Token", A.deviceToken);
/** The till app: a device token and nobody signed in. */
const till = (r: request.Test, token = A.deviceToken) => r.set("X-Device-Token", token);

async function person(role: string, branch = true): Promise<Person> {
  const username = `rp-${role}-${randomUUID().slice(0, 8)}`;
  const [row] = await db
    .insert(users)
    .values({
      business_id: A.businessId,
      branch_id: branch ? A.branchId : null,
      name: role,
      username,
      password_hash: await hash("rp-pass-1234", 4),
      role,
      is_active: true,
    })
    .returning({ id: users.id });
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", A.deviceToken)
    .send({ username, password: "rp-pass-1234" })
    .expect(201);
  return { id: row.id, token: res.body.data?.token?.access_token ?? res.body.token.access_token };
}

let owner: Person;
let keeper1: Person;
let keeper2: Person;
let waiter: Person;
let bar1: string;
let bar2: string;
let cola: string;
let tillId: string;

/** Item requests have a printer per store; Bar 2 is the one that gives here. */
const pick = (kind: string, printer: string | null, device_id = tillId, store_id = bar2) =>
  as(owner)(http().put("/api/request-prints/setup")).send({ kind, device_id, printer, store_id });
const take = async (token?: string) =>
  (await till(http().post("/api/request-prints/till/take"), token).expect(201)).body.data.papers as {
    id: string;
    printer: string;
    paper: any;
  }[];
const done = (id: string, body: object = { ok: true }) => till(http().post(`/api/request-prints/till/${id}`)).send(body).expect(201);
const ask = async (kind: "item" | "purchase", quantity = 3) =>
  (
    await as(keeper1)(http().post("/api/store-requests"))
      .send({
        kind,
        to_location_id: bar1,
        ...(kind === "item" ? { from_location_id: bar2 } : {}),
        note: "Please hurry",
        items: [{ inventory_item_id: cola, quantity }],
      })
      .expect(201)
  ).body.data.request;

beforeAll(async () => {
  ({ app } = await startApp());
  A = await seedBranch();
  B = await seedBranch();
  owner = await person("owner", false);
  keeper1 = await person("storekeeper");
  keeper2 = await person("storekeeper");
  waiter = await person("cafe_waiter");
  const add = async (name: string) =>
    (await as(owner)(http().post("/api/stock-locations")).send({ name }).expect(201)).body.data.location.id as string;
  bar1 = await add("Bar 1");
  bar2 = await add("Bar 2");
  await as(owner)(http().put(`/api/users/${keeper1.id}/stores`)).send({ store_location_ids: [bar1] }).expect(200);
  await as(owner)(http().put(`/api/users/${keeper2.id}/stores`)).send({ store_location_ids: [bar2] }).expect(200);
  cola = (
    await as(owner)(http().post("/api/inventory/store-add"))
      .send({ location_id: bar2, name: "Cola", unit: "bottle", quantity: 20 })
      .expect(201)
  ).body.data.item.id;
  const [d] = await db.select({ id: branchDevices.id }).from(branchDevices).where(eq(branchDevices.branch_id, A.branchId));
  tillId = d.id;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Request printing", () => {
  it("no printer picked: nothing prints by itself, and Print gives the paper back", async () => {
    const r = await ask("item");
    expect(await take()).toEqual([]);
    const res = await as(keeper1)(http().post("/api/request-prints")).send({ request_ids: [r.id] }).expect(201);
    expect(res.body.data.sent).toBe(false);
    expect(res.body.data.paper).toMatchObject({ title: "Item request", parts: [{ number: r.number, note: "Please hurry" }] });
  });

  it("only the owner picks, and only from printers a till of this branch has", async () => {
    await till(http().put("/api/request-prints/till/printers")).send({ printers: ["Kitchen", "Store", "Store", ""] }).expect(200);
    await till(http().put("/api/request-prints/till/printers"), B.deviceToken).send({ printers: ["Other café"] }).expect(200);

    const setup = (await as(owner)(http().get("/api/request-prints/setup")).expect(200)).body.data;
    expect(setup.tills).toEqual([expect.objectContaining({ id: tillId, printers: ["Kitchen", "Store"] })]);

    for (const p of [keeper1, waiter]) {
      await as(p)(http().get("/api/request-prints/setup")).expect(403);
      await as(p)(http().put("/api/request-prints/setup")).send({ kind: "item", device_id: tillId, printer: "Store" }).expect(403);
    }
    await till(http().get("/api/request-prints/setup")).expect(403);
    await pick("item", "No such printer").expect(404);
    const [other] = await db.select({ id: branchDevices.id }).from(branchDevices).where(eq(branchDevices.branch_id, B.branchId));
    await pick("item", "Other café", other.id).expect(404);
  });

  it("a new request comes out once on its own printer", async () => {
    await pick("item", "Store").expect(200);
    await pick("purchase", "Kitchen").expect(200);
    const item = await ask("item", 4);
    const buy = await ask("purchase", 6);

    // Another branch's till gets nothing.
    expect(await take(B.deviceToken)).toEqual([]);
    // Two windows of the till at the same time: each paper goes to one of them.
    const papers = (await Promise.all([take(), take()])).flat();
    expect(papers).toHaveLength(2);
    const p = papers.find((x) => x.printer === "Store")!;
    expect(p.paper).toMatchObject({
      title: "Item request",
      parts: [
        {
          number: item.number,
          info: [
            { label: "From store", value: "Bar 2" },
            { label: "To store", value: "Bar 1" },
            { label: "Asked by", value: "storekeeper" },
          ],
          items: [{ name: "Cola", quantity: 4, unit: "bottle" }],
        },
      ],
    });
    expect(papers.find((x) => x.printer === "Kitchen")!.paper.parts[0].number).toBe(buy.number);
    for (const x of papers) await done(x.id);
    expect(await take()).toEqual([]);
  });

  it("each store has its own printer for item requests", async () => {
    await pick("item", "Kitchen", tillId, bar1).expect(200);
    const setup = (await as(owner)(http().get("/api/request-prints/setup")).expect(200)).body.data;
    const printerOf = (id: string) => setup.stores.find((s: { id: string }) => s.id === id)?.pick?.printer;
    expect([printerOf(bar1), printerOf(bar2)]).toEqual(["Kitchen", "Store"]);
    await pick("item", "Kitchen", tillId, randomUUID()).expect(404);

    await as(owner)(http().post("/api/inventory/store-add"))
      .send({ location_id: bar1, name: "Water", unit: "bottle", quantity: 20 })
      .expect(201)
      .then(async (res) => {
        const line = { inventory_item_id: res.body.data.item.id, quantity: 1 };
        const send = { kind: "item", from_location_id: bar1, to_location_id: bar2, items: [line] };
        const r = (await as(keeper2)(http().post("/api/store-requests")).send(send).expect(201)).body.data.request;
        // By itself, and again when someone taps Print.
        await as(keeper2)(http().post("/api/request-prints")).send({ request_ids: [r.id] }).expect(201);
      });
    await ask("item"); // Bar 2 gives
    const papers = await take();
    expect(papers.map((p) => [p.paper.parts[0].info[0].value, p.printer])).toEqual([
      ["Bar 1", "Kitchen"],
      ["Bar 1", "Kitchen"],
      ["Bar 2", "Store"],
    ]);
    for (const p of papers) await done(p.id);

    // Off for one store only.
    await pick("item", null, tillId, bar1).expect(200);
    await as(owner)(http().post("/api/request-prints/test")).send({ kind: "item", store_id: bar1 }).expect(400);
    await as(owner)(http().post("/api/request-prints/test")).send({ kind: "item", store_id: bar2 }).expect(201);
    const [p] = await take();
    expect(p.printer).toBe("Store");
    await done(p.id);
  });

  it("a failed print comes again, a lost one too, and an old one does not", async () => {
    await ask("item");
    const [p] = await take();
    await done(p.id, { ok: false, error: "no paper" });
    expect(await take()).toEqual([]); // a little rest first
    const later = (values: object) => db.update(requestPrints).set(values).where(eq(requestPrints.id, p.id));
    await later({ next_try_at: sql`now()` });
    expect((await take()).map((x) => x.id)).toEqual([p.id]);
    // The till went off in the middle.
    await later({ taken_at: sql`now() - interval '10 minutes'` });
    expect((await take()).map((x) => x.id)).toEqual([p.id]);
    await done(p.id, { ok: false });
    await later({ next_try_at: sql`now()`, created_at: sql`now() - interval '2 days'` });
    expect(await take()).toEqual([]);
  });

  it("a fixed request prints again and says so", async () => {
    const r = await ask("purchase");
    const [first] = await take();
    await done(first.id);
    await as(owner)(http().post(`/api/store-requests/${r.id}/send-back`)).send({ note: "Less" }).expect(201);
    await as(keeper1)(http().put(`/api/store-requests/${r.id}`))
      .send({ to_location_id: bar1, items: [{ inventory_item_id: cola, quantity: 1 }] })
      .expect(200);
    const [again] = await take();
    expect(again.paper.parts[0].info).toContainEqual({ label: "Now", value: "Fixed and sent again" });
    await done(again.id);
  });

  it("history prints as one list; other people's requests are left out", async () => {
    await pick("lists", "Store").expect(200);
    const mine = (await as(keeper1)(http().get("/api/store-requests?scope=all")).expect(200)).body.data.requests;
    const ids = mine.map((r: { id: string }) => r.id);
    const res = await as(keeper1)(http().post("/api/request-prints")).send({ request_ids: ids, list: true }).expect(201);
    expect(res.body.data).toMatchObject({ sent: true, paper: null });
    const [p] = await take();
    expect(p.paper.title).toBe("Requests");
    expect(p.paper.parts).toHaveLength(ids.length);
    await done(p.id);
    await as(waiter)(http().post("/api/request-prints")).send({ request_ids: ids }).expect(404);
    await as(owner)(http().post("/api/request-prints")).send({ request_ids: [] }).expect(400);
  });

  it("a store's items print only for people who see that store", async () => {
    await as(keeper2)(http().post("/api/request-prints")).send({ store_id: bar2 }).expect(201);
    const [p] = await take();
    expect(p.paper).toMatchObject({ title: "Items in store", parts: [{ items: [{ name: "Cola", quantity: 20 }] }] });
    await done(p.id);
    await as(keeper1)(http().post("/api/request-prints")).send({ store_id: bar2 }).expect(403);
    await as(waiter)(http().post("/api/request-prints")).send({ store_id: bar2 }).expect(403);
    await as(owner)(http().post("/api/request-prints")).send({ store_id: "nope" }).expect(404);
  });

  it("no prices and no other store's amounts on any paper", async () => {
    await as(owner)(http().put("/api/store-requests/steps")).send({ mode: "workflow_a" }).expect(200);
    const r = await ask("purchase", 2);
    await as(owner)(http().post(`/api/store-requests/${r.id}/approve`))
      .send({ prices: [{ id: r.items[0].id, unit_price: 777 }] })
      .expect(201);
    await as(owner)(http().post("/api/request-prints")).send({ request_ids: [r.id] }).expect(201);
    const all = JSON.stringify(await db.select({ paper: requestPrints.paper }).from(requestPrints));
    expect(all).not.toMatch(/777|1554|price|in_store/);
  });

  it("the test paper and turning a printer off", async () => {
    for (const x of await take()) await done(x.id);
    await as(owner)(http().post("/api/request-prints/test")).send({ kind: "item", store_id: bar2 }).expect(201);
    expect((await take())[0].paper.title).toBe("Test paper");
    await pick("item", null).expect(200);
    await as(owner)(http().post("/api/request-prints/test")).send({ kind: "item", store_id: bar2 }).expect(400);
    await ask("item");
    expect(await take()).toEqual([]);
  });

  it("items sold: only the owner, on the picked printer, totals added up from the rows", async () => {
    for (const x of await take()) await done(x.id);
    const sold = {
      period: "Today · 25/12/2026",
      filter: "Bar1",
      sections: [
        { section: "Bar1", rows: [{ item: "Beer", qty: 2, money: 240 }, { item: "Cola", qty: 1, money: 60.5 }, { item: "", qty: 5, money: 5 }], qty: 99, money: 99 },
        { section: "Empty", rows: [] },
      ],
      qty: 99,
      money: 99,
      orders: 2,
    };
    const print = (p: Person, body: object) => as(p)(http().post("/api/request-prints/sold")).send(body);
    await print(keeper1, { sold }).expect(403);
    await print(waiter, { sold }).expect(403);
    await till(http().post("/api/request-prints/sold")).send({ sold }).expect(403);
    await print(owner, { sold: { sections: "x" } }).expect(400);
    await print(owner, {}).expect(400);

    // No printer picked: the paper comes back for the print window.
    const back = (await print(owner, { sold }).expect(201)).body.data;
    expect(back.sent).toBe(false);
    expect(back.paper.sold).toMatchObject({ qty: 3, money: 300.5, orders: 2, filter: "Bar1" });
    expect(back.paper.sold.sections).toHaveLength(1);

    await pick("sold", "Kitchen").expect(200);
    expect((await print(owner, { sold }).expect(201)).body.data).toMatchObject({ sent: true, paper: null });
    const [p] = await take();
    expect(p.printer).toBe("Kitchen");
    expect(p.paper.sold.sections[0].rows).toEqual([{ item: "Beer", qty: 2, money: 240 }, { item: "Cola", qty: 1, money: 60.5 }]);
    await done(p.id);
  });

  it("a phone set up for the branch can't take papers of the till", async () => {
    const token = randomBytes(32).toString("hex");
    await db.insert(branchDevices).values({
      business_id: A.businessId,
      branch_id: A.branchId,
      name: "Phone",
      kind: "web",
      status: "active",
      token_hash: createHash("sha256").update(token).digest("hex"),
    });
    await till(http().post("/api/request-prints/till/take"), token).expect(401);
  });
});
