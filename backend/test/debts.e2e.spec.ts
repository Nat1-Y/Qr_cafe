// Debts page: what each company owes, and taking a payment for it. A payment
// goes on the company's account, then its unpaid orders are marked paid,
// oldest first, as far as the money goes.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { orders, organizations, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let ownerToken: string;
const http = () => request(app.getHttpServer());
const as = (r: request.Test, token = ownerToken) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", A.branchId);

async function signIn(role: string) {
  const username = `debt-${role}-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: A.businessId,
    name: role,
    username,
    password_hash: await hash("debt-pass", 4),
    role,
    is_active: true,
  } as any);
  return (await http().post("/api/auth/login").send({ username, password: "debt-pass" }).expect(201)).body.token
    .access_token as string;
}

async function addOrder(orgId: string, total: number, minutesAgo: number, extra: Record<string, unknown> = {}) {
  const [o] = await db
    .insert(orders)
    .values({
      business_id: A.businessId,
      branch_id: A.branchId,
      organization_id: orgId,
      status: "pending",
      total_amount: total,
      created_at: new Date(Date.now() - minutesAgo * 60_000),
      ...extra,
    } as any)
    .returning();
  return o.id as string;
}

const company = (body: any, id: string) => body.data.companies.find((c: any) => c.id === id);

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  ownerToken = await signIn("owner");
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Debts", () => {
  let orgId: string;
  let oldest: string;
  let middle: string;
  let newest: string;

  beforeAll(async () => {
    const [org] = await db
      .insert(organizations)
      .values({ business_id: A.businessId, branch_id: A.branchId, name: "Debt Test Co", credit_balance: "50" } as any)
      .returning();
    orgId = org.id;
    oldest = await addOrder(orgId, 100, 300);
    middle = await addOrder(orgId, 200, 200);
    newest = await addOrder(orgId, 300, 100);
    // Not counted: cancelled, or already paid.
    await addOrder(orgId, 999, 50, { status: "cancelled" });
    await addOrder(orgId, 999, 40, { payment_status: "paid" });
  });

  it("shows what the company owes: open orders minus its credit", async () => {
    const res = await as(http().get("/api/organizations/debts")).expect(200);
    expect(company(res.body, orgId)).toMatchObject({ open_orders: 3, open_total: 600, owes: 550, credit_left: 0 });
    expect(res.body.data.totals.owed).toBeGreaterThanOrEqual(550);
  });

  it("marks orders paid oldest first, as far as the money goes", async () => {
    // 50 credit + 260 paid = 310: covers 100 and 200, not the 300 one.
    const res = await as(http().post(`/api/organizations/${orgId}/debt-payment`))
      .send({ amount: 260, notes: "cash" })
      .expect(201);
    expect(res.body.data).toMatchObject({ paid_orders: 2, paid_orders_total: 300, owes: 290 });

    const status = async (id: string) =>
      (await db.select().from(orders).where(eq(orders.id, id)))[0].payment_status;
    expect(await status(oldest)).toBe("paid");
    expect(await status(middle)).toBe("paid");
    expect(await status(newest)).not.toBe("paid");

    const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId));
    expect(Number(org.credit_balance)).toBe(10);

    const list = await as(http().get(`/api/organizations/debts?since=${new Date(Date.now() - 86_400_000).toISOString()}`)).expect(200);
    expect(company(list.body, orgId)).toMatchObject({ open_orders: 1, owes: 290, paid_since: 260 });
    expect(company(list.body, orgId).last_payment_at).toBeTruthy();
  });

  it("paying more than owed pays everything and keeps the rest as credit", async () => {
    const res = await as(http().post(`/api/organizations/${orgId}/debt-payment`)).send({ amount: 400 }).expect(201);
    expect(res.body.data).toMatchObject({ paid_orders: 1, owes: 0, credit_left: 110 });
  });

  it("amount 0 with nothing to pay is refused", async () => {
    await as(http().post(`/api/organizations/${orgId}/debt-payment`)).send({ amount: 0 }).expect(400);
  });

  it("amount 0 uses credit already on the account", async () => {
    const id = await addOrder(orgId, 60, 5);
    const res = await as(http().post(`/api/organizations/${orgId}/debt-payment`)).send({ amount: 0 }).expect(201);
    expect(res.body.data).toMatchObject({ paid_orders: 1, credit_left: 50 });
    expect((await db.select().from(orders).where(eq(orders.id, id)))[0].payment_status).toBe("paid");
  });

  it("refuses a negative amount", async () => {
    await as(http().post(`/api/organizations/${orgId}/debt-payment`)).send({ amount: -5 }).expect(400);
  });
});
