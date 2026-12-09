import { randomUUID } from "crypto";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { io, Socket } from "socket.io-client";
import { db, pool } from "../src/db/drizzle";
import { orders, order_items, order_item_additions, payments, paymentIntents, diningTables, customerSessions } from "../src/db/tables";
import { hashToken } from "../src/common/qr/qr-token";
import { InventoryService } from "../src/modules/inventory/inventory.service";
import { QR_SETTING_KEYS } from "../src/common/qr/qr-settings";
import { generateQrToken } from "../src/common/qr/qr-token";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch, setBranchSetting } from "./helpers/fixtures";
import { guest } from "./helpers/guest";

let app: INestApplication;
let url: string;
let A: BranchFixture;
let B: BranchFixture;
let g: ReturnType<typeof guest>;

const http = () => request(app.getHttpServer());
const ORIGIN = "http://localhost:3000";

async function startSession(cafeToken: string): Promise<string> {
  const res = await http().get(`/api/public/c/${cafeToken}`).expect(200);
  return res.body.data.session.token as string;
}

/**
 * Start paying for an order from the café's table 7 (unless the body picks
 * another table). Guests always pay first: every check on what they order
 * happens here, before any money moves.
 */
function checkout(f: BranchFixture, session: string, body: Record<string, unknown>) {
  return g.checkout(f, session, body);
}

/** Checkout → pay → back: the placed order, as the guest sees it. */
async function placePaidOrder(f: BranchFixture, session: string, body: Record<string, unknown>) {
  return (await g.placePaidOrder(f, session, body)).order;
}

async function sessionId(token: string): Promise<string> {
  const [row] = await db.select({ id: customerSessions.id }).from(customerSessions).where(eq(customerSessions.token_hash, hashToken(token)));
  return row.id;
}

function once<T>(socket: Socket, event: string, ms = 5000): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
    socket.once(event, (payload: T) => {
      clearTimeout(t);
      resolve(payload);
    });
  });
}

function connected(socket: Socket): Promise<void> {
  return new Promise((resolve, reject) => {
    socket.once("connect", () => resolve());
    socket.once("connect_error", reject);
  });
}

