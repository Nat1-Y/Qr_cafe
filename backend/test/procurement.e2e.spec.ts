// Buying (procurement), start to end:
// kitchen asks → manager sends back with a note → kitchen fixes and sends again
// → manager approves → buyer makes a buy order → (over the limit) owner approves
// → storekeeper counts goods in (part, with some refused) → store goes up
// → buyer writes the bill (checked against the goods) → finance pays part
// → storekeeper sends bad goods back → owner approves → store goes down,
// what we owe goes down. Plus: who may do what, and one branch can't see another.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { expenses, inventoryItems, inventoryStock, stockLocations, users } from "../src/db/tables";
import { abilitiesFor } from "../src/modules/procurement/procurement-roles";
import {
  docCode,
  openBills,
  orderNeedsApproval,
  statusAfterReceiving,
  toBaseUnits,
  totalsOf,
} from "../src/modules/procurement/procurement-math";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
const T: Record<string, string> = {};
let ownerB: string;
let mainStore: string;
let sugar: string;
let milk: string;
const http = () => request(app.getHttpServer());

const as = (token: string, f: BranchFixture = A) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", f.branchId).set("X-Device-Token", f.deviceToken);
const P = "/api/procurement";

async function person(f: BranchFixture, role: string, name: string, branch = true) {
  const username = `buy-${role}-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: f.businessId,
    branch_id: branch ? f.branchId : null,
    name,
    username,
    password_hash: await hash("buy-pass-1234", 4),
    role,
    is_active: true,
  });
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", f.deviceToken)
    .send({ username, password: "buy-pass-1234" })
    .expect(201);
  return res.body.token.access_token as string;
}

async function stockOf(itemId: string) {
  const [s] = await db
    .select()
    .from(inventoryStock)
    .where(and(eq(inventoryStock.inventory_item_id, itemId), eq(inventoryStock.location_id, mainStore)));
  return s?.quantity ?? 0;
}

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  B = await seedBranch();
  T.owner = await person(A, "owner", "Owner A", false);
  ownerB = await person(B, "owner", "Owner B", false);
  T.manager = await person(A, "admin", "Meron Manager");
  T.kitchen = await person(A, "kitchen_staff", "Kebede Kitchen");
  T.waiter = await person(A, "cafe_waiter", "Wube Waiter");
  T.buyer = await person(A, "buyer", "Bekele Buyer");
  T.store = await person(A, "storekeeper", "Selam Store");
  T.finance = await person(A, "finance", "Fikir Finance");

  const tenant = { business_id: A.businessId, branch_id: A.branchId };
  const [loc] = await db
    .insert(stockLocations)
    .values({ ...tenant, name: "Main store", slug: `main-${randomUUID().slice(0, 6)}`, is_default: true })
    .returning();
  mainStore = loc.id;
  // Sugar: counted in kg; a sack is 50 kg. Milk: counted in litres.
  const [s] = await db
    .insert(inventoryItems)
    .values({ ...tenant, name: "Sugar", unit: "sack", base_unit: "kg", pieces_per_unit: 50, min_quantity: 40 })
    .returning();
  const [m] = await db
    .insert(inventoryItems)
    .values({ ...tenant, name: "Milk", unit: "litre", base_unit: "litre", pieces_per_unit: 1, min_quantity: 0 })
    .returning();
  sugar = s.id;
  milk = m.id;
  await db.insert(inventoryStock).values({ ...tenant, inventory_item_id: sugar, location_id: mainStore, quantity: 10 });
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Buying helpers", () => {
  it("knows who does which step", () => {
    expect(abilitiesFor("owner")).toMatchObject({ ask: true, approve: true, buy: true, receive: true, pay: true });
    expect(abilitiesFor("kitchen_staff")).toEqual({ ask: true, approve: false, buy: false, receive: false, pay: false, seeAll: false });
    expect(abilitiesFor("buyer")).toMatchObject({ buy: true, receive: true, approve: false, pay: false, seeAll: true });
    expect(abilitiesFor("storekeeper")).toMatchObject({ receive: true, buy: false });
    expect(abilitiesFor("finance")).toMatchObject({ pay: true, buy: false, approve: false });
    expect(abilitiesFor(null).ask).toBe(false);
  });

  it("works out VAT, codes, units and steps", () => {
    expect(docCode("order", 7)).toBe("PO-0007");
    expect(totalsOf(115, { prices_include_vat: true, vat_percent: 15 })).toEqual({ subtotal: 100, vat: 15, total: 115 });
    expect(totalsOf(100, { prices_include_vat: false, vat_percent: 15 })).toEqual({ subtotal: 100, vat: 15, total: 115 });
    expect(totalsOf(100, { prices_include_vat: false, vat_percent: 0 })).toEqual({ subtotal: 100, vat: 0, total: 100 });
    expect(toBaseUnits(1.5, 50)).toBe(75);
    expect(orderNeedsApproval(6000, 5000, false)).toBe(true);
    expect(orderNeedsApproval(4000, 5000, false)).toBe(false);
    expect(orderNeedsApproval(10, 0, false)).toBe(true);
    expect(orderNeedsApproval(1e6, 0, true)).toBe(false);
    expect(statusAfterReceiving([{ quantity: 2, received: 1, rejected: 0 }])).toBe("partly_received");
    expect(statusAfterReceiving([{ quantity: 2, received: 1, rejected: 1 }])).toBe("received");
    const bills = openBills(
      [
        { id: "b", total: 100, invoice_date: "2026-12-02", due_date: null },
        { id: "a", total: 50, invoice_date: "2026-12-01", due_date: null },
      ],
      80,
    );
    expect(bills.map((b) => [b.id, b.paid, b.open])).toEqual([
      ["a", 50, 0],
      ["b", 30, 70],
    ]);
  });
});

describe("Buying, start to end", () => {
  let reqId: string;
  let supplierId: string;
  let orderId: string;
  let lines: any[];

  it("kitchen asks for items; it waits for approval", async () => {
    const me = (await as(T.kitchen)(http().get(`${P}/me`)).expect(200)).body.data;
    expect(me.abilities).toMatchObject({ ask: true, approve: false, buy: false });
    expect(me.owed).toBeNull();

    const items = (await as(T.kitchen)(http().get(`${P}/items`)).expect(200)).body.data;
    expect(items.find((i: any) => i.id === sugar)).toMatchObject({ in_stock: 10, min_quantity: 40, pieces_per_unit: 50 });
    const low = (await as(T.kitchen)(http().get(`${P}/items/low`)).expect(200)).body.data;
    // 2 × 40 − 10 = 70 kg → 2 sacks.
    expect(low[0]).toMatchObject({ inventory_item_id: sugar, quantity: 2, unit: "sack", pieces_per_unit: 50 });

    const res = await as(T.kitchen)(http().post(`${P}/requests`))
      .send({
        reason: "For the weekend",
        items: [
          { inventory_item_id: sugar, quantity: 2, unit: "sack", pieces_per_unit: 999 },
          { name: "Paper cups", quantity: 500, unit: "piece" },
        ],
      })
      .expect(201);
    const r = res.body.data.request;
    reqId = r.id;
    expect(r).toMatchObject({ code: "PR-0001", status: "waiting", rounds: 1, requested_by_name: "Kebede Kitchen" });
    // The sack size comes from the store, not from the screen.
    expect(r.items[0]).toMatchObject({ name: "Sugar", pieces_per_unit: 50 });
  });

  it("others can't see or decide it; the waiter sees only their own", async () => {
    const mine = (await as(T.waiter)(http().get(`${P}/requests?scope=all`)).expect(200)).body.data;
    expect(mine).toEqual([]);
    await as(T.waiter)(http().get(`${P}/requests/${reqId}`)).expect(404);
    await as(T.kitchen)(http().post(`${P}/requests/${reqId}/decide`)).send({ decision: "approve" }).expect(403);
    await as(T.buyer)(http().post(`${P}/requests/${reqId}/decide`)).send({ decision: "approve" }).expect(403);
    await as(ownerB, B)(http().get(`${P}/requests/${reqId}`)).expect(404);
  });

  it("manager sends it back with a note; kitchen fixes it and sends again; manager approves", async () => {
    const count = (await as(T.manager)(http().get(`${P}/me`)).expect(200)).body.data.tasks.to_approve;
    expect(count).toBe(1);
    // Sending back needs a note.
    await as(T.manager)(http().post(`${P}/requests/${reqId}/decide`)).send({ decision: "send_back" }).expect(400);
    const back = await as(T.manager)(http().post(`${P}/requests/${reqId}/decide`))
      .send({ decision: "send_back", note: "Paper cups: we have 300. Ask for 200." })
      .expect(201);
    expect(back.body.data.request).toMatchObject({ status: "sent_back", decision_note: "Paper cups: we have 300. Ask for 200." });
    // Can't decide again while it is with the kitchen.
    await as(T.manager)(http().post(`${P}/requests/${reqId}/decide`)).send({ decision: "approve" }).expect(409);

    const kitchenMe = (await as(T.kitchen)(http().get(`${P}/me`)).expect(200)).body.data;
    expect(kitchenMe.tasks.my_sent_back).toBe(1);

    const again = await as(T.kitchen)(http().post(`${P}/requests/${reqId}/edit`))
      .send({
        send: true,
        items: [
          { inventory_item_id: sugar, quantity: 2, unit: "sack" },
          { name: "Paper cups", quantity: 200, unit: "piece" },
        ],
      })
      .expect(201);
    expect(again.body.data.request).toMatchObject({ status: "waiting", rounds: 2 });

    const ok = await as(T.manager)(http().post(`${P}/requests/${reqId}/decide`)).send({ decision: "approve" }).expect(201);
    expect(ok.body.data.request).toMatchObject({ status: "approved", decided_by_name: "Meron Manager" });
    const steps = ok.body.data.events.map((e: any) => e.action);
    expect(steps).toEqual(["created", "sent", "sent_back", "edited", "sent_again", "approved"]);
    // Approved can't be changed by the kitchen any more.
    await as(T.kitchen)(http().post(`${P}/requests/${reqId}/edit`)).send({ reason: "x" }).expect(409);
  });

  it("a manager's own request is approved when sent", async () => {
    const res = await as(T.manager)(http().post(`${P}/requests`))
      .send({ items: [{ inventory_item_id: milk, quantity: 10 }] })
      .expect(201);
    expect(res.body.data.request.status).toBe("approved");
    await as(T.manager)(http().post(`${P}/requests/${res.body.data.request.id}/cancel`)).send({}).expect(201);
  });

  it("the buyer adds a supplier and makes a buy order from the request", async () => {
    await as(T.kitchen)(http().post(`${P}/suppliers`)).send({ name: "Abebe Trading" }).expect(403);
    const s = await as(T.buyer)(http().post(`${P}/suppliers`))
      .send({ name: "  Abebe   Trading ", phone: "0911", credit_days: 15, tin: "0012345" })
      .expect(201);
    supplierId = s.body.data.id;
    expect(s.body.data).toMatchObject({ name: "Abebe Trading", credit_days: 15, is_active: true });
    await as(T.buyer)(http().post(`${P}/suppliers`)).send({ name: "abebe trading" }).expect(409);

    // Owner rule: orders up to 1,000 ETB go through alone.
    await as(T.manager)(http().post(`${P}/settings`)).send({ approval_limit: 1000 }).expect(403);
    await as(T.owner)(http().post(`${P}/settings`)).send({ approval_limit: 1000 }).expect(201);

    const o = await as(T.buyer)(http().post(`${P}/orders`))
      .send({
        supplier_id: supplierId,
        request_ids: [reqId],
        location_id: mainStore,
        prices_include_vat: true,
        items: [
          { inventory_item_id: sugar, quantity: 2, unit: "sack", unit_price: 4750 },
          { name: "Paper cups", quantity: 200, unit: "piece", unit_price: 2 },
        ],
      })
      .expect(201);
    orderId = o.body.data.order.id;
    lines = o.body.data.items;
    // 9,500 + 400 = 9,900 > 1,000 → waits for approval.
    expect(o.body.data.order).toMatchObject({ code: "PO-0001", status: "waiting", total: 9900, supplier_name: "Abebe Trading" });
    expect(o.body.data.order.vat).toBeCloseTo(1291.3, 1);
    expect(o.body.data.requests[0].code).toBe("PR-0001");

    const r = (await as(T.kitchen)(http().get(`${P}/requests/${reqId}`)).expect(200)).body.data;
    expect(r.request.status).toBe("ordered");
    expect(r.order.code).toBe("PO-0001");

    // Not approved yet: the storekeeper can't receive.
    await as(T.store)(http().post(`${P}/orders/${orderId}/receive`))
      .send({ lines: [{ order_item_id: lines[0].id, accepted: 1 }] })
      .expect(409);
  });

  it("owner sends the order back, buyer fixes the price, owner approves", async () => {
    await as(T.owner)(http().post(`${P}/orders/${orderId}/decide`))
      .send({ decision: "send_back", note: "Sugar is 4,500 at the market. Ask again." })
      .expect(201);
    const fixed = await as(T.buyer)(http().post(`${P}/orders/${orderId}/edit`))
      .send({
        submit: true,
        items: [
          { inventory_item_id: sugar, quantity: 2, unit: "sack", unit_price: 4500 },
          { name: "Paper cups", quantity: 200, unit: "piece", unit_price: 2 },
        ],
      })
      .expect(201);
    expect(fixed.body.data.order).toMatchObject({ status: "waiting", total: 9400, rounds: 2 });
    lines = fixed.body.data.items;
    const ok = await as(T.owner)(http().post(`${P}/orders/${orderId}/decide`)).send({ decision: "approve" }).expect(201);
    expect(ok.body.data.order.status).toBe("approved");
    await as(T.buyer)(http().post(`${P}/orders/${orderId}/ordered`)).send({ note: "Called them" }).expect(201);
  });

  it("small orders go through by themselves", async () => {
    const o = await as(T.buyer)(http().post(`${P}/orders`))
      .send({ supplier_id: supplierId, items: [{ inventory_item_id: milk, quantity: 10, unit_price: 60 }] })
      .expect(201);
    expect(o.body.data.order.status).toBe("approved");
    await as(T.buyer)(http().post(`${P}/orders/${o.body.data.order.id}/cancel`)).send({}).expect(201);
  });

  it("storekeeper counts goods in: part comes, some refused; the store goes up", async () => {
    const sugarLine = lines.find((l: any) => l.name === "Sugar");
    const cupLine = lines.find((l: any) => l.name === "Paper cups");
    // Refusing needs a reason; more than ordered is refused.
    await as(T.store)(http().post(`${P}/orders/${orderId}/receive`))
      .send({ lines: [{ order_item_id: sugarLine.id, accepted: 1, rejected: 1 }] })
      .expect(400);
    await as(T.store)(http().post(`${P}/orders/${orderId}/receive`))
      .send({ lines: [{ order_item_id: sugarLine.id, accepted: 3 }] })
      .expect(400);
    await as(T.kitchen)(http().post(`${P}/orders/${orderId}/receive`))
      .send({ lines: [{ order_item_id: sugarLine.id, accepted: 1 }] })
      .expect(403);

    const first = await as(T.store)(http().post(`${P}/orders/${orderId}/receive`))
      .send({ lines: [{ order_item_id: sugarLine.id, accepted: 1, rejected: 1, reason: "Torn sack" }, { order_item_id: cupLine.id, accepted: 150 }] })
      .expect(201);
    expect(first.body.data.order.status).toBe("partly_received");
    expect(await stockOf(sugar)).toBe(10 + 50);
    expect(first.body.data.receipts[0]).toMatchObject({ code: "GR-0001", location_name: "Main store" });

    const second = await as(T.store)(http().post(`${P}/orders/${orderId}/receive`))
      .send({ lines: [{ order_item_id: cupLine.id, accepted: 50 }] })
      .expect(201);
    expect(second.body.data.order.status).toBe("received");
    // Goods worth: 1 sack × 4,500 + 200 cups × 2 = 4,900.
    expect(second.body.data.money).toEqual({ received_value: 4900, billed: 0, not_billed: 4900 });
  });

  it("buyer writes the bill; it is checked against the goods", async () => {
    const res = await as(T.buyer)(http().post(`${P}/orders/${orderId}/invoice`))
      .send({ total: 5000, supplier_invoice_no: "INV-77", invoice_date: "2026-12-01" })
      .expect(201);
    expect(res.body.data.invoices[0]).toMatchObject({ code: "BILL-0001", total: 5000, expected_total: 4900, due_date: "2026-12-16" });
    expect(res.body.data.events.find((e: any) => e.action === "invoiced").note).toContain("100 ETB more");

    const sup = (await as(T.buyer)(http().get(`${P}/suppliers/${supplierId}`)).expect(200)).body.data;
    expect(sup.balance).toEqual({ billed: 5000, paid: 0, returned: 0, owes: 5000 });
  });

  it("only finance (or the owner) pays; payment can't be more than owed; it goes into expenses", async () => {
    await as(T.buyer)(http().post(`${P}/payments`)).send({ supplier_id: supplierId, amount: 100 }).expect(403);
    await as(T.finance)(http().post(`${P}/payments`)).send({ supplier_id: supplierId, amount: 6000 }).expect(400);
    const p = await as(T.finance)(http().post(`${P}/payments`))
      .send({ supplier_id: supplierId, amount: 3000.5, method: "bank", reference: "CBE 123" })
      .expect(201);
    expect(p.body.data).toMatchObject({ code: "PAY-0001", amount: 3000.5, method: "bank", in_expenses: true });
    const [e] = await db.select().from(expenses).where(eq(expenses.branch_id, A.branchId));
    expect(e).toMatchObject({ category: "supplies", amount: 3000, amount_cents: 50, payment_method: "bank" });

    const bills = (await as(T.finance)(http().get(`${P}/invoices?open=1`)).expect(200)).body.data;
    expect(bills[0]).toMatchObject({ paid: 3000.5, open: 1999.5 });
  });

  it("bad goods go back: storekeeper starts, owner approves; store and what we owe go down", async () => {
    const cupLine = lines.find((l: any) => l.name === "Paper cups");
    const sugarLine = lines.find((l: any) => l.name === "Sugar");
    await as(T.store)(http().post(`${P}/orders/${orderId}/returns`))
      .send({ lines: [{ order_item_id: sugarLine.id, quantity: 1 }] })
      .expect(400); // no reason
    await as(T.store)(http().post(`${P}/orders/${orderId}/returns`))
      .send({ reason: "Wet", lines: [{ order_item_id: sugarLine.id, quantity: 2 }] })
      .expect(400); // only 1 came
    const r = await as(T.store)(http().post(`${P}/orders/${orderId}/returns`))
      .send({ reason: "Wet sugar", lines: [{ order_item_id: sugarLine.id, quantity: 0.5 }, { order_item_id: cupLine.id, quantity: 0 }] })
      .expect(201);
    const retId = r.body.data.return.id;
    expect(r.body.data.return).toMatchObject({ code: "RET-0001", status: "waiting", total: 2250 });
    expect(await stockOf(sugar)).toBe(60);

    await as(T.owner)(http().post(`${P}/returns/${retId}/decide`)).send({ decision: "send_back", note: "Send the whole sack back" }).expect(201);
    await as(T.store)(http().post(`${P}/returns/${retId}/edit`))
      .send({ reason: "Wet sugar", lines: [{ order_item_id: sugarLine.id, quantity: 1 }] })
      .expect(201);
    const ok = await as(T.owner)(http().post(`${P}/returns/${retId}/decide`)).send({ decision: "approve" }).expect(201);
    expect(ok.body.data.return).toMatchObject({ status: "approved", total: 4500, rounds: 2 });
    expect(await stockOf(sugar)).toBe(10);

    const sup = (await as(T.finance)(http().get(`${P}/suppliers/${supplierId}`)).expect(200)).body.data;
    // 5,000 billed − 3,000.50 paid − 4,500 returned = −2,500.50: the supplier owes us.
    expect(sup.balance.owes).toBeCloseTo(-2500.5, 2);
    expect(sup.statement.map((l: any) => l.kind)).toEqual(["return", "payment", "bill"]);
    await as(T.finance)(http().post(`${P}/payments`)).send({ supplier_id: supplierId, amount: 1 }).expect(400);
  });

  it("history and reports show every step", async () => {
    const h = (await as(T.owner)(http().get(`${P}/history`)).expect(200)).body.data;
    expect(h.events.length).toBeGreaterThan(15);
    expect(h.events.some((e: any) => e.code === "PO-0001" && e.action === "received")).toBe(true);

    const rep = (await as(T.owner)(http().get(`${P}/reports?from=2026-01-01`)).expect(200)).body.data;
    expect(rep.suppliers[0]).toMatchObject({ name: "Abebe Trading", received: 4900, billed: 5000, paid: 3000.5 });
    expect(rep.items.find((i: any) => i.name === "Sugar")).toMatchObject({ qty: 1, spent: 4500, last_price: 4500 });

    await as(T.kitchen)(http().get(`${P}/suppliers`)).expect(403);
    await as(T.kitchen)(http().get(`${P}/orders`)).expect(403);
    const other = (await as(ownerB, B)(http().get(`${P}/suppliers`)).expect(200)).body.data;
    expect(other).toEqual([]);
  });
});
