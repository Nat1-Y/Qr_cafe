// Telegram alerts end to end: a stand-in for the Telegram Bot API on
// 127.0.0.1 records every call, so connecting chats, live alerts, the
// scheduler's checks, commands and buttons all run through the real code.
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { randomUUID } from "crypto";
import request from "supertest";
import { hash } from "bcryptjs";
import { and, eq, like } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import {
  branchDevices,
  dataCleanupRequests,
  expenses,
  inventoryItems,
  inventoryStock,
  orders,
  platformSettings,
  role_permissions as rolePermissions,
  stockLocations,
  telegramLinks,
  telegramSent,
  users,
} from "../src/db/tables";
import { GatewayConfigService } from "../src/modules/payment/providers/gateway-config.service";
import { TelegramConfigService } from "../src/modules/telegram/telegram-config.service";
import { TelegramNotifier } from "../src/modules/telegram/telegram-notifier.service";
import { TelegramWatcher } from "../src/modules/telegram/telegram-watcher.service";
import { TelegramLinksService } from "../src/modules/telegram/telegram-links.service";
import { SETTING_KEYS } from "../src/modules/telegram/telegram-alerts";
import { localParts } from "../src/modules/telegram/telegram-time";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch, setBranchSetting } from "./helpers/fixtures";
import { guest } from "./helpers/guest";

// ── a fake Telegram ─────────────────────────────────────────────────────────

interface Call {
  method: string;
  body: Record<string, any>;
  /** Telegram refused it (failOnce): not a message the chat got. */
  failed?: boolean;
}
const calls: Call[] = [];
const blocked = new Set<string>();
/** Chats whose next sendMessage fails once (Telegram having a bad moment). */
const failOnce = new Set<string>();
const groupAdmins = new Set<number>();
let nextMessageId = 1;
let tg: Server;

async function startFakeTelegram(): Promise<string> {
  tg = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const method = String(req.url).split("/").pop() ?? "";
      const body = raw ? JSON.parse(raw) : {};
      calls.push({ method, body });
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };
      if (method === "sendMessage" && failOnce.has(String(body.chat_id))) {
        failOnce.delete(String(body.chat_id));
        calls[calls.length - 1].failed = true;
        return send(500, { ok: false, error_code: 500, description: "Internal Server Error" });
      }
      if (method === "sendMessage" && blocked.has(String(body.chat_id))) {
        return send(403, { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" });
      }
      if (method === "sendMessage" || method === "editMessageText") {
        return send(200, { ok: true, result: { message_id: nextMessageId++, chat: { id: body.chat_id }, date: 0, text: body.text } });
      }
      if (method === "getMe") return send(200, { ok: true, result: { id: 42, is_bot: true, first_name: "QR Café", username: "QrCafeTestBot" } });
      if (method === "getChatMember") {
        return send(200, { ok: true, result: { status: groupAdmins.has(body.user_id) ? "administrator" : "member" } });
      }
      return send(200, { ok: true, result: true });
    });
  });
  await new Promise<void>((r) => tg.listen(0, "127.0.0.1", () => r()));
  return `http://127.0.0.1:${(tg.address() as AddressInfo).port}`;
}

const sentTo = (chatId: string | number) =>
  calls.filter((c) => c.method === "sendMessage" && !c.failed && String(c.body.chat_id) === String(chatId)).map((c) => c.body as { text: string; reply_markup?: any });
const lastTo = (chatId: string | number) => sentTo(chatId).at(-1);
const clearCalls = () => (calls.length = 0);

// ── app ─────────────────────────────────────────────────────────────────────

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
let g: ReturnType<typeof guest>;
let ownerToken: string;
let managerToken: string;
let ownerId: string;
let managerId: string;
let secret: string;
const http = () => request(app.getHttpServer());
const asOwner = (r: request.Test) => r.set("Authorization", `Bearer ${ownerToken}`).set("X-Branch-Id", A.branchId);
const asManager = (r: request.Test) => r.set("Authorization", `Bearer ${managerToken}`).set("X-Branch-Id", A.branchId);

const OWNER_CHAT = 1001;
const MANAGER_CHAT = 1002;
const STAFF_GROUP = -2001;
const KITCHEN_GROUP = -2002;
let updateId = 1;

