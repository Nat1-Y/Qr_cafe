import { Injectable } from "@nestjs/common";
import { and, asc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { db } from "../../db/drizzle";
import { orders } from "../../db/tables/orders.table";
import { payments } from "../../db/tables/payments.table";
import { order_items } from "../../db/tables/order-items.table";
import { users } from "../../db/tables/users.table";
import { menuItems } from "../../db/tables/menu-items.table";
import { requireBranchId } from "../../common/tenant/tenant-context";

export interface ZReportData {
  report_date: string;
  period_start: string;
  period_end: string;
  summary: {
    /** Paid orders. */
    total_orders: number;
    /** Money of the paid orders. total, gross and net are the same number:
     * there are no discounts, and cancelled orders are never added in. The
     * three names stay because tills already in use read them. */
    total_sales: number;
    gross_sales: number;
    net_sales: number;
    discounts: number;
    /** Cancelled orders. */
    refunds: number;
    cancelled_orders: number;
    /** Orders still waiting to be paid. */
    unpaid: number;
    unpaid_orders: number;
  };
  /** Adds up to total_sales. "not_written" = paid, but no way of paying saved. */
  payment_breakdown: Array<{
    method: string;
    amount: number;
    count: number;
    percentage: number;
  }>;
  /** Adds up to total_sales. employee_id is null for guests' own (QR) orders. */
  employee_activity: Array<{
    employee_id: string | null;
    employee_name: string;
    orders_count: number;
    total_sales: number;
  }>;
  items: Array<{ name: string; quantity: number; amount: number }>;
  voided_transactions: Array<{
    order_id: string;
    order_number: number | null;
    employee_name: string;
    amount: number;
    created_at: string;
  }>;
  category_breakdown: Array<{
    category: string;
    amount: number;
    count: number;
  }>;
}

const num = (v: unknown) => Number(v) || 0;

const personName = (
  u: { first_name: string | null; last_name: string | null; name: string | null; username: string | null } | null,
) => (u ? `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim() || u.name?.trim() || u.username?.trim() || "" : "");

/**
 * The one sales report: the Reports page, the F&B manager's Z report, their
 * Print / Excel / PDF, and the till's end of day report all read it.
 *
 * Sales = orders that are paid and not cancelled, by the day they were placed
 * (the same rule as Profit and the Telegram reports). All money is in birr:
 * payments.amount_cents and orders.total_amount both hold whole birr, so
 * nothing here is divided by 100.
 */
@Injectable()
export class ZReportService {
  async generateZReport(startDate: Date, endDate: Date): Promise<ZReportData> {
    const branchId = requireBranchId();
    const cashier = alias(users, "cashier");

    const inPeriod = and(
      eq(orders.branch_id, branchId),
      isNull(orders.organization_id),
      gte(orders.created_at, startDate),
      lte(orders.created_at, endDate),
    );
    const isSale = and(
      inPeriod,
      eq(orders.payment_status, "paid"),
      sql`${orders.status} <> 'cancelled'`,
    );

    const rows = await db
      .select({
        id: orders.id,
        order_number: orders.order_number,
        status: orders.status,
        payment_status: orders.payment_status,
        source: orders.source,
        total: orders.total_amount,
        created_at: orders.created_at,
        employee: {
          id: users.id,
          first_name: users.first_name,
          last_name: users.last_name,
          name: users.name,
          username: users.username,
        },
        cashier: {
          id: cashier.id,
          first_name: cashier.first_name,
          last_name: cashier.last_name,
          name: cashier.name,
          username: cashier.username,
        },
      })
      .from(orders)
      .leftJoin(users, eq(orders.employee_id, users.id))
      .leftJoin(cashier, eq(orders.cashier_id, cashier.id))
      .where(inPeriod)
      .orderBy(asc(orders.created_at));

    // Who sold it: the waiter; else the cashier who placed it; else the guest.
    const seller = (r: (typeof rows)[number]) => {
      const person = r.employee?.id ? r.employee : r.source !== "qr" && r.cashier?.id ? r.cashier : null;
      if (person) return { id: person.id, name: personName(person) || "No name" };
      return { id: null, name: r.source === "qr" ? "QR guests" : "No name" };
    };

    const cancelled = rows.filter((r) => r.status === "cancelled");
    const active = rows.filter((r) => r.status !== "cancelled");
    const paid = active.filter((r) => r.payment_status === "paid");
    const unpaid = active.filter((r) => r.payment_status !== "paid");
    const money = (list: typeof rows) => list.reduce((s, r) => s + num(r.total), 0);
    const sales = money(paid);

    const people = new Map<string, ZReportData["employee_activity"][number]>();
    for (const r of paid) {
      const who = seller(r);
      const key = who.id ?? who.name;
      const line = people.get(key) ?? {
        employee_id: who.id,
        employee_name: who.name,
        orders_count: 0,
        total_sales: 0,
      };
      line.orders_count += 1;
      line.total_sales += num(r.total);
      people.set(key, line);
    }

    // The payments of these orders, whenever they were paid, so this list
    // always adds up to the sales.
    const methodKey = sql<string>`coalesce(nullif(lower(btrim(${payments.payment_method})), ''), 'not_written')`;
    const methodRows = await db
      .select({
        method: methodKey,
        amount: sql<number>`coalesce(sum(${payments.amount}), 0)`,
        count: sql<number>`count(*)`,
      })
      .from(payments)
      .innerJoin(orders, eq(payments.order_id, orders.id))
      .where(and(isSale, eq(payments.status, "paid")))
      .groupBy(sql`1`);
    const methods = methodRows.map((m) => ({ method: m.method, amount: num(m.amount), count: num(m.count) }));
    const missing = sales - methods.reduce((s, m) => s + m.amount, 0);
    if (missing > 0) {
      const line = methods.find((m) => m.method === "not_written");
      if (line) line.amount += missing;
      else methods.push({ method: "not_written", amount: missing, count: 0 });
    }

    const itemRows = await db
      .select({
        name: sql<string>`coalesce(nullif(btrim(${menuItems.name}), ''), 'Item')`,
        category: sql<string>`coalesce(nullif(btrim(${order_items.main_category}), ''), nullif(btrim(${menuItems.main_category}), ''), ${menuItems.category}, 'uncategorized')`,
        quantity: sql<number>`coalesce(sum(${order_items.quantity}), 0)`,
        amount: sql<number>`coalesce(sum(coalesce(${order_items.subtotal}, ${order_items.unit_price} * ${order_items.quantity})), 0)`,
      })
      .from(order_items)
      .innerJoin(orders, eq(order_items.order_id, orders.id))
      .leftJoin(menuItems, eq(order_items.menu_item_id, menuItems.id))
      .where(isSale)
      .groupBy(sql`1`, sql`2`);

    const items = new Map<string, ZReportData["items"][number]>();
    const categories = new Map<string, ZReportData["category_breakdown"][number]>();
    for (const r of itemRows) {
      const item = items.get(r.name) ?? { name: r.name, quantity: 0, amount: 0 };
      item.quantity += num(r.quantity);
      item.amount += num(r.amount);
      items.set(r.name, item);
      const category = categories.get(r.category) ?? { category: r.category, amount: 0, count: 0 };
      category.count += num(r.quantity);
      category.amount += num(r.amount);
      categories.set(r.category, category);
    }

    return {
      report_date: new Date().toISOString(),
      period_start: startDate.toISOString(),
      period_end: endDate.toISOString(),
      summary: {
        total_orders: paid.length,
        total_sales: sales,
        gross_sales: sales,
        net_sales: sales,
        discounts: 0,
        refunds: money(cancelled),
        cancelled_orders: cancelled.length,
        unpaid: money(unpaid),
        unpaid_orders: unpaid.length,
      },
      payment_breakdown: methods
        .map((m) => ({ ...m, percentage: sales > 0 ? (m.amount / sales) * 100 : 0 }))
        .sort((a, b) => b.amount - a.amount),
      employee_activity: [...people.values()].sort((a, b) => b.total_sales - a.total_sales),
      items: [...items.values()].sort((a, b) => b.amount - a.amount || b.quantity - a.quantity),
      voided_transactions: cancelled.map((r) => ({
        order_id: r.id,
        order_number: r.order_number ?? null,
        employee_name: seller(r).name,
        amount: num(r.total),
        created_at: r.created_at?.toISOString() ?? "",
      })),
      category_breakdown: [...categories.values()].sort((a, b) => b.amount - a.amount),
    };
  }
}