beforeAll(async () => {
  ({ app, url } = await startApp());
  g = guest(app);
  A = await seedBranch({ name: "Café A" });
  B = await seedBranch({ businessId: A.businessId, name: "Café B" });
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

beforeEach(() => resetRateLimits(app));
afterEach(() => jest.restoreAllMocks());

describe("café QR code → tenant", () => {
  it("resolves the café's own branch, lists its tables, and ignores tenant headers and staff tokens", async () => {
    const res = await http()
      .get(`/api/public/c/${A.cafeToken}`)
      .set("X-Branch-Id", B.branchId)
      .set("X-Business-Id", B.businessId)
      .set("Authorization", "Bearer not-a-real-jwt")
      .set("X-Device-Token", B.deviceToken)
      .expect(200);
    expect(res.body.data.cafe.name).toBe("Café A");
    // Only tables guests can pick; table 8 is switched off.
    expect(res.body.data.tables).toEqual([{ id: A.tableId, number: 7, label: "Terrace 7" }]);
    expect(res.body.data.ordering).toMatchObject({ open: true, reason: null });
    expect(res.body.data.session.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it("serves server-renderable welcome info without starting a session", async () => {
    const res = await http().get(`/api/public/c/${A.cafeToken}/info`).expect(200);
    expect(res.body.data).toMatchObject({ cafe: { name: "Café A" }, tables: [{ number: 7 }], ordering: { open: true } });
    expect(res.body.data.session).toBeUndefined();
    expect(res.headers["cache-control"]).toMatch(/max-age=30/);
    await http().get(`/api/public/c/${generateQrToken()}/info`).expect(404);
  });

  it("returns a friendly 404 for unknown or malformed codes", async () => {
    const res = await http().get(`/api/public/c/${generateQrToken()}`).expect(404);
    expect(res.body.message).toMatch(/QR code isn't working/);
    await http().get(`/api/public/c/short`).expect(404);
    // A table's old card token is not a café code.
    await http().get(`/api/public/c/${A.tableToken}`).expect(404);
  });

  it("an old per-table card leads to its café with the table picked", async () => {
    const res = await http().get(`/api/public/t/${A.tableToken}/cafe`).expect(200);
    expect(res.body.data).toEqual({ cafe_token: A.cafeToken, table_id: A.tableId });
    await http().get(`/api/public/t/${generateQrToken()}/cafe`).expect(404);
  });

  it("a new café code kills the old one — and old table cards — immediately", async () => {
    const f = await seedBranch({ businessId: A.businessId });
    await http().get(`/api/public/c/${f.cafeToken}`).expect(200);
    const res = await http().post("/api/settings/qr/new-code").set("X-Device-Token", f.deviceToken).expect(201);
    const fresh = res.body.data.cafe_qr.token as string;
    expect(fresh).not.toBe(f.cafeToken);
    await http().get(`/api/public/c/${f.cafeToken}`).expect(404);
    await http().get(`/api/public/t/${f.tableToken}/cafe`).expect(404);
    await http().get(`/api/public/c/${fresh}`).expect(200);
  });

  it("resumes the same session on reload, across tables, but never across cafés", async () => {
    const s = await startSession(A.cafeToken);
    const again = await http().get(`/api/public/c/${A.cafeToken}`).set("X-Customer-Session", s).expect(200);
    expect(again.body.data.session.token).toBe(s);
    const other = await http().get(`/api/public/c/${B.cafeToken}`).set("X-Customer-Session", s).expect(200);
    expect(other.body.data.session.token).not.toBe(s);
  });

  it("only takes orders for this café's tables that guests can pick", async () => {
    const s = await startSession(A.cafeToken);
    const item = [{ menu_item_id: A.items.tea, quantity: 1 }];
    for (const table_id of [A.offTableId, B.tableId, "not-a-table", undefined]) {
      const res = await checkout(A, s, { items: item, table_id });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("table_unavailable");
    }
    expect(await db.select().from(orders).where(eq(orders.customer_session_id, await sessionId(s)))).toHaveLength(0);
    // Nothing to pay for either.
    expect(await db.select().from(paymentIntents).where(eq(paymentIntents.customer_session_id, await sessionId(s)))).toHaveLength(0);
  });

  it("remembers the table the guest ordered from, and lets them switch", async () => {
    const f = await seedBranch({ businessId: A.businessId });
    await db.update(diningTables).set({ qr_enabled: true }).where(eq(diningTables.id, f.offTableId));
    const s = await startSession(f.cafeToken);
    const first = await placePaidOrder(f, s, { items: [{ menu_item_id: f.items.tea, quantity: 1 }] });
    expect(first.table_number).toBe(7);
    const second = await placePaidOrder(f, s, { items: [{ menu_item_id: f.items.tea, quantity: 1 }], table_id: f.offTableId });
    expect(second.table_number).toBe(8);
    const [row] = await db.select().from(customerSessions).where(eq(customerSessions.id, await sessionId(s)));
    expect(row.table_id).toBe(f.offTableId);
  });

  it("explains why ordering is closed", async () => {
    const closed = await seedBranch({ businessId: A.businessId, qrEnabled: false });
    const r = await http().get(`/api/public/c/${closed.cafeToken}`).expect(200);
    expect(r.body.data.ordering.reason).toBe("not_available");
    expect(r.body.data.cafe.phone).toBe("+251 911 000 000");
    const s = r.body.data.session.token;
    const res = await checkout(closed, s, { items: [{ menu_item_id: closed.items.tea, quantity: 1 }] });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe("ordering_closed");
    expect(await db.select().from(paymentIntents).where(eq(paymentIntents.branch_id, closed.branchId))).toHaveLength(0);

    // No table guests can pick → nothing to order for.
    const bare = await seedBranch({ businessId: A.businessId });
    await db.update(diningTables).set({ qr_enabled: false }).where(eq(diningTables.branch_id, bare.branchId));
    const none = await http().get(`/api/public/c/${bare.cafeToken}`).expect(200);
    expect(none.body.data).toMatchObject({ tables: [], ordering: { open: false, reason: "not_available" } });
  });

  it("CORS on /api/public only allows the web origin", async () => {
    const ok = await http().options(`/api/public/c/${A.cafeToken}`).set("Origin", ORIGIN).set("Access-Control-Request-Method", "GET");
    expect(ok.headers["access-control-allow-origin"]).toBe(ORIGIN);
    const bad = await http().options(`/api/public/c/${A.cafeToken}`).set("Origin", "https://evil.example").set("Access-Control-Request-Method", "GET");
    expect(bad.headers["access-control-allow-origin"]).toBeUndefined();
    // Staff routes keep their existing policy.
    const staff = await http().options(`/api/orders`).set("Origin", "https://pos.example").set("Access-Control-Request-Method", "GET");
    expect(staff.headers["access-control-allow-origin"]).toBe("*");
  });
});

describe("menu", () => {
  it("is grouped, guest-safe and cacheable", async () => {
    const res = await http().get(`/api/public/c/${A.cafeToken}/menu`).expect(200);
    const menu = res.body.data;
    expect(menu.sections.map((s: { name: string }) => s.name)).toEqual(["Hot drinks", "Breakfast", "Other"]);
    const drinks = menu.sections[0];
    expect(drinks.groups[0].name).toBe("Hot drinks");
    const macchiato = drinks.groups[0].items.find((i: { name: string }) => i.name === "Macchiato");
    expect(macchiato).toEqual({
      id: A.items.macchiato,
      name: "Macchiato",
      description: "Espresso with a little foam",
      price: 60,
      image_url: null,
      prep_minutes: 5,
      availability: "in_stock",
      popular: false,
      recommended: false,
      note_presets: ["No sugar", "Extra hot"],
    });
    const all = JSON.stringify(menu);
    expect(all).not.toContain("Old special"); // unavailable items are hidden
    expect(all).not.toMatch(/"sku"|"barcode"|"cost"|"recipe"|"makeable"|"branch_id"|"business_id"/);

    const etag = res.headers.etag;
    expect(etag).toBeTruthy();
    await http().get(`/api/public/c/${A.cafeToken}/menu`).set("If-None-Match", etag).expect(304);
  });

  it("never returns another branch's menu, even when the headers ask for it", async () => {
    const res = await http()
      .get(`/api/public/c/${A.cafeToken}/menu`)
      .set("X-Branch-Id", B.branchId)
      .set("X-Device-Token", B.deviceToken)
      .expect(200);
    const ids = JSON.stringify(res.body.data);
    for (const id of Object.values(B.items)) expect(ids).not.toContain(id);
    expect(ids).toContain(A.items.macchiato);
  });

  it("shows sold-out and low stock from inventory", async () => {
    jest.spyOn(app.get(InventoryService), "menuAvailability").mockResolvedValue([
      { menu_item_id: A.items.firfir, makeable: 0, status: "out" },
      { menu_item_id: A.items.tea, makeable: 2, status: "low" },
    ] as never);
    const res = await http().get(`/api/public/c/${A.cafeToken}/menu`).expect(200);
    const items = res.body.data.sections.flatMap((s: { groups: Array<{ items: unknown[] }> }) => s.groups.flatMap((g) => g.items));
    expect(items.find((i: { id: string }) => i.id === A.items.firfir).availability).toBe("out");
    expect(items.find((i: { id: string }) => i.id === A.items.tea).availability).toBe("low");
  });

  it("hides prices when the owner turns them off", async () => {
    const f = await seedBranch({ businessId: A.businessId });
    await setBranchSetting(f, QR_SETTING_KEYS.showPrices, "false");
    const res = await http().get(`/api/public/c/${f.cafeToken}/menu`).expect(200);
    expect(JSON.stringify(res.body.data)).not.toMatch(/"price":\d/);
  });
});

describe("paying for and placing an order", () => {
  it("recomputes every price on the server, charges that, and creates a normal paid QR order for the kitchen", async () => {
    const s = await startSession(A.cafeToken);
    const started = await checkout(A, s, {
      items: [
        { menu_item_id: A.items.macchiato, quantity: 2, note: "<b>No sugar</b>", unit_price: 1, subtotal: 2 },
        { menu_item_id: A.items.firfir, quantity: 1, note: "Extra spicy" },
      ],
      total_amount: 3,
      order_note: "We're in a hurry",
      customer_name: "Abebe",
      customer_phone: "+251 911 234 567",
    }).expect(201);
    // The guest is charged the server's total, not what the client sent.
    expect(started.body.data).toMatchObject({ total: 270, status: "pending", provider: "mock" });
    const intentId = started.body.data.intent_id;
    const [intent] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intentId));
    expect(intent.amount_cents).toBe(27000);

    await g.pay(intentId).expect(200);
    const back = (await g.checkoutStatus(A, s, intentId).expect(200)).body.data;
    expect(back.status).toBe("succeeded");
    const o = back.order;
    expect(o).toMatchObject({ table_number: 7, stage: "sent", paid: true, total: 270, customer_name: "Abebe", can_add_items: false, waiting_for_staff: false });
    expect(o.order_number).toBeGreaterThan(0);

    const [row] = await db.select().from(orders).where(eq(orders.id, o.id));
    expect(row).toMatchObject({
      source: "qr",
      // Still to be made: paid, but open for the kitchen.
      status: "pending",
      payment_status: "paid",
      table_number: 7,
      total_amount: 270,
      // attributed to the table's assigned waiter
      waiter_id: A.waiterId,
      employee_id: A.waiterId,
      branch_id: A.branchId,
      notes: "We're in a hurry",
    });
    expect(row.meta).toMatchObject({
      customer_name: "Abebe",
      customer_phone: "+251 911 234 567",
      qr_table_label: "Terrace 7",
      paid_online: true,
      payment_provider: "mock",
      payment_intent_id: intentId,
    });
    expect(row.meta).not.toHaveProperty("awaiting_accept");
    expect(row.meta).not.toHaveProperty("no_auto_print");
    const lines = await db.select().from(order_items).where(eq(order_items.order_id, o.id));
    const mac = lines.find((l) => l.menu_item_id === A.items.macchiato)!;
    expect(mac).toMatchObject({ unit_price: 60, subtotal: 120, quantity: 2, main_category: "barista", item_type: "beverage", note: "No sugar" });
    const food = lines.find((l) => l.menu_item_id === A.items.firfir)!;
    expect(food).toMatchObject({ unit_price: 150, main_category: "kitchen", item_type: "food", note: "Extra spicy" });
    const pays = await db.select().from(payments).where(eq(payments.order_id, o.id));
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ amount: 270, status: "paid", payment_method: "mock", processed_by: null });
  });

  it("prices a QR order exactly like a waiter order for the same items", async () => {
    const s = await startSession(A.cafeToken);
    const qr = await placePaidOrder(A, s, {
      items: [{ menu_item_id: A.items.macchiato, quantity: 3 }, { menu_item_id: A.items.tea, quantity: 1 }],
    });

    // What the waiter screen sends today (parseFloat(menu.price), toFixed total).
    const waiter = await http()
      .post("/api/orders/cafe")
      .set("X-Device-Token", A.deviceToken)
      .send({
        employee_id: A.waiterId,
        waiter_id: A.waiterId,
        created_by_id: A.waiterId,
        type: "cafe",
        table_number: 3,
        items: [
          { menu_item_id: A.items.macchiato, menu_item_name: "Macchiato", quantity: 3, unit_price: parseFloat("60.00"), subtotal: 180, main_category: "barista", item_type: "beverage" },
          { menu_item_id: A.items.tea, menu_item_name: "Spris tea", quantity: 1, unit_price: parseFloat("35.00"), subtotal: 35, main_category: "barista", item_type: "beverage" },
        ],
        total_amount: parseFloat((180 + 35).toFixed(2)),
      })
      .expect(201);

    const pick = async (orderId: string) =>
      (await db.select().from(order_items).where(eq(order_items.order_id, orderId)))
        .map((l) => [l.menu_item_id, l.unit_price, l.subtotal, l.main_category, l.item_type])
        .sort();
    expect(await pick(qr.id)).toEqual(await pick(waiter.body.data.order.id));
    expect(qr.total).toBe(waiter.body.data.order.total_amount);
    expect(waiter.body.data.order.source).toBe("waiter");
  });

  it("is idempotent on client_order_id for the same session: one payment page, one order", async () => {
    const s = await startSession(A.cafeToken);
    const body = { client_order_id: randomUUID(), items: [{ menu_item_id: A.items.tea, quantity: 1 }] };
    const first = await checkout(A, s, body).expect(201);
    const second = await checkout(A, s, body).expect(201);
    expect(second.body.data.intent_id).toBe(first.body.data.intent_id);
    expect(second.body.data.checkout_url).toBe(first.body.data.checkout_url);

    await g.pay(first.body.data.intent_id).expect(200);
    const again = await checkout(A, s, body).expect(201);
    expect(again.body.data).toMatchObject({ intent_id: first.body.data.intent_id, status: "succeeded", checkout_url: null });
    expect(await db.select().from(orders).where(eq(orders.id, body.client_order_id))).toHaveLength(1);
    expect(await db.select().from(payments).where(eq(payments.order_id, body.client_order_id))).toHaveLength(1);
  });

  it("concurrent double-submit and double-pay create exactly one order and one payment", async () => {
    const s = await startSession(A.cafeToken);
    const body = { client_order_id: randomUUID(), items: [{ menu_item_id: A.items.tea, quantity: 1 }] };
    const [r1, r2] = await Promise.all([checkout(A, s, body), checkout(A, s, body)]);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    // Worst case: the guest pays every page that was opened, one after another.
    const ids = [...new Set([r1.body.data.intent_id, r2.body.data.intent_id])] as string[];
    for (const id of ids) await g.pay(id).expect(200);
    expect(await db.select().from(orders).where(eq(orders.id, body.client_order_id))).toHaveLength(1);
    expect(await db.select().from(payments).where(eq(payments.order_id, body.client_order_id))).toHaveLength(1);
    const intents = await db.select().from(paymentIntents).where(eq(paymentIntents.customer_session_id, await sessionId(s)));
    const linked = intents.filter((i) => i.order_id === body.client_order_id);
    expect(linked).toHaveLength(1);
    // Any second charge is flagged for a refund, never silently kept.
    for (const extra of intents.filter((i) => i.status === "succeeded" && i.order_id == null)) {
      expect(extra.raw).toMatchObject({ needs_refund: true, reason: "paid_twice" });
    }
  });

  it("treats a client_order_id from another session or branch as an error, never a replay", async () => {
    const s1 = await startSession(A.cafeToken);
    const s2 = await startSession(A.cafeToken);
    const body = { client_order_id: randomUUID(), items: [{ menu_item_id: A.items.tea, quantity: 1 }] };
    await placePaidOrder(A, s1, body);
    const other = await checkout(A, s2, body);
    expect(other.status).toBe(409);
    expect(JSON.stringify(other.body)).not.toContain(body.client_order_id);

    const sB = await startSession(B.cafeToken);
    const cross = await checkout(B, sB, { ...body, table_id: B.tableId, items: [{ menu_item_id: B.items.tea, quantity: 1 }] });
    expect(cross.status).toBe(409);

    // An existing staff order id can't be "replayed" by a guest either.
    const [staff] = await db.select({ id: orders.id }).from(orders).where(and(eq(orders.branch_id, A.branchId), eq(orders.source, "waiter"))).limit(1);
    const hijack = await checkout(A, s1, { client_order_id: staff.id, items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    expect(hijack.status).toBe(409);
  });

  it("rejects bad input with plain messages", async () => {
    const s = await startSession(A.cafeToken);
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ client_order_id: "not-a-uuid", items: [{ menu_item_id: A.items.tea, quantity: 1 }] }, /try again/],
      [{ items: [{ menu_item_id: A.items.tea, quantity: 0 }] }, /between 1 and 50/],
      [{ items: [{ menu_item_id: A.items.tea, quantity: 51 }] }, /between 1 and 50/],
      [{ items: [{ menu_item_id: A.items.tea, quantity: 1, note: "x".repeat(201) }] }, /200/],
      [{ items: [] }, /at least one item/],
    ];
    for (const [body, msg] of cases) {
      const res = await checkout(A, s, body);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(msg);
    }
    // Every POST counts toward the per-session order limit, rejected or not.
    resetRateLimits(app);
    await setBranchSetting(A, QR_SETTING_KEYS.maxItemsPerOrder, "3");
    try {
      const big = await checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 4 }] });
      expect(big.status).toBe(400);
      expect(big.body.message).toMatch(/up to 3/);
    } finally {
      await setBranchSetting(A, QR_SETTING_KEYS.maxItemsPerOrder, "30");
    }
  });

  it("refuses unavailable, other-branch, sold-out and fractional-price items as one diff, before any payment", async () => {
    const s = await startSession(A.cafeToken);
    jest.spyOn(app.get(InventoryService), "menuAvailability").mockResolvedValue([
      { menu_item_id: A.items.firfir, makeable: 0, status: "out" },
    ] as never);
    const res = await checkout(A, s, {
      items: [
        { menu_item_id: A.items.hidden, quantity: 1 },
        { menu_item_id: B.items.macchiato, quantity: 1 },
        { menu_item_id: A.items.firfir, quantity: 1 },
        { menu_item_id: A.items.juice, quantity: 1 },
        { menu_item_id: A.items.macchiato, quantity: 1, seen_price: 55 },
        { menu_item_id: A.items.tea, quantity: 1, seen_price: 35 },
      ],
    });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe("menu_changed");
    const reasons = Object.fromEntries(res.body.changes.map((c: { menu_item_id: string; reason: string }) => [c.menu_item_id, c.reason]));
    expect(reasons).toEqual({
      [A.items.hidden]: "unavailable",
      [B.items.macchiato]: "unavailable",
      [A.items.firfir]: "sold_out",
      [A.items.juice]: "unavailable",
      [A.items.macchiato]: "price_changed",
    });
    expect(res.body.changes.find((c: { reason: string }) => c.reason === "price_changed").price).toBe(60);
    // B's item name never leaks through the diff
    expect(JSON.stringify(res.body)).not.toContain("Café B");
    expect(await db.select().from(paymentIntents).where(eq(paymentIntents.customer_session_id, await sessionId(s)))).toHaveLength(0);
  });

  it("needs a valid session for this café", async () => {
    const res = await checkout(A, "bogus-session-token-xxxxxxxxx", { items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    expect(res.status).toBe(401);
    const sB = await startSession(B.cafeToken);
    const wrongCafe = await checkout(A, sB, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    expect(wrongCafe.status).toBe(401);
  });

  it("rate-limits orders per session with a friendly 429", async () => {
    const s = await startSession(A.cafeToken);
    for (let i = 0; i < 5; i++) {
      await checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] }).expect(201);
    }
    const res = await checkout(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    expect(res.status).toBe(429);
    expect(res.body.message).toMatch(/wait a few minutes/);
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });

  it("rate-limits menu reads per IP", async () => {
    for (let i = 0; i < 30; i++) await http().get(`/api/public/c/${A.cafeToken}/menu`).expect(200);
    await http().get(`/api/public/c/${A.cafeToken}/menu`).expect(429);
  });
});