/** Telegram calling our webhook. */
const webhook = (update: Record<string, unknown>, withSecret = secret) =>
  http()
    .post("/api/public/telegram/webhook")
    .set("X-Telegram-Bot-Api-Secret-Token", withSecret)
    .send({ update_id: updateId++, ...update });

const privateMessage = (chatId: number, text: string, extra: Record<string, unknown> = {}) =>
  webhook({
    message: {
      message_id: updateId,
      date: 0,
      text,
      chat: { id: chatId, type: "private", first_name: `User${chatId}` },
      from: { id: chatId, first_name: `User${chatId}`, ...extra },
    },
  });

const groupMessage = (chatId: number, text: string, fromId = 555) =>
  webhook({
    message: {
      message_id: updateId,
      date: 0,
      text,
      chat: { id: chatId, type: "supergroup", title: `Group ${chatId}` },
      from: { id: fromId, first_name: "Abebe" },
    },
  });

const press = (chatId: number, fromId: number, data: string, text = "alert text", type = "private") =>
  webhook({
    callback_query: {
      id: `cb-${updateId}`,
      from: { id: fromId, first_name: "Abebe" },
      data,
      message: { message_id: 77, date: 0, text, chat: { id: chatId, type } },
    },
  });

async function connect(kind: "person" | "staff_group" | "kitchen_group", as = asOwner): Promise<string> {
  const res = await as(http().post("/api/telegram/connect")).send({ kind }).expect(201);
  const url = res.body.data.url as string;
  expect(url).toMatch(kind === "person" ? /^https:\/\/t\.me\/QrCafeTestBot\?start=/ : /^https:\/\/t\.me\/QrCafeTestBot\?startgroup=/);
  return res.body.data.code as string;
}

async function linkFor(chatId: number) {
  const [row] = await db.select().from(telegramLinks).where(eq(telegramLinks.chat_id, String(chatId)));
  return row;
}

// Chats start in Amharic. The checks below read English, so switch on purpose.
async function useEnglish(chatId: number) {
  await db.update(telegramLinks).set({ language: "en" }).where(eq(telegramLinks.chat_id, String(chatId)));
}

async function signIn(username: string, password: string) {
  const res = await http().post("/api/auth/login").send({ username, password }).expect(201);
  return res.body.token.access_token as string;
}

beforeAll(async () => {
  process.env.TELEGRAM_API_BASE = await startFakeTelegram();
  ({ app } = await startApp());
  g = guest(app);
  await db.delete(platformSettings).where(like(platformSettings.key, "payment%"));
  app.get(GatewayConfigService).invalidate();

  A = await seedBranch({ name: "Telegram Café" });
  B = await seedBranch({ businessId: A.businessId, name: "Second Café" });

  ownerId = randomUUID();
  managerId = randomUUID();
  await db.insert(users).values([
    {
      id: ownerId,
      business_id: A.businessId,
      name: "Owner Almaz",
      username: `tg-owner-${ownerId.slice(0, 6)}`,
      password_hash: await hash("owner-pass", 4),
      role: "owner",
    },
    {
      id: managerId,
      business_id: A.businessId,
      branch_id: A.branchId,
      name: "Manager Sara",
      username: `tg-mgr-${managerId.slice(0, 6)}`,
      password_hash: await hash("manager-pass", 4),
      role: "fb_manager",
    },
  ]);
  ownerToken = await signIn(`tg-owner-${ownerId.slice(0, 6)}`, "owner-pass");
  managerToken = await signIn(`tg-mgr-${managerId.slice(0, 6)}`, "manager-pass");

  // The platform admin saved a bot token; the transport found the bot.
  const cfg = app.get(TelegramConfigService);
  await cfg.update({ token: "123456789:AAH_test-token-abcdefghijklmnopqrstuv", enabled: true }, null);
  await cfg.recordStatus({ bot: { id: 42, username: "QrCafeTestBot", name: "QR Café" }, mode: "webhook" });
  secret = await cfg.ensureWebhookSecret();
  // Open all day, so time-of-day checks always run in tests; the daily
  // report far from now, so it only goes out when a test asks for it.
  const far = (localParts(new Date(), "Africa/Addis_Ababa").minute + 12 * 60) % 1440;
  for (const f of [A, B]) {
    await setBranchSetting(f, SETTING_KEYS.openFrom, "00:00");
    await setBranchSetting(f, SETTING_KEYS.openUntil, "00:00");
    await setBranchSetting(f, SETTING_KEYS.reportTime, hhmm(far));
  }
});

