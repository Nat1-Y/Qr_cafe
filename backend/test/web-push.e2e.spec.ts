// Alerts on phones while the web app is closed: turning them on and off, who
// gets what, in which language, and what happens when a phone is gone.
import request from "supertest";
import { createECDH, randomBytes, randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import webpush from "web-push";
import { db, pool } from "../src/db/drizzle";
import { platformSettings, users, webPushDevices } from "../src/db/tables";
import { NotificationsService } from "../src/modules/notifications/notifications.service";
import { OrdersGateway } from "../src/modules/order/orders.gateway";
import { WebPushService, isPushAddress } from "../src/modules/web-push/web-push.service";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
const http = () => request(app.getHttpServer());
const sent: Array<{ to: string; message: Record<string, string>; ttl: number }> = [];
let answer: number = 201;

type Person = { id: string; token: string };
async function person(at: BranchFixture, role: string): Promise<Person> {
  const id = randomUUID();
  const username = `push-${role}-${id.slice(0, 8)}`;
  await db.insert(users).values({
    id,
    business_id: at.businessId,
    branch_id: role === "owner" ? null : at.branchId,
    name: role,
    username,
    password_hash: await hash("push-pass-1234", 4),
    role,
    is_active: true,
  });
  const res = await http().post("/api/auth/login").set("X-Device-Token", at.deviceToken).send({ username, password: "push-pass-1234" }).expect(201);
  return { id, token: res.body.token.access_token };
}

function browser() {
  const ecdh = createECDH("prime256v1");
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`,
    keys: { p256dh: ecdh.generateKeys().toString("base64url"), auth: randomBytes(16).toString("base64url") },
  };
}
const post = (p: Person, path: string, body: object) =>
  http().post(`/api/notifications/${path}`).set("Authorization", `Bearer ${p.token}`).send(body);

async function turnOn(p: Person, app: string, language = "en") {
  const b = browser();
  await post(p, "phones", { ...b, app, language }).expect(201);
  return b.endpoint;
}
const phones = () => app.get(WebPushService).settle();
const alert = (at: BranchFixture, key = randomUUID()) => ({
  businessId: at.businessId,
  branchId: at.branchId,
  kind: "buying" as const,
  title: "Goods are late: PO-0007",
  body: null,
  link: "/dashboard/buying/orders/7",
  key,
});

beforeAll(async () => {
  jest.spyOn(webpush, "sendNotification").mockImplementation(async (sub, payload, options) => {
    if (answer >= 300) throw Object.assign(new Error("push service said no"), { statusCode: answer });
    sent.push({ to: sub.endpoint, message: JSON.parse(String(payload)), ttl: Number(options?.TTL) });
    return { statusCode: answer, body: "", headers: {} };
  });
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  B = await seedBranch();
});
beforeEach(() => {
  sent.length = 0;
  answer = 201;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Phone alerts", () => {
  it("only signed-in people can use it, and the key stays the same", async () => {
    await http().get("/api/notifications/phone-key").set("X-Device-Token", A.deviceToken).expect(401);
    const p = await person(A, "admin");
    const key = async () => (await http().get("/api/notifications/phone-key").set("Authorization", `Bearer ${p.token}`).expect(200)).body.data.key;
    const first = await key();
    expect(Buffer.from(first, "base64url")).toHaveLength(65);
    expect(await key()).toBe(first);
    // The private half is saved locked, never as plain text.
    const [row] = await db.select().from(platformSettings).where(eq(platformSettings.key, "web_push_keys"));
    expect(JSON.stringify(row.value)).not.toContain("privateKey");
  });

  it("refuses addresses that are not a phone maker's push service", async () => {
    for (const bad of [
      "http://fcm.googleapis.com/x",
      "https://localhost/x",
      "https://169.254.169.254/latest",
      "https://fcm.googleapis.com.evil.test/x",
      "https://fcm.googleapis.com:8443/x",
      "https://user@fcm.googleapis.com/x",
      "https://evilpush.apple.com/x",
      "nonsense",
    ]) {
      expect(isPushAddress(bad)).toBe(false);
    }
    expect(isPushAddress("https://web.push.apple.com/abc")).toBe(true);
    expect(isPushAddress("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
    const p = await person(A, "admin");
    await post(p, "phones", { ...browser(), endpoint: "https://localhost/x" }).expect(400);
    await post(p, "phones", { ...browser(), keys: { p256dh: "AAAA", auth: "AAAA" } }).expect(400);
  });

  it("a bell alert goes to that person's phones once, in the phone's language", async () => {
    const p = await person(A, "admin");
    const other = await person(A, "admin");
    const en = await turnOn(p, "dashboard", "en");
    const am = await turnOn(p, "waiter", "am");
    await turnOn(other, "dashboard");
    const a = alert(A);
    await app.get(NotificationsService).push([p.id], a);
    await app.get(NotificationsService).push([p.id], a);
    await phones();
    expect(sent).toHaveLength(2);
    expect(sent.find((s) => s.to === en)?.message).toMatchObject({ title: "Goods are late: PO-0007", url: "/dashboard/buying/orders/7" });
    expect(sent.find((s) => s.to === am)?.message).toMatchObject({ title: "እቃው ዘግይቷል፦ PO-0007", url: "/waiter" });
    expect(sent[0].ttl).toBe(3 * 24 * 3600);
  });

  it("a shared phone belongs to the last person; turning off stops it", async () => {
    const first = await person(A, "admin");
    const second = await person(A, "admin");
    const b = browser();
    await post(first, "phones", { ...b, app: "dashboard", language: "en" }).expect(201);
    await post(second, "phones", { ...b, app: "dashboard", language: "en" }).expect(201);
    await app.get(NotificationsService).push([first.id], alert(A));
    await phones();
    expect(sent).toHaveLength(0);
    // Only its own person can turn it off.
    await post(first, "phones/remove", { endpoint: b.endpoint }).expect(201);
    await app.get(NotificationsService).push([second.id], alert(A));
    await phones();
    expect(sent).toHaveLength(1);
    await post(second, "phones/remove", { endpoint: b.endpoint }).expect(201);
    await app.get(NotificationsService).push([second.id], alert(A));
    await phones();
    expect(sent).toHaveLength(1);
  });

  it("a tablet that keeps several people rings for each of them, never for another business", async () => {
    const keeper = await person(A, "storekeeper");
    const tablet = await person(A, "admin");
    const stranger = await person(B, "admin");
    const b = browser();
    await post(keeper, "phones", { ...b, app: "dashboard", language: "en", shared: true }).expect(201);
    await post(tablet, "phones", { ...b, app: "kitchen", language: "en", shared: true }).expect(201);
    await app.get(NotificationsService).push([keeper.id], alert(A));
    await app.get(NotificationsService).push([tablet.id], alert(A));
    await phones();
    expect(sent).toHaveLength(2);
    // One of them signs out: only their alerts stop.
    await post(keeper, "phones/remove", { endpoint: b.endpoint }).expect(201);
    sent.length = 0;
    await app.get(NotificationsService).push([keeper.id], alert(A));
    await app.get(NotificationsService).push([tablet.id], alert(A));
    await phones();
    expect(sent).toHaveLength(1);
    // Someone of another business takes the address over completely.
    await post(stranger, "phones", { ...b, app: "dashboard", language: "en", shared: true }).expect(201);
    expect(await db.select().from(webPushDevices).where(eq(webPushDevices.endpoint, b.endpoint))).toHaveLength(1);
  });

  it("someone switched off by the owner gets nothing", async () => {
    const p = await person(A, "admin");
    await turnOn(p, "dashboard");
    await db.update(users).set({ is_active: false }).where(eq(users.id, p.id));
    await app.get(NotificationsService).push([p.id], alert(A));
    await phones();
    expect(sent).toHaveLength(0);
  });

  it("forgets a phone that is gone, keeps one after a passing problem", async () => {
    const p = await person(A, "admin");
    const endpoint = await turnOn(p, "dashboard");
    const saved = () => db.select().from(webPushDevices).where(eq(webPushDevices.endpoint, endpoint));
    answer = 503;
    await app.get(NotificationsService).push([p.id], alert(A));
    await phones();
    expect(await saved()).toHaveLength(1);
    answer = 410;
    await app.get(NotificationsService).push([p.id], alert(A));
    await phones();
    expect(await saved()).toHaveLength(0);
  });

  it("the test button reaches only your own phone", async () => {
    const p = await person(A, "admin");
    const other = await person(A, "admin");
    const endpoint = await turnOn(p, "dashboard");
    await post(other, "phones/test", { endpoint }).expect(400);
    expect(sent).toHaveLength(0);
    await post(p, "phones/test", { endpoint }).expect(201);
    expect(sent[0]).toMatchObject({ to: endpoint, message: { kind: "test", title: "Phone alerts work" } });
  });

  it("QR orders and guest calls go to the cashiers and the table's own waiter", async () => {
    const cashier = await turnOn(await person(B, "cashier"), "cashier");
    const mine = await person(B, "waiter");
    const waiter = await turnOn(mine, "waiter");
    await turnOn(await person(B, "waiter"), "waiter");
    await turnOn(await person(B, "owner"), "dashboard");
    await turnOn(await person(A, "cashier"), "cashier");
    const gateway = app.get(OrdersGateway);
    const order = { id: randomUUID(), source: "qr", order_number: 12, table_number: 5, waiter_id: mine.id };

    gateway.notifyNewOrder(B.branchId, order);
    gateway.notifyNewOrder(B.branchId, order);
    gateway.notifyNewOrder(B.branchId, { ...order, id: randomUUID(), source: "pos" });
    await phones();
    expect(sent.map((s) => s.to).sort()).toEqual([cashier, waiter].sort());
    expect(sent[0].message).toMatchObject({ kind: "qr_order", title: "New QR order #12", body: "Table 5" });

    sent.length = 0;
    gateway.notifyAssist(B.branchId, { id: randomUUID(), type: "call_waiter", table_number: 5, waiter_id: mine.id, waiter_name: null, order_numbers: [] });
    await phones();
    expect(sent.map((s) => s.to).sort()).toEqual([cashier, waiter].sort());
    expect(sent[0]).toMatchObject({ ttl: 600, message: { title: "Table 5 is calling a waiter" } });
  });
});
