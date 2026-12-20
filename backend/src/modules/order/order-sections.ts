import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { sectionKey } from "../../common/permissions/cashier-sections";
import type { DbClient, DbTx } from "../../db/drizzle";
import { menuItems } from "../../db/tables/menu-items.table";
import { order_items } from "../../db/tables/order-items.table";
import { orders } from "../../db/tables/orders.table";
import { payments } from "../../db/tables/payments.table";

// One order, several sections (Coffee, Bar1, Kitchen1 …), each paid to its own
// cashier. A section payment is a payment row with
// meta = { scope: "department", department: "<slug>" }. What is left to pay for
// a section is its items minus what was already paid for it, so something added
// after the section was paid can still be paid for.

export type SectionPayment = { id: string; department: string; amount: number };
export type SectionDue = {
  department: string;
  /** Still to pay. */
  subtotal: number;
  /** All of this section's items. */
  total: number;
  paid: number;
  settled: boolean;
};

/** An item's section ("other" when it has none). */
export const sectionOf = (item: { main_category?: unknown } | null | undefined): string =>
  sectionKey(item?.main_category) || "other";

const num = (v: unknown) => Number(v) || 0;

/** What each section of an order still has to pay, in the order of its items. */
export function sectionDues(
  items: Array<{ main_category?: unknown; subtotal?: unknown }>,
  paid: Array<Pick<SectionPayment, "department" | "amount">>,
): SectionDue[] {
  const totals = new Map<string, number>();
  for (const it of items) totals.set(sectionOf(it), (totals.get(sectionOf(it)) ?? 0) + num(it.subtotal));
  return Array.from(totals, ([department, total]) => {
    const got = paid.filter((p) => p.department === department).reduce((s, p) => s + num(p.amount), 0);
    const left = Math.max(0, total - got);
    return { department, subtotal: left, total, paid: got, settled: left <= 0 };
  });
}

/**
 * The part of an order a section cashier may see: their items, their money.
 * null when nothing in the order is theirs.
 */
export function orderForSections(
  order: any,
  sections: string[],
  paid: SectionPayment[],
): any | null {
  const all = Array.isArray(order?.items) ? order.items : [];
  const items = all.filter((it: any) => sections.includes(sectionOf(it)));
  if (items.length === 0) return null;
  const dues = sectionDues(items, paid);
  const left = dues.reduce((s, d) => s + d.subtotal, 0);
  const isPaid = order.payment_status === "paid" || left <= 0;
  const { section_payments: _others, ...meta } = (order.meta ?? {}) as Record<string, unknown>;
  return {
    ...order,
    meta,
    items,
    // The section's own money, never the whole order's.
    total_amount: dues.reduce((s, d) => s + d.total, 0),
    total_cents: undefined,
    payment_status: order.payment_status === "cancelled" ? order.payment_status : isPaid ? "paid" : "pending",
    section_scoped: true,
    other_sections: items.length < all.length,
  };
}

/** Section payments taken so far, per order. */
export async function loadSectionPayments(
  client: DbClient,
  branchId: string,
  orderIds: string[],
): Promise<Map<string, SectionPayment[]>> {
  const byOrder = new Map<string, SectionPayment[]>();
  if (orderIds.length === 0) return byOrder;
  const rows = await client
    .select({ id: payments.id, order_id: payments.order_id, amount: payments.amount, meta: payments.meta })
    .from(payments)
    .where(
      and(
        eq(payments.branch_id, branchId),
        inArray(payments.order_id, orderIds),
        eq(payments.status, "paid"),
        sql`${payments.meta} ->> 'scope' = 'department'`,
      ),
    )
    .orderBy(asc(payments.created_at));
  for (const r of rows) {
    const department = sectionKey((r.meta as any)?.department);
    if (!department || !r.order_id) continue;
    const list = byOrder.get(r.order_id) ?? [];
    list.push({ id: r.id, department, amount: num(r.amount) });
    byOrder.set(r.order_id, list);
  }
  return byOrder;
}

/**
 * Each item's section and money. Orders made on a till without internet can
 * arrive with no section on their items, so fall back to the menu item's.
 */
export async function loadSectionItems(client: DbClient, orderId: string) {
  return client
    .select({
      subtotal: order_items.subtotal,
      main_category: sql<string | null>`coalesce(nullif(btrim(${order_items.main_category}), ''), nullif(btrim(${menuItems.main_category}), ''), ${menuItems.category})`,
    })
    .from(order_items)
    .leftJoin(menuItems, eq(order_items.menu_item_id, menuItems.id))
    .where(eq(order_items.order_id, orderId));
}

/** SQL: the order has at least one item in these sections. */
export const orderHasSections = (sections: string[]) => sql`exists (
  select 1 from order_items oi
  left join menu_items mi on mi.id = oi.menu_item_id
  where oi.order_id = ${orders.id}
    and regexp_replace(lower(btrim(coalesce(nullif(btrim(oi.main_category), ''), nullif(btrim(mi.main_category), ''), mi.category, 'other'))), '[[:space:]_-]+', '-', 'g')
      in (${sql.join(sections.map((s) => sql`${s}`), sql`, `)})
)`;

/**
 * After a section payment changed: close the order once every section is paid,
 * else leave it waiting. Also writes the section payments onto the order's
 * meta, so tills (which keep their own copy of orders) know which sections are
 * paid. The caller must hold the order row lock (`for update`).
 */
export async function applySectionPayments(tx: DbTx, branchId: string, orderId: string) {
  const items = await loadSectionItems(tx, orderId);
  const paid = (await loadSectionPayments(tx, branchId, [orderId])).get(orderId) ?? [];
  const dues = sectionDues(items, paid);
  const fullyPaid = dues.length > 0 && dues.every((d) => d.settled);
  const [row] = await tx
    .select({ meta: orders.meta })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.branch_id, branchId)))
    .limit(1);
  await tx
    .update(orders)
    .set({
      ...(fullyPaid ? { status: "done" } : {}),
      payment_status: fullyPaid ? "paid" : "pending",
      meta: { ...((row?.meta as Record<string, unknown>) ?? {}), section_payments: paid },
      updated_at: new Date(),
    })
    .where(and(eq(orders.id, orderId), eq(orders.branch_id, branchId)));
  return { fullyPaid, settled: dues.filter((d) => d.settled).map((d) => d.department) };
}