afterAll(async () => {
  await app.close();
  await pool.end();
  await new Promise((r) => tg.close(() => r(null)));
});

beforeEach(() => {
  resetRateLimits(app);
  clearCalls();
});

function hhmm(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
}

const settle = () => app.get(TelegramNotifier).settle();
const tick = (now?: Date) => app.get(TelegramWatcher).runOnce(now);

// ── connecting ──────────────────────────────────────────────────────────────

describe("connecting chats", () => {
  it("refuses webhook calls without Telegram's secret", async () => {
    await webhook({ message: { message_id: 1, date: 0, text: "/today", chat: { id: 1, type: "private" } } }, "wrong").expect(401);
    await http().post("/api/public/telegram/webhook").send({ update_id: 1 }).expect(401);
  });

  it("only the platform admin changes the bot", async () => {
    await asOwner(http().get("/api/platform/telegram")).expect(403);
    await asOwner(http().put("/api/platform/telegram")).send({ enabled: false }).expect(403);
  });

  it("shows the owner that the bot is ready", async () => {
    const res = await asOwner(http().get("/api/telegram")).expect(200);
    expect(res.body.data.bot).toEqual({ ready: true, username: "QrCafeTestBot" });
    expect(res.body.data.is_owner).toBe(true);
    expect(res.body.data.links).toEqual([]);
  });

  it("connects the owner's own chat once per link", async () => {
    const code = await connect("person");
    await privateMessage(OWNER_CHAT, `/start ${code}`).expect(200);
    const link = await linkFor(OWNER_CHAT);
    expect(link).toMatchObject({ kind: "person", user_id: ownerId, branch_id: null, is_active: true, language: "am" });
    expect(lastTo(OWNER_CHAT)!.text).toContain("ተገናኝቷል");
    expect(lastTo(OWNER_CHAT)!.text).toContain("ሁሉም ቅርንጫፎች");
    await useEnglish(OWNER_CHAT);

    // The same link again does nothing.
    await privateMessage(9999, `/start ${code}`).expect(200);
    expect(lastTo(9999)!.text).toContain("ጊዜው አልፏል");
    expect(await linkFor(9999)).toBeUndefined();
  });

  it("a person link opened in a group is refused, and stays usable", async () => {
    const code = await connect("person", asManager);
    await groupMessage(STAFF_GROUP, `/start@QrCafeTestBot ${code}`).expect(200);
    expect(lastTo(STAFF_GROUP)!.text).toContain("የግል ቻት");
    await privateMessage(MANAGER_CHAT, `/start ${code}`, { language_code: "am" }).expect(200);
    const link = await linkFor(MANAGER_CHAT);
    // A manager's alerts are for their branch; every chat starts in Amharic.
    expect(link).toMatchObject({ kind: "person", user_id: managerId, branch_id: A.branchId, language: "am" });
    expect(lastTo(MANAGER_CHAT)!.text).toContain("ተገናኝቷል");
  });

  it("staff without a sign-in can't connect a personal chat", async () => {
    await http().post("/api/telegram/connect").set("X-Device-Token", A.deviceToken).send({ kind: "person" }).expect(403);
  });

  it("connects the staff group and a kitchen group for this branch", async () => {
    const staff = await connect("staff_group");
    await groupMessage(STAFF_GROUP, `/start@QrCafeTestBot ${staff}`).expect(200);
    expect(await linkFor(STAFF_GROUP)).toMatchObject({ kind: "staff_group", branch_id: A.branchId });
    expect(lastTo(STAFF_GROUP)!.text).toContain("የሰራተኞች ግሩፕ ሆኗል");
    await useEnglish(STAFF_GROUP);

    const kitchen = await connect("kitchen_group");
    await groupMessage(KITCHEN_GROUP, `/start ${kitchen}`).expect(200);
    const link = await linkFor(KITCHEN_GROUP);
    expect(link).toMatchObject({ kind: "kitchen_group", branch_id: A.branchId });
    await useEnglish(KITCHEN_GROUP);
    // Only the food section ("kitchen") goes to this group.
    const res = await asOwner(http().patch(`/api/telegram/links/${link.id}`)).send({ sections: ["kitchen"] }).expect(200);
    expect(res.body.data.link.sections).toEqual(["kitchen"]);
  });

  it("a manager can't change the owner's alerts", async () => {
    const owner = await linkFor(OWNER_CHAT);
    await asManager(http().patch(`/api/telegram/links/${owner.id}`)).send({ alerts: { daily_report: false } }).expect(403);
  });

  it("rejects alerts that don't belong to that kind of chat", async () => {
    const owner = await linkFor(OWNER_CHAT);
    await asOwner(http().patch(`/api/telegram/links/${owner.id}`)).send({ alerts: { kitchen_tickets: true } }).expect(400);
  });
});

