// Waiter wallet: the owner sets money per item; a waiter earns it for each
// item on orders the cashier marked paid; the owner pays it out. Waiters see
// only their own wallet; other staff can't see or change anyone's.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { order_items, orders, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
let owner: string;
let ownerB: string;
let waiter: string;
let waiterId: string;
let waiter2Id: string;
let cashier: string;
const http = () => request(app.getHttpServer());
const as = (token: string, f: BranchFixture) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", f.branchId).set("X-Device-Token", f.deviceToken);

async function person(f: BranchFixture, role: string, name: string, branch = true) {
  const username = `ww-${role}-${randomUUID().slice(0, 8)}`;
  const [u] = await db
    .insert(users)
    .values({
      business_id: f.businessId,
      branch_id: branch ? f.branchId : null,
      name,
      username,
      password_hash: await hash("ww-pass-1234", 4),
      role,
      is_active: true,
    })
    .returning();
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", f.deviceToken)
    .send({ username, password: "ww-pass-1234" })
    .expect(201);
  return { id: u.id, token: res.body.token.access_token as string };
}

/** An order by `waiterId` with the lines given. */
async function order(
  f: BranchFixture,
  waiterId: string,
  lines: { item: string; qty: number }[],
  state: { status?: string; payment_status?: string | null } = {},
) {
  const id = randomUUID();
  await db.insert(orders).values({
    id,
    business_id: f.businessId,
    branch_id: f.branchId,
    waiter_id: waiterId,
    employee_id: waiterId,
    status: state.status ?? "completed",
    payment_status: state.payment_status === undefined ? "paid" : state.payment_status,
    total_amount: 0,
    type: "cafe",
  });
  await db.insert(order_items).values(
    lines.map((l) => ({
      business_id: f.businessId,
      branch_id: f.branchId,
      order_id: id,
      menu_item_id: l.item,
      quantity: l.qty,
      unit_price: 10,
    })),
  );
  return id;
}

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  B = await seedBranch();
  owner = (await person(A, "owner", "Owner A", false)).token;
  ownerB = (await person(B, "owner", "Owner B", false)).token;
  ({ token: waiter, id: waiterId } = await person(A, "cafe_waiter", "Abebe Waiter"));
  waiter2Id = (await person(A, "cafe_waiter", "Sara Waiter")).id;
  cashier = (await person(A, "cashier", "Cashier C")).token;
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Waiter wallet", () => {
  let payoutId: string;

  it("only the owner sets money per item", async () => {
    await as(cashier, A)(http().get("/api/waiter-wallet/rewards")).expect(403);
    await as(cashier, A)(http().put("/api/waiter-wallet/rewards")).send({ rewards: {} }).expect(403);
    await as(owner, A)(http().put("/api/waiter-wallet/rewards"))
      .send({ rewards: { [A.items.macchiato]: -1 } })
      .expect(400);
    // Another branch's item is refused.
    await as(owner, A)(http().put("/api/waiter-wallet/rewards"))
      .send({ rewards: { [B.items.macchiato]: 5 } })
      .expect(400);

    const res = await as(owner, A)(http().put("/api/waiter-wallet/rewards"))
      .send({ rewards: { [A.items.macchiato]: 2, [A.items.firfir]: "100", [A.items.tea]: "" } })
      .expect(200);
    const byId = new Map(res.body.data.items.map((i: any) => [i.id, i.reward]));
    expect(byId.get(A.items.macchiato)).toBe(2);
    expect(byId.get(A.items.firfir)).toBe(100);
    expect(byId.get(A.items.tea)).toBe(0);
    expect(res.body.data.since).toBe(res.body.data.today);
  });

  it("counts only paid, not cancelled orders", async () => {
    await order(A, waiterId, [{ item: A.items.macchiato, qty: 3 }, { item: A.items.firfir, qty: 1 }]); // 6 + 100
    await order(A, waiterId, [{ item: A.items.juice, qty: 4 }]); // no money set
    await order(A, waiterId, [{ item: A.items.firfir, qty: 1 }], { payment_status: "pending" }); // not paid yet
    await order(A, waiterId, [{ item: A.items.firfir, qty: 1 }], { status: "cancelled" }); // cancelled
    await order(A, waiter2Id, [{ item: A.items.macchiato, qty: 5 }]); // Sara: 10

    const mine = await as(waiter, A)(http().get("/api/waiter-wallet/me")).expect(200);
    expect(mine.body.data).toMatchObject({ balance: 106, earned_today: 106, earned_total: 106, paid_total: 0 });
    expect(mine.body.data.items).toEqual([
      expect.objectContaining({ id: A.items.firfir, qty: 1, earned: 100 }),
      expect.objectContaining({ id: A.items.macchiato, qty: 3, earned: 6 }),
    ]);

    const all = await as(owner, A)(http().get("/api/waiter-wallet")).expect(200);
    const abebe = all.body.data.waiters.find((w: any) => w.id === waiterId);
    const sara = all.body.data.waiters.find((w: any) => w.id === waiter2Id);
    expect(abebe).toMatchObject({ name: "Abebe Waiter", balance: 106 });
    expect(sara).toMatchObject({ name: "Sara Waiter", balance: 10 });
    expect(all.body.data.totals.balance).toBe(116);
    expect(all.body.data.waiters[0].id).toBe(waiterId); // most money first
  });

  it("pays out, never more than the wallet has, and can take a payment back", async () => {
    const all = await as(owner, A)(http().get("/api/waiter-wallet")).expect(200);
    const id = all.body.data.waiters[0].id;

    await as(cashier, A)(http().post(`/api/waiter-wallet/waiters/${id}/payouts`)).send({ amount: 10 }).expect(403);
    await as(owner, A)(http().post(`/api/waiter-wallet/waiters/${id}/payouts`)).send({ amount: 107 }).expect(400);
    await as(owner, A)(http().post(`/api/waiter-wallet/waiters/${id}/payouts`)).send({ amount: 0 }).expect(400);

    const paid = await as(owner, A)(http().post(`/api/waiter-wallet/waiters/${id}/payouts`))
      .send({ amount: 100, note: "Cash" })
      .expect(201);
    payoutId = paid.body.data.payout.id;
    expect(paid.body.data.balance).toBe(6);

    const mine = await as(waiter, A)(http().get("/api/waiter-wallet/me")).expect(200);
    expect(mine.body.data).toMatchObject({ balance: 6, paid_total: 100 });
    expect(mine.body.data.payouts[0]).toMatchObject({ amount: 100, note: "Cash", by_name: "Owner A" });

    const detail = await as(owner, A)(http().get(`/api/waiter-wallet/waiters/${id}`)).expect(200);
    expect(detail.body.data.balance).toBe(6);

    await as(owner, A)(http().delete(`/api/waiter-wallet/payouts/${payoutId}`)).expect(200);
    const back = await as(waiter, A)(http().get("/api/waiter-wallet/me")).expect(200);
    expect(back.body.data.balance).toBe(106);
  });

  it("keeps branches apart", async () => {
    const other = await as(ownerB, B)(http().get("/api/waiter-wallet")).expect(200);
    expect(other.body.data.totals.balance).toBe(0);
    expect(other.body.data.has_rewards).toBe(false);
  });
});
