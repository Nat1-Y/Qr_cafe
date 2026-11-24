import { Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { DEFAULT_BUSINESS_TIMEZONE } from "../../common/time/branch-timezone";
import type { LowStockItem, OpenOrder, Place, SalesSummary } from "./telegram-types";

// The numbers behind Telegram reports and alerts. Same rules as the
// dashboard: money in = orders paid and not cancelled (orders.total_amount,
// whole birr), counted by when the order was placed; payments split by how
// they were paid (payments not cancelled).
//
// Every query names its branch explicitly — these run from the scheduler and
// the bot, outside any web request, so there is no ambient tenant.

/** A person's name as the dashboard shows it. */
const personName = (alias: string) =>
  sql.raw(
    `coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), ${alias}.name, ${alias}.username)`,
  );

/**
 * Times go to and come back from raw SQL as UTC text / UTC milliseconds, never
 * as local Dates: the driver would read and write a plain timestamp in the
 * server's own zone, and the columns hold UTC.
 */
const iso = (d: Date) => d.toISOString();
const utcMs = (col: string) => sql.raw(`(extract(epoch from ${col}) * 1000)::float8`);

const rowsOf = <T>(res: unknown): T[] => ((res as { rows?: T[] })?.rows ?? []) as T[];
const n = (v: unknown) => Number(v ?? 0) || 0;

export interface BranchInfo {
  id: string;
  businessId: string;
  name: string;
  timeZone: string;
  businessName: string;
}

@Injectable()
export class TelegramReportsService {
  async branch(branchId: string): Promise<BranchInfo | null> {
    const [row] = rowsOf<{ id: string; business_id: string; name: string; timezone: string | null; business_name: string }>(
      await db.execute(sql`
        select b.id, b.business_id, b.name, b.timezone, biz.name as business_name
          from branches b join businesses biz on biz.id = b.business_id
         where b.id = ${branchId}`),
    );
    if (!row) return null;
    return {
      id: row.id,
      businessId: row.business_id,
      name: row.name,
      timeZone: row.timezone || DEFAULT_BUSINESS_TIMEZONE,
      businessName: row.business_name,
    };
  }

  /** Active, not deleted branches of a business, by name. */
  async businessBranches(businessId: string): Promise<BranchInfo[]> {
    const rows = rowsOf<{ id: string; business_id: string; name: string; timezone: string | null; business_name: string }>(
      await db.execute(sql`
        select b.id, b.business_id, b.name, b.timezone, biz.name as business_name
          from branches b join businesses biz on biz.id = b.business_id
         where b.business_id = ${businessId} and b.deleted_at is null and coalesce(b.is_active, true)
           and biz.deleted_at is null and coalesce(biz.is_active, true)
         order by b.name`),
    );
    return rows.map((row) => ({
      id: row.id,
      businessId: row.business_id,
      name: row.name,
      timeZone: row.timezone || DEFAULT_BUSINESS_TIMEZONE,
      businessName: row.business_name,
    }));
  }

  async sales(branch: BranchInfo, from: Date, to: Date): Promise<SalesSummary> {
    const window = sql`o.branch_id = ${branch.id} and o.created_at >= ${iso(from)} and o.created_at <= ${iso(to)}`;
    const paidOk = sql`o.payment_status = 'paid' and o.status <> 'cancelled'`;

    const [agg] = rowsOf<Record<string, unknown>>(
      await db.execute(sql`
        select
          count(*) filter (where o.status <> 'cancelled') as orders,
          count(*) filter (where o.status = 'cancelled') as cancelled_orders,
          coalesce(sum(o.total_amount) filter (where o.status = 'cancelled'), 0) as cancelled_amount,
          count(*) filter (where ${paidOk}) as paid_orders,
          coalesce(sum(o.total_amount) filter (where ${paidOk}), 0) as paid_amount,
          count(*) filter (where o.status <> 'cancelled' and coalesce(o.payment_status, '') <> 'paid') as unpaid_orders,
          coalesce(sum(o.total_amount) filter (where o.status <> 'cancelled' and coalesce(o.payment_status, '') <> 'paid'), 0) as unpaid_amount
        from orders o where ${window}`),
    );

    const methods = rowsOf<{ method: string; amount: unknown; count: unknown }>(
      await db.execute(sql`
        select coalesce(nullif(p.payment_method, ''), nullif(p.method, ''), 'unknown') as method,
               coalesce(sum(p.amount), 0) as amount, count(*) as count
          from payments p join orders o on o.id = p.order_id
         where ${window} and ${paidOk} and coalesce(p.status, '') <> 'cancelled'
         group by 1 order by 2 desc`),
    );

    const items = rowsOf<{ name: string; quantity: unknown }>(
      await db.execute(sql`
        select coalesce(m.name, 'Item') as name, sum(coalesce(oi.quantity, 0)) as quantity
          from order_items oi
          join orders o on o.id = oi.order_id
          left join menu_items m on m.id = oi.menu_item_id
         where ${window} and ${paidOk}
         group by 1 order by 2 desc, 1 limit 5`),
    );

    const [waiter] = rowsOf<{ name: string | null; amount: unknown; orders: unknown }>(
      await db.execute(sql`
        select ${personName("u")} as name, coalesce(sum(o.total_amount), 0) as amount, count(*) as orders
          from orders o join users u on u.id = o.waiter_id
         where ${window} and ${paidOk}
         group by u.id, u.first_name, u.last_name, u.name, u.username
         order by 2 desc limit 1`),
    );

    return {
      branchName: branch.name,
      orders: n(agg?.orders),
      cancelledOrders: n(agg?.cancelled_orders),
      cancelledAmount: n(agg?.cancelled_amount),
      paidOrders: n(agg?.paid_orders),
      paidAmount: n(agg?.paid_amount),
      unpaidOrders: n(agg?.unpaid_orders),
      unpaidAmount: n(agg?.unpaid_amount),
      byMethod: methods.map((m) => ({ method: m.method, amount: n(m.amount), count: n(m.count) })),
      topItems: items.map((i) => ({ name: i.name, quantity: n(i.quantity) })),
      bestWaiter: waiter?.name ? { name: waiter.name, amount: n(waiter.amount), orders: n(waiter.orders) } : null,
      expenses: await this.expensesTotal(branch.id, from, to),
    };
  }

  /** Money in and orders, only (weekly comparison, /branches). */
  async totals(branchId: string, from: Date, to: Date): Promise<{ amount: number; orders: number }> {
    const [row] = rowsOf<{ amount: unknown; orders: unknown }>(
      await db.execute(sql`
        select coalesce(sum(o.total_amount) filter (where o.payment_status = 'paid'), 0) as amount,
               count(*) as orders
          from orders o
         where o.branch_id = ${branchId} and o.created_at >= ${iso(from)} and o.created_at <= ${iso(to)}
           and o.status <> 'cancelled'`),
    );
    return { amount: n(row?.amount), orders: n(row?.orders) };
  }

  /** Money in for each local day between from and to (best day of the week). */
  async dailyAmounts(branch: BranchInfo, from: Date, to: Date): Promise<Array<{ date: string; amount: number }>> {
    const rows = rowsOf<{ day: string; amount: unknown }>(
      await db.execute(sql`
        select to_char((o.created_at at time zone 'UTC') at time zone ${branch.timeZone}, 'YYYY-MM-DD') as day,
               coalesce(sum(o.total_amount), 0) as amount
          from orders o
         where o.branch_id = ${branch.id} and o.created_at >= ${iso(from)} and o.created_at <= ${iso(to)}
           and o.payment_status = 'paid' and o.status <> 'cancelled'
         group by 1 order by 2 desc`),
    );
    return rows.map((r) => ({ date: r.day, amount: n(r.amount) }));
  }

  async bestWaiter(branchId: string, from: Date, to: Date): Promise<{ name: string; amount: number } | null> {
    const [w] = rowsOf<{ name: string | null; amount: unknown }>(
      await db.execute(sql`
        select ${personName("u")} as name, coalesce(sum(o.total_amount), 0) as amount
          from orders o join users u on u.id = o.waiter_id
         where o.branch_id = ${branchId} and o.created_at >= ${iso(from)} and o.created_at <= ${iso(to)}
           and o.payment_status = 'paid' and o.status <> 'cancelled'
         group by u.id, u.first_name, u.last_name, u.name, u.username
         order by 2 desc limit 1`),
    );
    return w?.name ? { name: w.name, amount: n(w.amount) } : null;
  }

  async expensesTotal(branchId: string, from: Date, to: Date): Promise<number> {
    const [row] = rowsOf<{ total: unknown }>(
      await db.execute(sql`
        select coalesce(sum(e.amount + coalesce(e.amount_cents, 0) / 100.0), 0) as total
          from expenses e
         where e.branch_id = ${branchId} and e.deleted_at is null
           and e.expense_date >= ${iso(from)} and e.expense_date <= ${iso(to)}`),
    );
    return Math.round(n(row?.total) * 100) / 100;
  }

  /**
   * Items whose stock, added up over every stock place, is below their
   * warning level — the same rule as the dashboard's "Running low".
   */
  async lowStock(branchId: string): Promise<Array<LowStockItem & { id: string }>> {
    const rows = rowsOf<{ id: string; name: string; quantity: unknown; min: unknown; unit: string | null }>(
      await db.execute(sql`
        select i.id, i.name, coalesce(sum(s.quantity), 0) as quantity, i.min_quantity as min,
               coalesce(i.base_unit, i.unit, 'piece') as unit
          from inventory_items i
          left join inventory_stock s on s.inventory_item_id = i.id and s.branch_id = i.branch_id
         where i.branch_id = ${branchId} and coalesce(i.min_quantity, 0) > 0
         group by i.id, i.name, i.min_quantity, i.base_unit, i.unit
        having coalesce(sum(s.quantity), 0) < i.min_quantity
         order by (coalesce(sum(s.quantity), 0)::float / nullif(i.min_quantity, 0)), i.name`),
    );
    return rows.map((r) => ({ id: r.id, name: r.name, quantity: n(r.quantity), min: n(r.min), unit: r.unit ?? "piece" }));
  }

  /** Orders from the last day that are not paid and not cancelled, oldest first. */
  async openOrders(branchId: string, limit = 15): Promise<{ orders: OpenOrder[]; count: number; amount: number }> {
    const since = new Date(Date.now() - 24 * 3600_000);
    const cond = sql`o.branch_id = ${branchId} and o.created_at >= ${iso(since)}
      and o.status <> 'cancelled' and coalesce(o.payment_status, '') <> 'paid'`;
    const [agg] = rowsOf<{ count: unknown; amount: unknown }>(
      await db.execute(sql`select count(*) as count, coalesce(sum(o.total_amount), 0) as amount from orders o where ${cond}`),
    );
    const rows = await this.orderRows(sql`${cond}`, limit);
    return { orders: rows, count: n(agg?.count), amount: n(agg?.amount) };
  }

  /** Orders still waiting (not served) for longer than `minutes`, placed after `since`. */
  async lateOrders(branchId: string, minutes: number, since: Date): Promise<Array<OpenOrder & { id: string }>> {
    const olderThan = new Date(Date.now() - minutes * 60_000);
    const notBefore = new Date(Math.max(since.getTime(), Date.now() - 3 * 3600_000));
    return this.orderRows(
      sql`o.branch_id = ${branchId} and o.status = 'pending'
        and o.created_at <= ${iso(olderThan)} and o.created_at >= ${iso(notBefore)}`,
      20,
    );
  }

  private async orderRows(where: ReturnType<typeof sql>, limit: number): Promise<Array<OpenOrder & { id: string }>> {
    const rows = rowsOf<{
      id: string;
      order_number: number | null;
      table_number: number | null;
      meta: unknown;
      total_amount: unknown;
      created_ms: unknown;
      waiter: string | null;
    }>(
      await db.execute(sql`
        select o.id, o.order_number, o.table_number, o.meta, o.total_amount, ${utcMs("o.created_at")} as created_ms, ${personName("u")} as waiter
          from orders o left join users u on u.id = o.waiter_id
         where ${where}
         order by o.created_at asc limit ${limit}`),
    );
    const now = Date.now();
    return rows.map((r) => ({
      id: r.id,
      orderNumber: r.order_number,
      place: placeOf(r.table_number, r.meta),
      amount: n(r.total_amount),
      minutes: Math.max(0, Math.round((now - n(r.created_ms)) / 60_000)),
      waiterName: r.waiter ?? null,
    }));
  }

  /** Orders cancelled after `since`: who cancelled (when known) and whether money had been taken. */
  async cancelledSince(branchId: string, since: Date) {
    const rows = rowsOf<{
      id: string;
      order_number: number | null;
      table_number: number | null;
      meta: unknown;
      total_amount: unknown;
      updated_ms: unknown;
      by_id: string | null;
      by_name: string | null;
      was_paid: boolean;
    }>(
      await db.execute(sql`
        select o.id, o.order_number, o.table_number, o.meta, o.total_amount, ${utcMs("o.updated_at")} as updated_ms,
               log.changed_by as by_id, ${personName("u")} as by_name,
               exists (select 1 from payments p where p.order_id = o.id) as was_paid
          from orders o
          left join lateral (
            select l.changed_by from order_status_logs l
             where l.order_id = o.id and l.status = 'cancelled'
             order by l.changed_at desc limit 1
          ) log on true
          left join users u on u.id = log.changed_by
         where o.branch_id = ${branchId} and o.status = 'cancelled' and o.updated_at > ${iso(since)}
         order by o.updated_at asc
         limit 200`),
    );
    return rows.map((r) => ({
      id: r.id,
      orderNumber: r.order_number,
      place: placeOf(r.table_number, r.meta),
      amount: n(r.total_amount),
      byId: r.by_id,
      by: r.by_name,
      wasPaid: !!r.was_paid,
      at: new Date(n(r.updated_ms)),
    }));
  }

  /** People who cancelled at least `count` orders between from and to (only when we know who). */
  async manyCancels(branchId: string, from: Date, to: Date, count: number) {
    const rows = rowsOf<{ by_id: string; by_name: string | null; count: unknown; amount: unknown }>(
      await db.execute(sql`
        select c.by_id, ${personName("u")} as by_name, count(*) as count, coalesce(sum(c.amount), 0) as amount
          from (
            select distinct on (o.id) o.id, l.changed_by as by_id, o.total_amount as amount
              from order_status_logs l
              join orders o on o.id = l.order_id and o.status = 'cancelled'
             where l.branch_id = ${branchId} and l.status = 'cancelled' and l.changed_by is not null
               and l.changed_at >= ${iso(from)} and l.changed_at <= ${iso(to)}
             order by o.id, l.changed_at desc
          ) c
          join users u on u.id = c.by_id
         group by c.by_id, u.first_name, u.last_name, u.name, u.username
        having count(*) >= ${count}`),
    );
    return rows.map((r) => ({ byId: r.by_id, by: r.by_name ?? "", count: n(r.count), amount: n(r.amount) }));
  }

  async expensesSince(branchId: string, since: Date, minAmount: number) {
    const rows = rowsOf<{
      id: string;
      amount: unknown;
      amount_cents: unknown;
      category: string;
      description: string | null;
      recorded_by_name: string | null;
      created_ms: unknown;
    }>(
      await db.execute(sql`
        select e.id, e.amount, e.amount_cents, e.category, e.description, e.recorded_by_name, ${utcMs("e.created_at")} as created_ms
          from expenses e
         where e.branch_id = ${branchId} and e.deleted_at is null and e.created_at > ${iso(since)}
           and (e.amount + coalesce(e.amount_cents, 0) / 100.0) >= ${minAmount}
         order by e.created_at asc limit 50`),
    );
    return rows.map((r) => ({
      id: r.id,
      amount: n(r.amount) + n(r.amount_cents) / 100,
      category: r.category,
      description: r.description,
      by: r.recorded_by_name,
      at: new Date(n(r.created_ms)),
    }));
  }

  /** Tills (POS devices) in use at the branch, with when each last reached the server. */
  async tills(branchId: string) {
    const rows = rowsOf<{ id: string; name: string | null; seen_ms: unknown }>(
      await db.execute(sql`
        select d.id, d.name, ${utcMs("d.last_seen_at")} as seen_ms from branch_devices d
         where d.branch_id = ${branchId} and d.kind = 'pos' and d.status = 'active'`),
    );
    return rows.map((d) => ({ id: d.id, name: d.name, last_seen_at: d.seen_ms == null ? null : new Date(n(d.seen_ms)) }));
  }

  async pendingCleanups(branchId: string, since: Date) {
    return rowsOf<{ id: string; device_name: string | null; reason: string | null }>(
      await db.execute(sql`
        select r.id, r.device_name, r.reason from data_cleanup_requests r
         where r.branch_id = ${branchId} and r.status = 'pending' and r.requested_at > ${iso(since)}
         order by r.requested_at asc limit 20`),
    );
  }
}

/** Where an order is, from its table number and meta.no_table. */
export function placeOf(tableNumber: unknown, meta: unknown): Place {
  const table = Number(tableNumber) || null;
  const m = parseMeta(meta) as { no_table?: unknown } | null;
  return { table, noTable: !table && m?.no_table === true };
}

function parseMeta(meta: unknown): unknown {
  if (typeof meta !== "string") return meta;
  try {
    return JSON.parse(meta);
  } catch {
    return null;
  }
}
