// Cash in: always open to the control person: he sees every cashier (CASH
// only, never telebirr or the bank), writes the bono and what he counted and
// taps "I received it". Nobody else can see or take it.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { expenses, notifications, orders, payments, users } from "../src/db/tables";
import { eq } from "drizzle-orm";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
let owner: string;
let ownerId: string;
let controlId: string;
let ownerB: string;
let control: string;
let fb: string;
let fbId: string;
let cashierTok: string;
let c1: string;
let c2: string;
const http = () => request(app.getHttpServer());
const as = (token: string, f: BranchFixture) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", f.branchId).set("X-Device-Token", f.deviceToken);

async function person(f: BranchFixture, role: string, name: string, branch = true) {
  const username = `ci-${role}-${randomUUID().slice(0, 8)}`;
  const [u] = await db
    .insert(users)
    .values({
      business_id: f.businessId,
      branch_id: branch ? f.branchId : null,
      name,
      username,
      password_hash: await hash("ci-pass-1234", 4),
      role,
      is_active: true,
    })
    .returning();
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", f.deviceToken)
    .send({ username, password: "ci-pass-1234" })
    .expect(201);
  return { id: u.id, token: res.body.token.access_token as string };
}

/** A paid order with one payment taken by `cashierId`. */
async function paid(f: BranchFixture, cashierId: string, amount: number, method = "cash", status = "completed") {
  const id = randomUUID();
  await db.insert(orders).values({
    id,
    business_id: f.businessId,
    branch_id: f.branchId,
    status,
    payment_status: "paid",
    total_amount: amount,
    type: "cafe",
  });
  await db.insert(payments).values({
    business_id: f.businessId,
    branch_id: f.branchId,
    order_id: id,
    amount,
    amount_cents: amount,
    payment_method: method,
    method,
    status: "paid",
    processed_by: cashierId,
    paid_at: new Date(),
  });
}

