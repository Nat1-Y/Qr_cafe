/* eslint-disable @typescript-eslint/no-explicit-any */
// Numbers for the cashier's Waiters page. Pure, so they can be unit-tested.

/** Lower-case letters only: "Paid " → "paid", "in-progress" → "inprogress". */
export function normalizeStatus(s: unknown): string {
  return String(s || "").toLowerCase().replace(/[^a-z]/g, "").trim();
}

/** Is an order cancelled, paid (or served), and its cleaned status. */
export function orderPaidState(o: any): { cancelled: boolean; paid: boolean; status: string } {
  const status = normalizeStatus(o?.status);
  const pst = normalizeStatus(o?.payment_status);
  return {
    cancelled: ["deleted", "cancelled", "canceled"].includes(status),
    paid: pst === "paid" || status === "paid" || status === "completed" || status === "done",
    status,
  };
}

/** Whole local days: from 00:00 on the first day to 23:59 on the last. */
export function dayRangeBounds(range: { from?: string; to?: string }): { from: Date | null; to: Date | null } {
  return {
    from: range.from ? new Date(`${range.from}T00:00:00`) : null,
    to: range.to ? new Date(`${range.to}T23:59:59.999`) : null,
  };
}

/** A waiter's orders, money taken and money still owed in a date range. */
export function waiterStats(orders: any[], range: { from?: string; to?: string }) {
  const { from, to } = dayRangeBounds(range);
  const all = Array.isArray(orders) ? orders : [];
  const rangeOrders =
    from && to
      ? all.filter((o) => {
          const d = new Date(o.created_at);
          return !Number.isNaN(d.getTime()) && d >= from && d <= to;
        })
      : all;
  const amount = (o: any) => Number(o?.total_amount) || 0;
  const served = rangeOrders.filter((o) => orderPaidState(o).paid);
  const revenue = served.reduce((s, o) => s + amount(o), 0);
  const pending = rangeOrders
    .filter((o) => {
      const st = orderPaidState(o);
      return !st.cancelled && !st.paid;
    })
    .reduce((s, o) => s + amount(o), 0);
  return { created: rangeOrders.length, served: served.length, revenue, pending, rangeOrders };
}
