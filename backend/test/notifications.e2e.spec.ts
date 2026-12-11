// In-app alerts (the bell): who gets what from Buying, the cleaning list,
// guests' transfer payments, debts and staff fines — once each — and the
// signed-in person's own list (read, mark as read, nobody else's).
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import {
  debtEntries,
  debtPeople,
  housekeepingJobs,
  notifications,
  paymentIntents,
  staff_penalties,
  transferReceipts,
  users,
} from "../src/db/tables";
import { NotificationsWatcher } from "../src/modules/notifications/notifications-watcher.service";
import { TelegramReportsService } from "../src/modules/telegram/telegram-reports.service";
import { localParts } from "../src/modules/telegram/telegram-time";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, setBranchSetting, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let watcher: NotificationsWatcher;
const T: Record<string, string> = {};
const ID: Record<string, string> = {};
const http = () => request(app.getHttpServer());
const as = (token: string) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", A.branchId).set("X-Device-Token", A.deviceToken);

async function person(role: string, name: string, branch = true) {
  const id = randomUUID();
  const username = `bell-${role}-${id.slice(0, 8)}`;
  await db.insert(users).values({
    id,
    business_id: A.businessId,
    branch_id: branch ? A.branchId : null,
    name,
    username,
    password_hash: await hash("bell-pass-1234", 4),
    role,
    is_active: true,
  });
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", A.deviceToken)
    .send({ username, password: "bell-pass-1234" })
    .expect(201);
  ID[role] = id;
  return res.body.token.access_token as string;
}

async function bell(token: string) {
  return (await as(token)(http().get("/api/notifications")).expect(200)).body.data as {
    notifications: Array<{ id: string; kind: string; title: string; body: string | null; link: string | null; read: boolean }>;
  };
}

/** "HH:MM" a minute ago in the branch's own time, so a daily check is due now. */
async function justNow(): Promise<string> {
  const [branch] = (await app.get(TelegramReportsService).businessBranches(A.businessId)).filter((b) => b.id === A.branchId);
  const m = Math.max(0, localParts(new Date(), branch.timeZone).minute - 1);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  T.owner = await person("owner", "Owner A", false);
  T.manager = await person("admin", "Meron Manager");
  T.kitchen = await person("kitchen_staff", "Kebede Kitchen");
  T.buyer = await person("buyer", "Bekele Buyer");
  watcher = app.get(NotificationsWatcher);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Bell: Buying", () => {
  let reqId: string;

  it("a new request goes to the people who can approve it, once", async () => {
    const res = await as(T.kitchen)(http().post("/api/procurement/requests"))
      .send({ reason: "For the weekend", items: [{ name: "Paper cups", quantity: 500, unit: "piece" }] })
      .expect(201);
    reqId = res.body.data.request.id;
    await watcher.runOnce();
    await watcher.runOnce();

    for (const who of [T.manager, T.owner]) {
      const mine = (await bell(who)).notifications.filter((n) => n.kind === "buying");
      expect(mine).toHaveLength(1);
      expect(mine[0]).toMatchObject({ title: "Buying request PR-0001 waits for your OK", link: `/dashboard/buying/requests/${reqId}`, read: false });
      expect(mine[0].body).toContain("Kebede Kitchen");
    }
    expect((await bell(T.kitchen)).notifications).toHaveLength(0);
    expect((await bell(T.buyer)).notifications).toHaveLength(0);
  });

  it("sent back: the person who asked is told what to fix", async () => {
    await as(T.manager)(http().post(`/api/procurement/requests/${reqId}/decide`))
      .send({ decision: "send_back", note: "Ask for 300, not 500" })
      .expect(201);
    await watcher.runOnce();
    const [n] = (await bell(T.kitchen)).notifications;
    expect(n.title).toBe("Your buying request PR-0001 was sent back to you");
    expect(n.body).toContain("Fix this: Ask for 300, not 500");
    expect(n.body).toContain("Meron Manager");
  });

  it("sent again and approved: the asker and the buyer are told", async () => {
    await as(T.kitchen)(http().post(`/api/procurement/requests/${reqId}/edit`))
      .send({ items: [{ name: "Paper cups", quantity: 300, unit: "piece" }], send: true })
      .expect(201);
    await watcher.runOnce();
    const again = (await bell(T.manager)).notifications.filter((n) => n.title.includes("waits for your OK"));
    expect(again).toHaveLength(2);
    expect(again[0].body).toContain("sent it again");

    await as(T.manager)(http().post(`/api/procurement/requests/${reqId}/decide`)).send({ decision: "approve" }).expect(201);
    await watcher.runOnce();
    expect((await bell(T.kitchen)).notifications[0].title).toBe("Your buying request PR-0001 was approved");
    const forBuyer = (await bell(T.buyer)).notifications;
    expect(forBuyer).toHaveLength(1);
    expect(forBuyer[0].title).toBe("PR-0001 is approved. You can buy it now");
  });
});