// ── live alerts ─────────────────────────────────────────────────────────────

describe("live alerts", () => {
  it("a paid QR order reaches the staff group, and the kitchen gets only its section", async () => {
    const s = await g.startSession(A);
    const { order } = await g.placePaidOrder(A, s, {
      items: [
        { menu_item_id: A.items.firfir, quantity: 2, note: "No onion" },
        { menu_item_id: A.items.macchiato, quantity: 1 },
      ],
    });
    await settle();
    const staff = lastTo(STAFF_GROUP)!.text;
    expect(staff).toContain("New QR order");
    expect(staff).toContain("Table 7");
    expect(staff).toContain("2 × Firfir");
    expect(staff).toContain("1 × Macchiato");
    expect(staff).toContain("Paid online");

    const kitchen = lastTo(KITCHEN_GROUP)!.text;
    expect(kitchen).toContain("2 × Firfir");
    expect(kitchen).toContain("No onion");
    expect(kitchen).not.toContain("Macchiato");

    // People don't get the "New QR order" alert unless they switch it on (the
    // owner's order record is a different message; see "owner's order record").
    expect(sentTo(OWNER_CHAT).some((m) => m.text.includes("New QR order"))).toBe(false);
    expect(sentTo(MANAGER_CHAT)).toHaveLength(0);

    // The same order pushed again (a retry, a second server) is not sent twice.
    clearCalls();
    const full = (await db.select().from(orders).where(eq(orders.id, order.id)))[0];
    app.get(TelegramNotifier).orderCreated({ ...full, items: [] });
    await settle();
    expect(sentTo(STAFF_GROUP)).toHaveLength(0);
  });

  it("call waiter: the group gets a button, and pressing it clears the request", async () => {
    const s = await g.startSession(A);
    await http().post(`/api/public/c/${A.cafeToken}/assist`).set("X-Customer-Session", s).send({ type: "call_waiter", table_id: A.tableId }).expect(200);
    await settle();
    const msg = lastTo(STAFF_GROUP)!;
    expect(msg.text).toContain("Table 7 is calling a waiter");
    const button = msg.reply_markup.inline_keyboard[0][0];
    expect(button.text).toContain("I'm going");

    const before = await http().get("/api/orders/assist-requests").set("X-Device-Token", A.deviceToken).expect(200);
    expect(before.body.data.requests ?? before.body.data).toHaveLength(1);

    await press(STAFF_GROUP, 555, button.callback_data, "Table 7 is calling a waiter", "supergroup").expect(200);
    const edit = calls.find((c) => c.method === "editMessageText")!;
    expect(edit.body.text).toContain("Abebe");
    expect(edit.body.text).toContain("is going");
    const after = await http().get("/api/orders/assist-requests").set("X-Device-Token", A.deviceToken).expect(200);
    expect(after.body.data.requests ?? after.body.data).toHaveLength(0);
  });
});

// ── the owner's order record ────────────────────────────────────────────────