describe("the guest's own orders", () => {
  it("lists only this session's orders", async () => {
    const s1 = await startSession(A.cafeToken);
    const s2 = await startSession(A.cafeToken);
    const mine = await placePaidOrder(A, s1, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    await placePaidOrder(A, s2, { items: [{ menu_item_id: A.items.tea, quantity: 2 }] });
    const res = await http().get(`/api/public/c/${A.cafeToken}/orders`).set("X-Customer-Session", s1).expect(200);
    expect(res.body.data.orders.map((o: { id: string }) => o.id)).toEqual([mine.id]);
  });

  it("can't add unpaid items to a sent order — their own or anyone else's — so more is a new, paid order", async () => {
    const s1 = await startSession(A.cafeToken);
    const s2 = await startSession(A.cafeToken);
    const o1 = await placePaidOrder(A, s1, { items: [{ menu_item_id: A.items.macchiato, quantity: 1, note: "Extra hot" }] });
    const o2 = await placePaidOrder(A, s2, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    expect(o1.can_add_items).toBe(false);
    const addTo = (session: string, id: string) =>
      http()
        .post(`/api/public/c/${A.cafeToken}/orders/${id}/items`)
        .set("X-Customer-Session", session)
        .send({ addition_id: randomUUID(), items: [{ menu_item_id: A.items.macchiato, quantity: 2 }] });

    for (const [session, id] of [[s1, o1.id], [s1, o2.id], [s2, o1.id]] as const) {
      const res = await addTo(session, id);
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("pay_first");
    }
    for (const id of [o1.id, o2.id]) {
      expect(await db.select().from(order_item_additions).where(eq(order_item_additions.order_id, id))).toHaveLength(0);
    }
    const lines = await db.select().from(order_items).where(eq(order_items.order_id, o1.id));
    expect(lines.map((l) => [l.quantity, l.note])).toEqual([[1, "Extra hot"]]);
    const [row] = await db.select().from(orders).where(eq(orders.id, o1.id));
    expect(row.total_amount).toBe(60);

    // Ordering more is a new, paid order.
    resetRateLimits(app);
    const more = await placePaidOrder(A, s1, { items: [{ menu_item_id: A.items.macchiato, quantity: 2 }] });
    expect(more.id).not.toBe(o1.id);
    expect(more).toMatchObject({ paid: true, total: 120 });
  });
});

describe("reaching the cashier and the POS", () => {
  it("pushes new QR orders to the branch socket and the POS sync pull — and only that branch", async () => {
    const posA = io(`${url}/orders`, { auth: { deviceToken: A.deviceToken }, transports: ["websocket"] });
    const posB = io(`${url}/orders`, { auth: { deviceToken: B.deviceToken }, transports: ["websocket"] });
    await Promise.all([connected(posA), connected(posB)]);
    const leaked: unknown[] = [];
    posB.on("new_order", (p) => leaked.push(p));

    const before = await http().get("/api/sync/changes?since=0&limit=1000").set("X-Device-Token", A.deviceToken).expect(200);
    const cursor = before.body.nextCursor;

    const s = await startSession(A.cafeToken);
    const pushed = once<{ order: { id: string; source: string; order_source: string; table_number: number; customer_session_id: string; meta: Record<string, unknown> } }>(posA, "new_order");
    const placed = await placePaidOrder(A, s, { items: [{ menu_item_id: A.items.firfir, quantity: 1 }] });
    const { order } = await pushed;
    expect(order).toMatchObject({ id: placed.id, source: "qr", order_source: "qr", table_number: 7 });
    // The POS prints it on its own: paid, never held for a cashier.
    expect(order.meta).toMatchObject({ paid_online: true });
    expect(order.meta).not.toHaveProperty("awaiting_accept");
    expect(order.meta).not.toHaveProperty("no_auto_print");

    const pull = await http().get(`/api/sync/changes?since=${cursor}&limit=1000`).set("X-Device-Token", A.deviceToken).expect(200);
    const created = pull.body.events.find((e: { entityId: string; eventType: string }) => e.entityId === order.id && e.eventType === "ORDER_CREATED");
    expect(created.payload).toMatchObject({ source: "qr", status: "pending", table_number: 7 });
    const pullB = await http().get(`/api/sync/changes?since=${cursor}&limit=1000`).set("X-Device-Token", B.deviceToken).expect(200);
    expect(pullB.body.events.some((e: { entityId: string }) => e.entityId === order.id)).toBe(false);

    await new Promise((r) => setTimeout(r, 200));
    expect(leaked).toHaveLength(0);
    posA.close();
    posB.close();
  });

  it("is already paid: it stays out of the cashier's payment queue and can't be charged again", async () => {
    const s = await startSession(A.cafeToken);
    const o = await placePaidOrder(A, s, { items: [{ menu_item_id: A.items.firfir, quantity: 2 }] });
    const queue = await http().get("/api/orders/cashier-queue").set("X-Device-Token", A.deviceToken).expect(200);
    const list = queue.body.data?.orders ?? queue.body.data;
    expect(JSON.stringify(list)).not.toContain(o.id);

    // A cashier trying to take money for it anyway records nothing new.
    await http().post("/api/payments").set("X-Device-Token", A.deviceToken).send({ order_id: o.id, amount: 300, payment_method: "cash", processed_by: A.cashierId });
    const pays = await db.select().from(payments).where(eq(payments.order_id, o.id));
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ amount: 300, payment_method: "mock", processed_by: null });
  });

  it("live-updates only the ordering guest: sent → in the kitchen → served & paid", async () => {
    const s = await startSession(A.cafeToken);
    const other = await startSession(A.cafeToken);
    const guest = io(`${url}/customer`, { auth: { cafeToken: A.cafeToken, session: s }, transports: ["websocket"], extraHeaders: { Origin: ORIGIN } });
    const stranger = io(`${url}/customer`, { auth: { cafeToken: A.cafeToken, session: other }, transports: ["websocket"], extraHeaders: { Origin: ORIGIN } });
    await Promise.all([connected(guest), connected(stranger)]);
    const leaked: unknown[] = [];
    stranger.on("order_updated", (p) => leaked.push(p));

    const firstPush = once<{ order: { stage: string } }>(guest, "order_updated");
    const o = await placePaidOrder(A, s, { items: [{ menu_item_id: A.items.tea, quantity: 1 }] });
    expect((await firstPush).order.stage).toBe("sent");
    expect(o).toMatchObject({ stage: "sent", paid: true });

    const printed = once<{ order: { stage: string } }>(guest, "order_updated");
    await http().post(`/api/orders/${o.id}/printed-ack`).set("X-Device-Token", A.deviceToken).expect(201);
    expect((await printed).order.stage).toBe("in_kitchen");
    // A second ack keeps the first timestamp.
    const [{ meta: m1 }] = await db.select({ meta: orders.meta }).from(orders).where(eq(orders.id, o.id));
    await http().post(`/api/orders/${o.id}/printed-ack`).set("X-Device-Token", A.deviceToken).expect(201);
    const [{ meta: m2 }] = await db.select({ meta: orders.meta }).from(orders).where(eq(orders.id, o.id));
    expect((m2 as { printed_at: string }).printed_at).toBe((m1 as { printed_at: string }).printed_at);

    const served = once<{ order: { stage: string; paid: boolean; items: unknown[] } }>(guest, "order_updated");
    await http().put(`/api/orders/${o.id}/status`).set("X-Device-Token", A.deviceToken).send({ status: "done", updated_by: A.waiterId }).expect(200);
    const final = (await served).order;
    expect(final).toMatchObject({ stage: "served", paid: true });
    expect(JSON.stringify(final)).not.toMatch(/employee|cashier|waiter/);

    await new Promise((r) => setTimeout(r, 200));
    expect(leaked).toHaveLength(0);

    // A bad session can't connect at all.
    const intruder = io(`${url}/customer`, { auth: { cafeToken: A.cafeToken, session: "nope-nope-nope-nope-nope" }, transports: ["websocket"], extraHeaders: { Origin: ORIGIN } });
    await new Promise((r) => intruder.once("disconnect", r));
    guest.close();
    stranger.close();
    intruder.close();
  });

  it("never holds a paid order for a cashier or keeps it from printing, whatever was switched on before", async () => {
    const f = await seedBranch({ businessId: A.businessId });
    // The retired switches, as an older setup may have left them.
    await setBranchSetting(f, "qr_require_cashier_accept", "true");
    await setBranchSetting(f, "qr_auto_print", "false");
    await setBranchSetting(f, "qr_pay_first", "false");
    const s = await startSession(f.cafeToken);
    const o = await placePaidOrder(f, s, { items: [{ menu_item_id: f.items.tea, quantity: 1 }] });
    expect(o).toMatchObject({ waiting_for_staff: false, paid: true });
    const [row] = await db.select({ meta: orders.meta }).from(orders).where(eq(orders.id, o.id));
    expect(row.meta).toMatchObject({ paid_online: true });
    expect(row.meta).not.toHaveProperty("awaiting_accept");
    expect(row.meta).not.toHaveProperty("no_auto_print");

    // A checkout started before the change, still carrying the old hold flags,
    // drops them once it's paid.
    resetRateLimits(app);
    const started = await checkout(f, s, { items: [{ menu_item_id: f.items.tea, quantity: 2 }] }).expect(201);
    const intentId = started.body.data.intent_id;
    const [intent] = await db.select().from(paymentIntents).where(eq(paymentIntents.id, intentId));
    const snap = intent.checkout as { extra_meta: Record<string, unknown>; client_order_id: string };
    await db
      .update(paymentIntents)
      .set({ checkout: { ...snap, extra_meta: { ...snap.extra_meta, awaiting_accept: true, no_auto_print: true } } })
      .where(eq(paymentIntents.id, intentId));
    await g.pay(intentId).expect(200);
    const [legacy] = await db.select({ meta: orders.meta }).from(orders).where(eq(orders.id, snap.client_order_id));
    expect(legacy.meta).toMatchObject({ paid_online: true });
    expect(legacy.meta).not.toHaveProperty("awaiting_accept");
    expect(legacy.meta).not.toHaveProperty("no_auto_print");
  });
});

