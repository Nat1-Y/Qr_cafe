import { describe, expect, it } from "vitest";
import { computeProfit, expenseAmount, rangeBounds, salesSplit, ymd } from "@/lib/profit";

const orders = [
  { id: "a", status: "paid", total_amount: "100", created_at: "2026-11-10T10:00:00" },
  { id: "b", status: "pending", total_amount: "50", created_at: "2026-11-10T11:00:00" },
  { id: "c", status: "pending", total_amount: "70", created_at: "2026-11-10T12:00:00" },
  { id: "d", status: "cancelled", total_amount: "999", created_at: "2026-11-10T12:00:00" },
  { id: "e", status: "paid", total_amount: "40", created_at: "2026-11-12T09:00:00" },
];
// Order "c" is paid through a payment row, not its own status.
const payments = [{ order_id: "c", status: "paid" }];
const expenses = [
  { amount: 30, expense_date: "2026-11-10" },
  { amount: 0, amount_cents: 550, expense_date: "2026-11-10" },
  { amount: 1000, expense_date: "2026-11-20" },
];

describe("profit", () => {
  it("counts paid orders only, skips cancelled, and takes away expenses in range", () => {
    const r = computeProfit(orders, payments, expenses, "2026-11-10", "2026-11-10");
    expect(r.sales).toBe(170);
    expect(r.expenses).toBe(35.5);
    expect(r.profit).toBe(134.5);
  });

  it("splits sales into paid and unpaid", () => {
    expect(salesSplit(orders, payments)).toEqual({ paid: 210, unpaid: 50, total: 260 });
  });

  it("reads expense amounts given in cents", () => {
    expect(expenseAmount({ amount: "12", amount_cents: 50 })).toBe(12.5);
    expect(expenseAmount(null)).toBe(0);
  });

  it("makes the date range cover whole days", () => {
    const { fromDt, toDt } = rangeBounds("2026-11-10", "2026-11-10");
    expect(fromDt!.getHours()).toBe(0);
    expect(toDt!.getHours()).toBe(23);
    expect(ymd(fromDt!)).toBe("2026-11-10");
    expect(rangeBounds("", "")).toEqual({ fromDt: null, toDt: null });
  });
});