describe("owner's order record", () => {
  const record = (text: string) => sentTo(OWNER_CHAT).filter((m) => m.text.includes(text));

  const waiterOrder = async (f: BranchFixture, table: number, quantity = 1) => {
    const res = await http()
      .post("/api/orders/cafe")
      .set("X-Device-Token", f.deviceToken)
      .send({
        employee_id: f.waiterId,
        waiter_id: f.waiterId,
        created_by_id: f.waiterId,
        type: "cafe",
        table_number: table,
        items: [{ menu_item_id: f.items.macchiato, menu_item_name: "Macchiato", quantity, unit_price: 60, subtotal: 60 * quantity, main_category: "barista", item_type: "beverage" }],
        total_amount: 60 * quantity,
      })
      .expect(201);
    return res.body.data.order as { id: string; order_number: number };
  };

  const tillSync = (f: BranchFixture, list: Array<{ id: string; status: string; table: number }>) =>
    http()
      .post("/api/orders/sync")
      .set("X-Device-Token", f.deviceToken)
      .set("X-App-Client", "tauri-pos-app")
      .send({
        orders: list.map((o) => ({
          id: o.id, employee_id: f.waiterId, waiter_id: f.waiterId, type: "cafe", status: o.status, table_number: o.table,
          created_at: new Date().toISOString(), total_amount: 150,
          items: [{ id: randomUUID(), menu_item_id: f.items.firfir, quantity: 1, unit_price: 150, subtotal: 150 }],
        })),
        payments: [],
      })
      .expect(201);

  it("a waiter's order reaches the owner at once: table, items with prices, total", async () => {
    const o = await waiterOrder(A, 2, 2);
    await settle();
    const [msg] = record(`Order #${o.order_number}`);
    expect(msg.text).toContain(`New Order #${o.order_number}`);
    expect(msg.text).toContain("Telegram Café");
    expect(msg.text).toContain("Table 2");
    expect(msg.text).toContain("2 × Macchiato — 120 ETB");
    expect(msg.text).toContain("Total: <b>120 ETB</b>");
    // Owner only: managers and groups never get it.
    expect(sentTo(MANAGER_CHAT).some((m) => m.text.includes(`#${o.order_number}`))).toBe(false);
    expect(sentTo(STAFF_GROUP).some((m) => m.text.includes(`#${o.order_number}`))).toBe(false);

    // Never twice: a repeated push and the scheduler both find it sent.
    clearCalls();
    app.get(TelegramNotifier).orderCreated(o);
    await settle();
    await tick();
    expect(record(`#${o.order_number}`)).toHaveLength(0);
  });

  it("items added later get their own message, with who added them and the new total", async () => {
    const o = await waiterOrder(A, 3);
    await settle();
    clearCalls();
    await http()
      .post(`/api/orders/${o.id}/items`)
      .set("X-Device-Token", A.deviceToken)
      .send({
        updated_by: A.waiterId,
        addition_id: randomUUID(),
        items: [{ menu_item_id: A.items.firfir, menu_item_name: "Firfir", quantity: 1, unit_price: 150, subtotal: 150, main_category: "kitchen", item_type: "food" }],
      })
      .expect(201);
    await settle();
    const [msg] = record(`Added to Order #${o.order_number}`);
    expect(msg.text).toContain("1 × Firfir — 150 ETB");
    expect(msg.text).toContain("Order total now: <b>210 ETB</b>");
  });

  it("orders a till syncs later are recorded too, cancelled ones included", async () => {
    const open = randomUUID();
    const cancelled = randomUUID();
    await tillSync(A, [
      { id: open, status: "pending", table: 8 },
      { id: cancelled, status: "cancelled", table: 9 },
    ]);
    await settle();
    const texts = sentTo(OWNER_CHAT).map((m) => m.text);
    expect(texts.some((x) => x.includes("Table 8") && x.includes("1 × Firfir — 150 ETB"))).toBe(true);
    expect(texts.some((x) => x.includes("Table 9") && x.includes("This order is cancelled."))).toBe(true);

    // The same sync again (a till retrying) sends nothing new.
    clearCalls();
    await tillSync(A, [{ id: open, status: "pending", table: 8 }]);
    await settle();
    await tick();
    expect(sentTo(OWNER_CHAT).some((m) => m.text.includes("Table 8"))).toBe(false);
  });

  it("deleting the order in the app leaves the Telegram message alone", async () => {
    const o = await waiterOrder(A, 4);
    await settle();
    expect(record(`New Order #${o.order_number}`)).toHaveLength(1);
    await db.delete(orders).where(eq(orders.id, o.id));
    await tick();
    expect(calls.some((c) => c.method === "deleteMessage" || c.method === "editMessageText")).toBe(false);
  });

  it("a send Telegram refused is tried again on the next tick, once", async () => {
    failOnce.add(String(OWNER_CHAT));
    const o = await waiterOrder(A, 5);
    await settle();
    expect(record(`New Order #${o.order_number}`)).toHaveLength(0);
    await tick();
    expect(record(`New Order #${o.order_number}`)).toHaveLength(1);
    await tick();
    expect(record(`New Order #${o.order_number}`)).toHaveLength(1);
  });

  it("the owner can switch it off; another business's orders never reach this owner", async () => {
    const other = await seedBranch({ name: "Someone Else's Café" });
    await waiterOrder(other, 6);
    await settle();
    await tick();
    expect(sentTo(OWNER_CHAT).some((m) => m.text.includes("Someone Else"))).toBe(false);

    const owner = await linkFor(OWNER_CHAT);
    await asOwner(http().patch(`/api/telegram/links/${owner.id}`)).send({ alerts: { order_log: false } }).expect(200);
    clearCalls();
    const o = await waiterOrder(A, 6);
    await settle();
    await tick();
    expect(record(`#${o.order_number}`)).toHaveLength(0);
    await asOwner(http().patch(`/api/telegram/links/${owner.id}`)).send({ alerts: { order_log: true } }).expect(200);
  });

  it("a manager can't switch the owner-only record on for themselves", async () => {
    const res = await asManager(http().get("/api/telegram")).expect(200);
    const mine = (res.body.data.links as Array<{ chat_id: string; alerts: Record<string, boolean> }>).find((l) => String(l.chat_id) === String(MANAGER_CHAT));
    if (mine) expect(mine.alerts.order_log ?? false).toBe(false);
    const o = await waiterOrder(A, 7);
    await settle();
    expect(sentTo(MANAGER_CHAT).some((m) => m.text.includes(`#${o.order_number}`))).toBe(false);
  });
});