describe("assist requests", () => {
  it("reaches the branch, de-duplicates per table, and is rate-limited per session", async () => {
    const pos = io(`${url}/orders`, { auth: { deviceToken: A.deviceToken }, transports: ["websocket"] });
    await connected(pos);
    const s = await startSession(A.cafeToken);
    const got = once<{ request: { type: string; table_number: number; table_label: string } }>(pos, "assist_request");
    await http().post(`/api/public/c/${A.cafeToken}/assist`).set("X-Customer-Session", s).send({ type: "request_bill", table_id: A.tableId }).expect(200);
    expect((await got).request).toMatchObject({ type: "request_bill", table_number: 7, table_label: "Terrace 7", waiter_id: A.waiterId, waiter_name: "Waiter W" });

    const again = await http().post(`/api/public/c/${A.cafeToken}/assist`).set("X-Customer-Session", s).send({ type: "request_bill", table_id: A.tableId });
    expect(again.status).toBe(429);
    expect(again.body.message).toMatch(/let the staff know/);

    const list = await http().get("/api/orders/assist-requests").set("X-Device-Token", A.deviceToken).expect(200);
    const mine = list.body.data.requests.filter((r: { table_number: number; type: string }) => r.table_number === 7 && r.type === "request_bill");
    expect(mine).toHaveLength(1);
    const dismissed = once<{ id: string }>(pos, "assist_dismissed");
    await http().post(`/api/orders/assist-requests/${mine[0].id}/dismiss`).set("X-Device-Token", A.deviceToken).expect(201);
    expect((await dismissed).id).toBe(mine[0].id);

    const listB = await http().get("/api/orders/assist-requests").set("X-Device-Token", B.deviceToken).expect(200);
    expect(listB.body.data.requests).toHaveLength(0);
    pos.close();
  });
});