const today = (tok: string) => as(tok, A)(http().get("/api/cash-in/today")).expect(200).then((r) => r.body.data);

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  B = await seedBranch();
  ({ token: owner, id: ownerId } = await person(A, "owner", "Owner A", false));
  ownerB = (await person(B, "owner", "Owner B", false)).token;
  ({ token: control, id: controlId } = await person(A, "control_person", "Kebede Control"));
  ({ token: cashierTok, id: c1 } = await person(A, "cashier", "Abebe Cashier"));
  c2 = (await person(A, "cashier", "Sara Cashier")).id;
  ({ token: fb, id: fbId } = await person(A, "fb_manager", "Tigist FB"));
  // A business admin: sees the pages, but the money alerts are the owner's.
  await db.insert(users).values({
    business_id: A.businessId,
    name: "Admin A",
    username: `ci-badmin-${randomUUID().slice(0, 8)}`,
    password_hash: "x",
    role: "business_admin",
    is_active: true,
  });
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Cash in", () => {
  it("is always open to the control person; other staff can't see it at all", async () => {
    await paid(A, c1, 300);
    await paid(A, c1, 50, "telebirr");
    await paid(A, c2, 120);
    await paid(A, c2, 999, "cash", "cancelled");

    await as(cashierTok, A)(http().get("/api/cash-in/today")).expect(403);
    await as(cashierTok, A)(http().post("/api/cash-in/receive")).send({ cashier_id: c1, bono: 1, amount: 1 }).expect(403);
    await as(control, A)(http().put("/api/cash-in/switch")).send({ on: true }).expect(403);
    await as(control, A)(http().get("/api/cash-in/history")).expect(403);
    // And the money pages stay closed to them.
    await as(control, A)(http().get("/api/orders")).expect(403);
    await as(control, A)(http().get("/api/payments/history")).expect(403);
  });

  it("shows each cashier's cash only, then takes it one by one", async () => {
    // No owner switch needed: the control person sees every cashier at once.
    const open = await today(control);
    // The control person sees every cashier of the branch (also the branch's
    // own "Cashier C", who took no cash) but not the system amount until he counts.
    expect(open.cashiers.map((c: any) => c.cash)).toEqual([null, null, null]);
    expect(open.cashiers[0].name).toBe("Abebe Cashier");
    // The owner sees the amounts.
    const forOwner = await today(owner);
    const cash = Object.fromEntries(forOwner.cashiers.map((c: any) => [c.cashier_id, c.cash]));
    expect(cash).toEqual({ [c1]: 300, [c2]: 120, [A.cashierId]: 0 });

    await as(control, A)(http().post("/api/cash-in/receive")).send({ cashier_id: c1, bono: 300, amount: "" }).expect(400);
    // A bono line needs how many were sold.
    const halfBono = await as(control, A)(http().post("/api/cash-in/receive"))
      .send({ cashier_id: c1, amount: 290, bonos: [{ name: "1 kilo" }] })
      .expect(400);
    expect(halfBono.body.message).toBe("Write how many were sold for each bono.");
    const got = await as(control, A)(http().post("/api/cash-in/receive"))
      .send({
        cashier_id: c1,
        amount: "290",
        bonos: [
          { name: "1 kilo", count: 12, amount: "300" },
          { name: "Tibs", count: "2", amount: 10 },
        ],
      })
      .expect(201);
    expect(got.body.data.record.bonos).toEqual([
      { name: "1 kilo", count: 12, amount: 300 },
      { name: "Tibs", count: 2, amount: 10 },
    ]);
    // Now he sees the system amount: cash 10 short, bono 10 more than the system.
    expect(got.body.data.record.system_cash).toBe(300);
    expect(got.body.data.record.bono).toBe(310);
    expect(got.body.data.record.difference).toBe(-10);
    expect(got.body.data.record.bono_difference).toBe(10);
    expect(got.body.data.all_done).toBe(false);
    // Someone who is not a cashier here can't be chosen.
    await as(control, A)(http().post("/api/cash-in/receive")).send({ cashier_id: fbId, bono: 5, amount: 5 }).expect(400);

    // Cash taken after the handover shows up on its own.
    await paid(A, c1, 40);
    const after = await today(control);
    expect(Object.fromEntries((await today(owner)).cashiers.map((c: any) => [c.cashier_id, c.cash]))).toEqual({
      [c1]: 40,
      [c2]: 120,
      [A.cashierId]: 0,
    });
    expect(after.received).toHaveLength(1);

    await as(control, A)(http().post("/api/cash-in/receive")).send({ cashier_id: c2, bono: 120, amount: 120 }).expect(201);
    const last = await as(control, A)(http().post("/api/cash-in/receive"))
      .send({ cashier_id: c1, bono: 40, amount: 40 })
      .expect(201);
    expect(last.body.data.all_done).toBe(true);

    // The owner and the F&B manager hear about each handover, with the bono.
    const rings = await db.select().from(notifications).where(eq(notifications.kind, "cash_in"));
    expect(new Set(rings.map((n) => n.user_id))).toEqual(new Set([ownerId, fbId]));
    const first = rings.find((n) => n.user_id === ownerId && n.title.includes("Abebe") && n.title.includes("290"));
    expect(first?.title).toBe("Kebede Control took 290 ETB cash from Abebe Cashier");
    expect(first?.body).toBe("Bono 310 ETB (1 kilo × 12, Tibs × 2) · System 300 ETB · Cash 10 ETB short");
    expect(first?.link).toBe("/dashboard/control-report");

    // All taken: the cashiers stay listed, nothing owed.
    const done = await today(owner);
    expect(done.cashiers.map((c: any) => c.cash)).toEqual([0, 0, 0]);
    // A cashier with nothing in the system can still hand over bono money.
    const extra = await as(control, A)(http().post("/api/cash-in/receive"))
      .send({ cashier_id: c2, amount: 20, bonos: [{ name: "Tibs", count: 1, amount: 20 }] })
      .expect(201);
    expect(extra.body.data.record.system_cash).toBe(0);
    expect(extra.body.data.record.difference).toBe(20);
  });

  it("the owner and the F&B manager see every handover and the money short", async () => {
    const h = await as(owner, A)(http().get("/api/cash-in/history")).expect(200);
    expect(h.body.data.records).toHaveLength(4);
    expect(h.body.data.system_cash).toBe(460);
    expect(h.body.data.received).toBe(470);
    expect(h.body.data.difference).toBe(10);
    const forFb = await as(fb, A)(http().get("/api/cash-in/history")).expect(200);
    expect(forFb.body.data.received).toBe(470);
    // Other staff still can't.
    await as(cashierTok, A)(http().get("/api/cash-in/history")).expect(403);
    await as(cashierTok, A)(http().get("/api/cash-in/control-expenses")).expect(403);
    await as(control, A)(http().get("/api/cash-in/control-expenses")).expect(403);

    // Another business sees none of it.
    const other = await as(ownerB, B)(http().get("/api/cash-in/history")).expect(200);
    expect(other.body.data.records).toEqual([]);
  });

  it("the control person writes small expenses; the owner and the F&B manager get the alert", async () => {
    await as(control, A)(http().post("/api/cash-in/expenses")).send({ what: "", amount: 50 }).expect(400);
    await as(control, A)(http().post("/api/cash-in/expenses")).send({ what: "Nails", amount: 0 }).expect(400);
    await as(cashierTok, A)(http().post("/api/cash-in/expenses")).send({ what: "Nails", amount: 50 }).expect(403);

    await as(control, A)(http().post("/api/cash-in/expenses")).send({ what: "Broker", amount: "1,500" }).expect(201);
    const saved = await as(control, A)(http().post("/api/cash-in/expenses")).send({ what: "Nails", amount: 45.5 }).expect(201);
    expect(saved.body.data.amount).toBe(45.5);

    const mine = await as(control, A)(http().get("/api/cash-in/expenses")).expect(200);
    expect(mine.body.data.total).toBe(1545.5);
    expect(mine.body.data.expenses.map((e: any) => e.what)).toEqual(["Nails", "Broker"]);
    // Still no way into the owner's Expenses list.
    await as(control, A)(http().get("/api/expenses")).expect(403);

    // The owner has them in Expenses (so Profit counts them) and in the bell.
    const list = await as(owner, A)(http().get("/api/expenses")).expect(200);
    expect(list.body.data.expenses.filter((e: any) => e.recorded_by === controlId)).toHaveLength(2);
    const bell = await db.select().from(notifications).where(eq(notifications.kind, "expense"));
    // Not the business admin: only the owner and the F&B manager.
    expect(new Set(bell.map((n) => n.user_id))).toEqual(new Set([ownerId, fbId]));
    expect(bell.filter((n) => n.user_id === fbId).map((n) => n.title).sort()).toEqual(
      ["Kebede Control paid 1,500 ETB", "Kebede Control paid 45.50 ETB"].sort(),
    );
  });

  it("the control person fixes an expense he wrote wrong; the owner and F&B see what it was", async () => {
    const mine = await as(control, A)(http().get("/api/cash-in/expenses")).expect(200);
    const nails = mine.body.data.expenses.find((e: any) => e.what === "Nails");

    // Others can't change it, and bad input is refused.
    await as(cashierTok, A)(http().put(`/api/cash-in/expenses/${nails.id}`)).send({ what: "x", amount: 1 }).expect(403);
    await as(fb, A)(http().put(`/api/cash-in/expenses/${nails.id}`)).send({ what: "x", amount: 1 }).expect(403);
    await as(control, A)(http().put(`/api/cash-in/expenses/${nails.id}`)).send({ what: "Nails", amount: 0 }).expect(400);
    await as(control, A)(http().put(`/api/cash-in/expenses/${randomUUID()}`)).send({ what: "x", amount: 1 }).expect(404);
    // Another business can't reach it.
    await as(ownerB, B)(http().put(`/api/cash-in/expenses/${nails.id}`)).send({ what: "x", amount: 1 }).expect(404);

    const fixed = await as(control, A)(http().put(`/api/cash-in/expenses/${nails.id}`))
      .send({ what: "Nails and glue", amount: "54.50" })
      .expect(200);
    expect(fixed.body.data.amount).toBe(54.5);
    expect(fixed.body.data.what).toBe("Nails and glue");
    expect(fixed.body.data.edits).toEqual([
      expect.objectContaining({ old_what: "Nails", old_amount: 45.5, by_name: "Kebede Control" }),
    ]);
    // Saving the same again changes nothing and rings nobody.
    await as(control, A)(http().put(`/api/cash-in/expenses/${nails.id}`)).send({ what: "Nails and glue", amount: 54.5 }).expect(200);

    const after = await as(control, A)(http().get("/api/cash-in/expenses")).expect(200);
    expect(after.body.data.total).toBe(1554.5);

    const rings = (await db.select().from(notifications).where(eq(notifications.kind, "expense"))).filter((n) =>
      n.title.includes("changed"),
    );
    expect(new Set(rings.map((n) => n.user_id))).toEqual(new Set([ownerId, fbId]));
    expect(rings).toHaveLength(2);
    expect(rings[0].title).toBe("Kebede Control changed an expense");
    expect(rings[0].body).toBe("Was: Nails 45.50 ETB. Now: Nails and glue 54.50 ETB");

    // The owner's Expenses has the new amount (so Profit counts it right).
    const list = await as(owner, A)(http().get("/api/expenses")).expect(200);
    const row = list.body.data.expenses.find((e: any) => e.id === nails.id);
    expect(Number(row.amount) + Number(row.amount_cents ?? 0) / 100).toBeCloseTo(54.5);

    // The owner and the F&B manager see all his expenses with the change.
    for (const tok of [owner, fb]) {
      const seen = await as(tok, A)(http().get("/api/cash-in/control-expenses")).expect(200);
      expect(seen.body.data.total).toBe(1554.5);
      const x = seen.body.data.expenses.find((e: any) => e.id === nails.id);
      expect(x.by_name).toBe("Kebede Control");
      expect(x.edits[0]).toEqual(expect.objectContaining({ old_what: "Nails", old_amount: 45.5 }));
    }
    const other = await as(ownerB, B)(http().get("/api/cash-in/control-expenses")).expect(200);
    expect(other.body.data.expenses).toEqual([]);
  });

  it("only today's expenses can be changed by the control person", async () => {
    const mine = await as(control, A)(http().get("/api/cash-in/expenses")).expect(200);
    const broker = mine.body.data.expenses.find((e: any) => e.what === "Broker");
    await db.update(expenses).set({ created_at: new Date(Date.now() - 3 * 86_400_000) }).where(eq(expenses.id, broker.id));
    const late = await as(control, A)(http().put(`/api/cash-in/expenses/${broker.id}`)).send({ what: "Broker", amount: 1 }).expect(403);
    expect(late.body.message).toBe("You can change only today's expenses.");
    // The owner still can.
    await as(owner, A)(http().put(`/api/cash-in/expenses/${broker.id}`)).send({ what: "Broker", amount: 1400 }).expect(200);
  });
});