describe("Bell: my list", () => {
  it("marks one or all as read, and only my own", async () => {
    const before = await bell(T.manager);
    const first = before.notifications[0];
    // Someone else can't mark my alert.
    await as(T.kitchen)(http().post("/api/notifications/read")).send({ ids: [first.id] }).expect(201);
    expect((await bell(T.manager)).notifications.find((n) => n.id === first.id)?.read).toBe(false);

    await as(T.manager)(http().post("/api/notifications/read")).send({ ids: [first.id] }).expect(201);
    const after = await bell(T.manager);
    expect(after.notifications.find((n) => n.id === first.id)?.read).toBe(true);
    expect(after.notifications.some((n) => !n.read)).toBe(true);

    await as(T.manager)(http().post("/api/notifications/read")).send({}).expect(201);
    expect((await bell(T.manager)).notifications.every((n) => n.read)).toBe(true);
  });

  it("a till with no signed-in person has no bell", async () => {
    await http().get("/api/notifications").set("X-Device-Token", A.deviceToken).expect(401);
  });
});

describe("Bell: cleaning, fines, transfers, debts", () => {
  it("at the check time, managers and cleaners hear about jobs not done", async () => {
    const cleaner = await person("housekeeping", "Hana Cleaner");
    const t = { business_id: A.businessId, branch_id: A.branchId };
    await db.insert(housekeepingJobs).values([
      { ...t, name: "Clean the toilets", place: "Toilets", how_often: "day" },
      { ...t, name: "Empty the bins", how_often: "day" },
    ]);
    await setBranchSetting(A, "telegram_housekeeping_time", await justNow());
    await watcher.runOnce();
    await watcher.runOnce();
    for (const who of [cleaner, T.manager]) {
      const hk = (await bell(who)).notifications.filter((n) => n.kind === "housekeeping");
      expect(hk).toHaveLength(1);
      expect(hk[0]).toMatchObject({ title: "2 cleaning jobs are not done", link: "/dashboard/housekeeping" });
      expect(hk[0].body).toContain("Clean the toilets");
    }
    expect((await bell(T.kitchen)).notifications.some((n) => n.kind === "housekeeping")).toBe(false);
  });

  it("a staff member is told about a fine written for them", async () => {
    await db.insert(staff_penalties).values({
      business_id: A.businessId,
      branch_id: A.branchId,
      employee_id: ID.kitchen_staff,
      severity: "fine",
      reason: "Broke two glasses.",
      amount: 150,
      recorded_by_name: "Meron Manager",
    });
    await watcher.runOnce();
    const fine = (await bell(T.kitchen)).notifications.find((n) => n.kind === "fine");
    expect(fine?.title).toBe("You got a fine");
    expect(fine?.body).toContain("Broke two glasses.");
    expect(fine?.body).toContain("150");
  });

  it("a guest whose transfer can't be checked: the cashier and the table's waiter are told", async () => {
    const [intent] = await db
      .insert(paymentIntents)
      .values({
        business_id: A.businessId,
        branch_id: A.branchId,
        provider: "transfer",
        amount_cents: 32000,
        status: "pending",
        checkout: { table_number: 7, waiter_id: A.waiterId },
      })
      .returning();
    const at = new Date().toISOString();
    await db.insert(transferReceipts).values({
      business_id: A.businessId,
      branch_id: A.branchId,
      intent_id: intent.id,
      method: "telebirr",
      attempts: [
        { at, method: "telebirr", reference: "AB1", reason: "We couldn't find that transaction." },
        { at, method: "telebirr", reference: "AB2", reason: "The money went to another account." },
      ],
    });
    await watcher.runOnce();
    const rows = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.branch_id, A.branchId), eq(notifications.kind, "transfer")));
    expect(rows.map((r) => r.user_id).sort()).toEqual(expect.arrayContaining([A.cashierId, A.waiterId, ID.admin]));
    expect(rows[0].title).toBe("Table 7 can't finish paying by telebirr");
    expect(rows[0].body).toContain("The money went to another account.");
  });

  it("once a day, the owner hears about people owing for 30 days", async () => {
    const [p] = await db
      .insert(debtPeople)
      .values({ business_id: A.businessId, branch_id: A.branchId, name: "Abebe" })
      .returning();
    await db.insert(debtEntries).values({
      business_id: A.businessId,
      branch_id: A.branchId,
      person_id: p.id,
      kind: "debt",
      amount: "1200",
      entry_date: new Date(Date.now() - 40 * 86_400_000),
    });
    await setBranchSetting(A, "telegram_open_from", await justNow());
    await watcher.runOnce();
    const d = (await bell(T.owner)).notifications.find((n) => n.kind === "debts");
    expect(d?.title).toContain("Abebe owes");
    expect(d?.body).toContain("owing for 40 days");
    expect((await bell(T.manager)).notifications.some((n) => n.kind === "debts")).toBe(false);
  });
});