describe("waiter flow regression", () => {
  it("add-items by a waiter still merges same-note lines and keeps different notes apart", async () => {
    const created = await http()
      .post("/api/orders/cafe")
      .set("X-Device-Token", A.deviceToken)
      .send({
        employee_id: A.waiterId,
        waiter_id: A.waiterId,
        created_by_id: A.waiterId,
        type: "cafe",
        table_number: 2,
        items: [{ menu_item_id: A.items.macchiato, menu_item_name: "Macchiato", quantity: 1, unit_price: 60, subtotal: 60, main_category: "barista", item_type: "beverage" }],
        total_amount: 60,
      })
      .expect(201);
    const id = created.body.data.order.id;
    expect(created.body.data.order).toMatchObject({ source: "waiter", order_source: "waiter", status: "pending" });

    const add = (note: string | undefined, additionId = randomUUID()) =>
      http()
        .post(`/api/orders/${id}/items`)
        .set("X-Device-Token", A.deviceToken)
        .send({
          updated_by: A.waiterId,
          addition_id: additionId,
          items: [{ menu_item_id: A.items.macchiato, menu_item_name: "Macchiato", quantity: 1, unit_price: 60, subtotal: 60, main_category: "barista", item_type: "beverage", note }],
        });
    await add(undefined).expect(201);
    const rid = randomUUID();
    await add("No sugar", rid).expect(201);
    await add("No sugar", rid).expect(201); // replay
    const lines = await db.select().from(order_items).where(eq(order_items.order_id, id));
    const byNote = Object.fromEntries(lines.map((l) => [l.note ?? "", l.quantity]));
    expect(byNote).toEqual({ "": 2, "No sugar": 1 });
    const [row] = await db.select().from(orders).where(eq(orders.id, id));
    expect(row.total_amount).toBe(180);
  });

  it("a cashier-placed order is tagged cashier", async () => {
    const res = await http()
      .post("/api/orders/cafe")
      .set("X-Device-Token", A.deviceToken)
      .send({
        employee_id: A.waiterId,
        waiter_id: A.waiterId,
        created_by_id: A.cashierId,
        type: "cafe",
        table_number: 4,
        items: [{ menu_item_id: A.items.tea, quantity: 1, unit_price: 35, subtotal: 35, main_category: "barista" }],
        total_amount: 35,
      })
      .expect(201);
    expect(res.body.data.order).toMatchObject({ source: "cashier", order_source: "cashier" });
  });

  it("a staff client can't forge source=qr through the normal endpoint", async () => {
    const res = await http()
      .post("/api/orders/cafe")
      .set("X-Device-Token", A.deviceToken)
      .send({ employee_id: A.waiterId, waiter_id: A.waiterId, type: "cafe", table_number: 5, source: "qr", customer_session_id: randomUUID(), items: [], total_amount: 0 })
      .expect(201);
    expect(res.body.data.order.source).toBe("waiter");
    expect(res.body.data.order.customer_session_id).toBeNull();
  });
});