// ── the scheduler ───────────────────────────────────────────────────────────

describe("scheduled checks", () => {
  const t = () => ({ business_id: A.businessId, branch_id: A.branchId });

  it("tells the owner about a big cancelled order once, with who did it", async () => {
    const [o] = await db
      .insert(orders)
      .values({ ...t(), status: "cancelled", payment_status: "cancelled", total_amount: 900, table_number: 3, order_number: 501, waiter_id: A.waiterId })
      .returning();
    await db.insert(orders).values({ ...t(), status: "cancelled", total_amount: 100, order_number: 502 }); // under the limit
    await tick();
    const owner = sentTo(OWNER_CHAT).map((m) => m.text);
    expect(owner.some((x) => x.includes("Order cancelled") && x.includes("#501") && x.includes("900 ETB"))).toBe(true);
    // Under the limit: no cancel alert (it is still in the owner's order record).
    expect(owner.some((x) => x.includes("Order cancelled") && x.includes("#502"))).toBe(false);
    // The manager (Amharic) gets it too: their role may see reports.
    expect(sentTo(MANAGER_CHAT).some((m) => m.text.includes("ኦርደር ተሰርዟል"))).toBe(true);

    clearCalls();
    await tick();
    expect(sentTo(OWNER_CHAT).filter((m) => m.text.includes(`#501`))).toHaveLength(0);
    void o;
  });

  it("new expenses over the limit, and low stock once a day", async () => {
    await db.insert(expenses).values({ ...t(), category: "supplies", description: "Milk delivery", amount: 2500, recorded_by_name: "Sara" });
    await db.insert(expenses).values({ ...t(), category: "supplies", description: "Sugar", amount: 50 });
    const [place] = await db.insert(stockLocations).values({ ...t(), name: "Store", slug: `store-${randomUUID().slice(0, 6)}` }).returning();
    const [milk] = await db.insert(inventoryItems).values({ ...t(), name: "Milk", base_unit: "L", min_quantity: 10 }).returning();
    await db.insert(inventoryStock).values({ ...t(), inventory_item_id: milk.id, location_id: place.id, quantity: 2 });

    await tick();
    const owner = sentTo(OWNER_CHAT).map((m) => m.text);
    expect(owner.some((x) => x.includes("New expense") && x.includes("2,500 ETB") && x.includes("Milk delivery"))).toBe(true);
    expect(owner.some((x) => x.includes("Sugar"))).toBe(false);
    expect(owner.some((x) => x.includes("Running low") && x.includes("Milk") && x.includes("2 L left"))).toBe(true);

    clearCalls();
    await tick();
    expect(sentTo(OWNER_CHAT).some((m) => m.text.includes("Running low"))).toBe(false);
  });

  it("a till that goes quiet, and comes back", async () => {
    const quiet = new Date(Date.now() - 40 * 60_000);
    await db.update(branchDevices).set({ last_seen_at: quiet }).where(eq(branchDevices.branch_id, A.branchId));
    await tick();
    expect(sentTo(OWNER_CHAT).some((m) => m.text.includes("Till offline") && m.text.includes("40 min"))).toBe(true);

    clearCalls();
    await tick();
    expect(sentTo(OWNER_CHAT).some((m) => m.text.includes("Till offline"))).toBe(false);

    await db.update(branchDevices).set({ last_seen_at: new Date() }).where(eq(branchDevices.branch_id, A.branchId));
    await tick();
    expect(sentTo(OWNER_CHAT).some((m) => m.text.includes("Till back online"))).toBe(true);
  });

  it("asks the owner to approve a till's request, and the button approves it", async () => {
    const [device] = await db.select().from(branchDevices).where(eq(branchDevices.branch_id, A.branchId));
    const [req] = await db
      .insert(dataCleanupRequests)
      .values({ ...t(), device_id: device.id, device_name: "Front till", reason: "New till" })
      .returning();
    await tick();
    const msg = sentTo(OWNER_CHAT).find((m) => m.text.includes("Request to clear data"))!;
    expect(msg.text).toContain("Front till");
    // The manager is not the owner: no approval message.
    expect(sentTo(MANAGER_CHAT).some((m) => m.text.includes("መረጃ ለማጥፋት"))).toBe(false);

    const approve = msg.reply_markup.inline_keyboard[0][0].callback_data as string;
    // Someone else pressing it in another chat is refused.
    await press(MANAGER_CHAT, MANAGER_CHAT, approve).expect(200);
    expect((await db.select().from(dataCleanupRequests).where(eq(dataCleanupRequests.id, req.id)))[0].status).toBe("pending");

    await press(OWNER_CHAT, OWNER_CHAT, approve, "Request to clear data").expect(200);
    const after = (await db.select().from(dataCleanupRequests).where(eq(dataCleanupRequests.id, req.id)))[0];
    expect(after.status).toBe("approved");
    expect(after.reviewed_by_user_id).toBe(ownerId);
  });

  it("sends the daily report at the chosen time, only to people allowed to see sales", async () => {
    // The manager's role may not see reports any more.
    await db.insert(rolePermissions).values({
      business_id: A.businessId,
      role: "fb_manager",
      permissions: { reports: { read: false, write: false, update: false, delete: false } },
    });
    const now = new Date();
    const local = localParts(now, "Africa/Addis_Ababa");
    await asOwner(http().put("/api/telegram/settings")).send({ reportTime: hhmm(local.minute) }).expect(200);
    await setBranchSetting(B, SETTING_KEYS.reportTime, hhmm(local.minute));
    await asOwner(http().put("/api/telegram/settings")).send({ reportTime: "7pm" }).expect(400);

    await tick(now);
    const reports = sentTo(OWNER_CHAT).filter((m) => m.text.includes("Daily report"));
    // One for each branch (the owner's link covers both).
    expect(reports.map((r) => r.text).some((x) => x.includes("Telegram Café"))).toBe(true);
    expect(reports.map((r) => r.text).some((x) => x.includes("Second Café"))).toBe(true);
    const a = reports.find((r) => r.text.includes("Telegram Café"))!.text;
    expect(a).toContain("Money in");
    expect(a).toContain("Firfir");
    expect(sentTo(MANAGER_CHAT).some((m) => m.text.includes("የዕለቱ ሪፖርት"))).toBe(false);

    clearCalls();
    await tick(now);
    expect(sentTo(OWNER_CHAT).some((m) => m.text.includes("Daily report"))).toBe(false);
    await db.delete(rolePermissions).where(and(eq(rolePermissions.business_id, A.businessId), eq(rolePermissions.role, "fb_manager")));
  });
});

