// The sales report: paid orders only, money in whole birr, and every list
// (how it was paid, waiters, items) adds up to the same total.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { orders, order_items, organizations, payments, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
let token: string;
const http = () => request(app.getHttpServer());

type Pay = [method: string | null, amount: number, status?: string, at?: string];

async function order(
  f: BranchFixture,
  at: string,
  lines: Array<[item: keyof BranchFixture["items"], qty: number, price: number]>,
  o: Partial<typeof orders.$inferInsert> = {},
  pays: Pay[] = [],
) {
  const t = { business_id: f.businessId, branch_id: f.branchId };
  const id = randomUUID();
  const total = lines.reduce((s, [, q, p]) => s + q * p, 0);
  await db.insert(orders).values({
    ...t, id, status: "done", payment_status: "paid", total_amount: total,
    employee_id: f.waiterId, created_at: new Date(at), ...o,
  });
  await db.insert(order_items).values(
    lines.map(([item, quantity, unit_price]) => ({
      ...t, order_id: id, menu_item_id: f.items[item], quantity, unit_price, subtotal: quantity * unit_price,
    })),
  );
  for (const [method, amount, status = "paid", paidAt = at] of pays) {
    await db.insert(payments).values({
      ...t, order_id: id, amount, amount_cents: amount, payment_method: method, status,
      paid_at: new Date(paidAt), created_at: new Date(paidAt),
    });
  }
}

const report = async (from: string, to = from) =>
  (
    await http()
      .get(`/api/orders/z-report?start_date=${from}&end_date=${to}`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Branch-Id", A.branchId)
      .set("X-Device-Token", A.deviceToken)
      .expect(200)
  ).body.data.zReport;

beforeAll(async () => {
  ({ app } = await startApp());
  await resetRateLimits(app);
  A = await seedBranch({ name: "Report A" });
  B = await seedBranch({ name: "Report B" });
  const username = `zr-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: A.businessId, branch_id: A.branchId, name: "Boss", username,
    password_hash: await hash("zr-pass-1234", 4), role: "admin", is_active: true,
  });
  const res = await http().post("/api/auth/login").set("X-Device-Token", A.deviceToken).send({ username, password: "zr-pass-1234" });
  token = res.body.token.access_token;

  const [org] = await db
    .insert(organizations)
    .values({ business_id: A.businessId, branch_id: A.branchId, name: "Company" } as typeof organizations.$inferInsert)
    .returning();

  // 10 Dec in Addis Ababa (UTC+3).
  await order(A, "2026-12-10T08:00:00Z", [["macchiato", 2, 60], ["firfir", 1, 150]], {}, [["cash", 200], ["telebirr", 70]]);
  // A cashier's own order, paid after midnight: still this day's sale and payment.
  await order(A, "2026-12-10T20:50:00Z", [["macchiato", 1, 60]], { employee_id: null, cashier_id: A.cashierId, source: "cashier" }, [["Cash", 60, "paid", "2026-12-10T21:10:00Z"]]);
  // A guest's order with no payment row at all.
  await order(A, "2026-12-10T09:00:00Z", [["tea", 1, 35]], { employee_id: null, source: "qr" });
  // Not sales: waiting, cancelled (even if it was paid), company, other branch.
  await order(A, "2026-12-10T10:00:00Z", [["tea", 2, 35]], { status: "pending", payment_status: "pending" });
  await order(A, "2026-12-10T11:00:00Z", [["firfir", 1, 150]], { status: "cancelled", order_number: 77 }, [["cash", 150]]);
  await order(A, "2026-12-10T11:00:00Z", [["firfir", 5, 150]], { organization_id: org.id });
  await order(B, "2026-12-10T11:00:00Z", [["firfir", 9, 150]], {}, [["cash", 1350]]);
  // 00:30 on 11 Dec in Addis.
  await order(A, "2026-12-10T21:30:00Z", [["juice", 1, 45]], {}, [["cash", 45]]);
});

afterAll(async () => {
  await app.close();
  await pool.end();
});

it("counts only paid orders, in whole birr", async () => {
  const { summary } = await report("2026-12-10");
  expect(summary).toMatchObject({
    total_orders: 3, total_sales: 365, gross_sales: 365, net_sales: 365,
    unpaid: 70, unpaid_orders: 1, refunds: 150, cancelled_orders: 1,
  });
});

it("every list adds up to the total sales", async () => {
  const r = await report("2026-12-10");
  expect(r.payment_breakdown.map((p: any) => [p.method, p.amount, p.count])).toEqual([
    ["cash", 260, 2],
    ["telebirr", 70, 1],
    ["not_written", 35, 0],
  ]);
  expect(r.employee_activity.map((e: any) => [e.employee_name, e.orders_count, e.total_sales])).toEqual([
    ["Waiter W", 1, 270],
    ["Cashier C", 1, 60],
    ["QR guests", 1, 35],
  ]);
  expect(r.employee_activity[2].employee_id).toBeNull();
  expect(r.items).toEqual([
    { name: "Macchiato", quantity: 3, amount: 180 },
    { name: "Firfir", quantity: 1, amount: 150 },
    { name: "Spris tea", quantity: 1, amount: 35 },
  ]);
  expect(r.voided_transactions).toHaveLength(1);
  expect(r.voided_transactions[0]).toMatchObject({ order_number: 77, amount: 150, employee_name: "Waiter W" });
});

it("uses the café's own day, and adds days together", async () => {
  expect((await report("2026-12-11")).summary.total_sales).toBe(45);
  expect((await report("2026-12-10", "2026-12-11")).summary.total_sales).toBe(410);
});

it("shows zeros on a day with no orders", async () => {
  const r = await report("2026-12-01");
  expect(r.summary.total_sales).toBe(0);
  expect([r.payment_breakdown, r.employee_activity, r.items]).toEqual([[], [], []]);
});
