// Cash in: after closing the owner opens it; the control person then sees each
// cashier's CASH (never telebirr or the bank), counts it and taps "I received
// it". Nobody else can see or take it.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { notifications, orders, payments, users } from "../src/db/tables";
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
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Cash in", () => {
  it("only the owner opens it; other staff can't see it at all", async () => {
    await paid(A, c1, 300);
    await paid(A, c1, 50, "telebirr");
    await paid(A, c2, 120);
    await paid(A, c2, 999, "cash", "cancelled");

    const closed = await today(control);
    expect(closed.switch.on).toBe(false);
    expect(closed.cashiers).toEqual([]);

    await as(cashierTok, A)(http().get("/api/cash-in/today")).expect(403);
    await as(cashierTok, A)(http().post("/api/cash-in/receive")).send({ cashier_id: c1, bono: 1, amount: 1 }).expect(403);
    await as(control, A)(http().put("/api/cash-in/switch")).send({ on: true }).expect(403);
    await as(control, A)(http().get("/api/cash-in/history")).expect(403);
    // While closed the control person can't take cash either.
    await as(control, A)(http().post("/api/cash-in/receive")).send({ cashier_id: c1, bono: 300, amount: 300 }).expect(403);
    // And the money pages stay closed to them.
    await as(control, A)(http().get("/api/orders")).expect(403);
    await as(control, A)(http().get("/api/payments/history")).expect(403);
  });

  it("shows each cashier's cash only, then takes it one by one", async () => {
    const on = await as(owner, A)(http().put("/api/cash-in/switch")).send({ on: true }).expect(200);
    expect(on.body.data.on).toBe(true);

    const open = await today(control);
    expect(open.switch.on).toBe(true);
    // The control person sees the cashiers but not the system amount until he counts.
    expect(open.cashiers.map((c: any) => c.cash)).toEqual([null, null]);
    expect(open.cashiers[0].name).toBe("Abebe Cashier");
    // The owner sees the amounts.
    const forOwner = await today(owner);
    const cash = Object.fromEntries(forOwner.cashiers.map((c: any) => [c.cashier_id, c.cash]));
    expect(cash).toEqual({ [c1]: 300, [c2]: 120 });

    await as(control, A)(http().post("/api/cash-in/receive")).send({ cashier_id: c1, bono: 300, amount: "" }).expect(400);
    // The bono amount must be written too.
    const noBono = await as(control, A)(http().post("/api/cash-in/receive")).send({ cashier_id: c1, amount: 290 }).expect(400);
    expect(noBono.body.message).toBe("Write the bono amount.");
    const got = await as(control, A)(http().post("/api/cash-in/receive"))
      .send({ cashier_id: c1, bono: "310", amount: "290" })
      .expect(201);
    // Now he sees the system amount: cash 10 short, bono 10 more than the system.
    expect(got.body.data.record.system_cash).toBe(300);
    expect(got.body.data.record.bono).toBe(310);
    expect(got.body.data.record.difference).toBe(-10);
    expect(got.body.data.record.bono_difference).toBe(10);
    expect(got.body.data.all_done).toBe(false);
    await as(control, A)(http().post("/api/cash-in/receive")).send({ cashier_id: c1, bono: 5, amount: 5 }).expect(400);

    // Cash taken after the handover shows up on its own.
    await paid(A, c1, 40);
    const after = await today(control);
    expect(Object.fromEntries((await today(owner)).cashiers.map((c: any) => [c.cashier_id, c.cash]))).toEqual({ [c1]: 40, [c2]: 120 });
    expect(after.received).toHaveLength(1);

    await as(control, A)(http().post("/api/cash-in/receive")).send({ cashier_id: c2, bono: 120, amount: 120 }).expect(201);
    const last = await as(control, A)(http().post("/api/cash-in/receive"))
      .send({ cashier_id: c1, bono: 40, amount: 40 })
      .expect(201);
    expect(last.body.data.all_done).toBe(true);

    // All taken: the switch is off again until the owner opens it.
    const done = await today(control);
    expect(done.switch.on).toBe(false);
    expect(done.cashiers).toEqual([]);
  });

  it("the owner sees every handover and the money short", async () => {
    const h = await as(owner, A)(http().get("/api/cash-in/history")).expect(200);
    expect(h.body.data.records).toHaveLength(3);
    expect(h.body.data.system_cash).toBe(460);
    expect(h.body.data.received).toBe(450);
    expect(h.body.data.difference).toBe(-10);

    // Another business sees none of it.
    const other = await as(ownerB, B)(http().get("/api/cash-in/history")).expect(200);
    expect(other.body.data.records).toEqual([]);
  });

  it("the control person writes small expenses; only the owner gets the alert", async () => {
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
    expect(bell.map((n) => n.user_id).every((id) => id === ownerId)).toBe(true);
    expect(bell.map((n) => n.title).sort()).toEqual(["Kebede Control paid 1,500 ETB", "Kebede Control paid 45.50 ETB"].sort());
  });
});