// ── commands and chat upkeep ────────────────────────────────────────────────

describe("commands", () => {
  it("/today answers per branch; strangers get the hello text", async () => {
    await privateMessage(OWNER_CHAT, "/today").expect(200);
    const texts = sentTo(OWNER_CHAT).map((m) => m.text);
    expect(texts.some((x) => x.includes("Today so far") && x.includes("Telegram Café") && x.includes("Money in"))).toBe(true);
    expect(texts.some((x) => x.includes("Second Café"))).toBe(true);

    await privateMessage(7777, "/today").expect(200);
    expect(lastTo(7777)!.text).toContain("አልተገናኘም");
  });

  it("/stock, /open, /branches and /help", async () => {
    await privateMessage(OWNER_CHAT, "/stock").expect(200);
    expect(sentTo(OWNER_CHAT).some((m) => m.text.includes("Milk"))).toBe(true);
    await privateMessage(OWNER_CHAT, "/open").expect(200);
    await privateMessage(OWNER_CHAT, "/branches").expect(200);
    expect(sentTo(OWNER_CHAT).some((m) => m.text.includes("Today by branch") && m.text.includes("All branches"))).toBe(true);
    await privateMessage(OWNER_CHAT, "/help").expect(200);
    expect(lastTo(OWNER_CHAT)!.text).toContain("/today");
  });

  it("sales questions in a group get the group help instead", async () => {
    await groupMessage(STAFF_GROUP, "/today@QrCafeTestBot").expect(200);
    expect(lastTo(STAFF_GROUP)!.text).toContain("This group gets alerts");
    // A command for another bot is ignored.
    clearCalls();
    await groupMessage(STAFF_GROUP, "/today@SomeOtherBot").expect(200);
    expect(sentTo(STAFF_GROUP)).toHaveLength(0);
  });

  it("the language button switches the chat to Amharic", async () => {
    await privateMessage(OWNER_CHAT, "/language").expect(200);
    const am = lastTo(OWNER_CHAT)!.reply_markup.inline_keyboard[0][1].callback_data;
    await press(OWNER_CHAT, OWNER_CHAT, am).expect(200);
    expect((await linkFor(OWNER_CHAT)).language).toBe("am");
    await privateMessage(OWNER_CHAT, "/today").expect(200);
    expect(lastTo(OWNER_CHAT)!.text).toMatch(/የዛሬ ሽያጭ/);
    await press(OWNER_CHAT, OWNER_CHAT, "lang:en").expect(200);
  });

  it("only a group admin can /stop the group", async () => {
    await groupMessage(STAFF_GROUP, "/stop", 555).expect(200);
    expect(lastTo(STAFF_GROUP)!.text).toContain("Only a group admin");
    expect((await linkFor(STAFF_GROUP)).is_active).toBe(true);
    groupAdmins.add(556);
    await groupMessage(STAFF_GROUP, "/stop", 556).expect(200);
    expect((await linkFor(STAFF_GROUP)).is_active).toBe(false);
  });

  it("a chat that blocked the bot is switched off, with the reason shown", async () => {
    blocked.add(String(MANAGER_CHAT));
    const link = await linkFor(MANAGER_CHAT);
    const res = await asManager(http().post(`/api/telegram/links/${link.id}/test`)).expect(201);
    expect(res.body.data.ok).toBe(false);
    const after = await linkFor(MANAGER_CHAT);
    expect(after.is_active).toBe(false);
    expect(after.last_error).toContain("blocked");
    blocked.delete(String(MANAGER_CHAT));
  });

  it("removing a chat says goodbye and forgets it", async () => {
    const link = await linkFor(KITCHEN_GROUP);
    await asOwner(http().delete(`/api/telegram/links/${link.id}`)).expect(200);
    expect(lastTo(KITCHEN_GROUP)!.text).toContain("no longer get alerts");
    expect(await linkFor(KITCHEN_GROUP)).toBeUndefined();
  });

  it("forgets old 'sent' entries", async () => {
    await db.insert(telegramSent).values({ key: "old:test", created_at: new Date(Date.now() - 60 * 86_400_000) });
    await app.get(TelegramLinksService).cleanup();
    expect(await db.select().from(telegramSent).where(eq(telegramSent.key, "old:test"))).toHaveLength(0);
  });
});
