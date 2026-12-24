// Pure helpers for the cashier's payment screens (Till and Waiters).
// No React and no fetching, so they can be unit-tested (tests/cashier-queue.test.ts).

/** One section's share of an order ("department due"). */
export type Due = { department: string; subtotal: number; settled: boolean };

export type QueueItem = {
  id?: string;
  menu_item_id?: string;
  menu_item_name?: string;
  name?: string;
  quantity?: number | string;
  subtotal?: number | string;
  unit_price?: number | string;
  main_category?: string;
};

export type QueueOrder = {
  id: string;
  order_number?: number;
  table_number?: number | null;
  total_amount?: number;
  created_at?: string;
  updated_at?: string;
  employee_name?: string;
  items?: QueueItem[];
  department_dues?: Due[];
  status?: string;
  payment_status?: string;
  created_by_id?: string;
  waiter_id?: string;
  employee_id?: string;
  // "qr" for guest self-orders; meta carries the guest's name / print state.
  source?: string;
  meta?: Record<string, unknown> | null;
  /** The server cut this order down to the cashier's own sections. */
  section_scoped?: boolean;
  /** The order also has items from sections this cashier doesn't work for. */
  other_sections?: boolean;
  /** Money other section cashiers already took for this order. */
  already_paid?: number;
};

/** What a payment is for: one section of an order, or the whole order. */
export type SettleTask =
  | { kind: "department"; order: QueueOrder; due: Due }
  | { kind: "whole"; order: QueueOrder };

/** Key used to mark a payment as "in progress" so it can't be sent twice. */
export function settleKey(task: SettleTask): string {
  return task.kind === "department" ? `${task.order.id}:${task.due.department}` : task.order.id;
}

/** Money a payment task takes. */
export function settleAmount(task: SettleTask): number {
  return task.kind === "department"
    ? Number(task.due.subtotal) || 0
    : Number(task.order.total_amount) || 0;
}

/**
 * Every payment still to take for these orders: one per unpaid section when
 * the cashier works for some sections only, else one per whole order.
 */
export function buildSettleTasks(orders: QueueOrder[], bySection: boolean): SettleTask[] {
  const tasks: SettleTask[] = [];
  for (const order of orders) {
    if (bySection) {
      for (const due of order.department_dues ?? []) {
        if (!due.settled) tasks.push({ kind: "department", order, due });
      }
    } else {
      tasks.push({ kind: "whole", order });
    }
  }
  return tasks;
}

/**
 * Orders "Confirm all" may take: not a guest's phone order that still waits
 * for a cashier to accept it (the kitchen has not got it yet).
 */
export const confirmableOrders = (orders: QueueOrder[]): QueueOrder[] =>
  orders.filter((o) => o.meta?.awaiting_accept !== true);

export function settleTotal(tasks: SettleTask[]): number {
  return tasks.reduce((sum, t) => sum + settleAmount(t), 0);
}

// Items can be added to an open order or a served ("done") one, which
// reopens it — the same rule as the desktop and waiter apps.
const ADDABLE_STATUSES = new Set(["pending", "done"]);

/**
 * A cashier may add items to any open order (the backend lets the cashier
 * role skip its "only the creator" check). Not once it is paid: the backend
 * refuses that (order.service.ts assertCanModifyOrderItems).
 */
export function canAddItems(order: { status?: unknown; payment_status?: unknown } | null | undefined): boolean {
  return (
    ADDABLE_STATUSES.has(String(order?.status || "").toLowerCase()) &&
    String(order?.payment_status || "").toLowerCase().replace(/[^a-z]/g, "") !== "paid"
  );
}

/** One spelling for a section: "Hot Drinks", "hot_drinks" and "hot-drinks" are the same (as on the server). */
export const sectionKey = (value: unknown): string =>
  String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "-");

/** An item's section slug ("other" when it has none). */
export function deptOf(item: { main_category?: unknown } | null | undefined): string {
  return sectionKey(item?.main_category) || "other";
}

/** A section cashier can't cancel an order that other sections are in too. */
export const canCancel = (order: QueueOrder): boolean => !order.other_sections;

export function itemsForDept<T extends { main_category?: unknown }>(items: T[] | undefined, dept: string): T[] {
  return (Array.isArray(items) ? items : []).filter((it) => deptOf(it) === dept);
}

/** Section name to show: its menu name, else the slug tidied up. */
export function prettyDept(slug: string, labels: Record<string, string>): string {
  if (!slug) return "—";
  return labels[slug] || slug.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** slug → name map from the main-categories list the menu API returns. */
export function deptLabelsFrom(list: unknown): Record<string, string> {
  const map: Record<string, string> = {};
  for (const entry of Array.isArray(list) ? list : []) {
    const e = entry as { slug?: unknown; name?: unknown } | null;
    const slug = sectionKey(e?.slug || e?.name);
    if (slug) map[slug] = String(e?.name || slug).replace(/_/g, " ").trim();
  }
  return map;
}

/** A line's money: its subtotal, else unit price × quantity. */
export function itemSubtotal(it: QueueItem | null | undefined): number {
  const s = Number(it?.subtotal);
  if (Number.isFinite(s) && s > 0) return s;
  const qty = parseInt(String(it?.quantity), 10) || 0;
  const up = Number(it?.unit_price);
  if (Number.isFinite(up) && qty > 0) return up * qty;
  return 0;
}

/** "2x Tea, 1x Firfir +2 more" */
export function itemsPreview(items: QueueItem[] | undefined, max = 3): string {
  const arr = Array.isArray(items) ? items : [];
  const parts = arr
    .slice(0, max)
    .map((it) => {
      const qty = parseInt(String(it?.quantity), 10);
      const name = it?.menu_item_name || it?.name || "";
      return name ? `${Number.isFinite(qty) ? qty : 1}x ${name}` : null;
    })
    .filter(Boolean);
  if (parts.length === 0) return "";
  const remaining = arr.length - max;
  return remaining > 0 ? `${parts.join(", ")} +${remaining} more` : parts.join(", ");
}

/** "42s ago", "5m ago", "2h ago" ("" for a bad date). */
export function timeAgo(iso: unknown, now = Date.now()): string {
  const t = new Date(iso as string).getTime();
  if (Number.isNaN(t)) return "";
  const secs = Math.max(0, Math.floor((now - t) / 1000));
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  return `${Math.floor(mins / 60)}h ago`;
}

/** Local YYYY-MM-DD for `daysAgo` days before today. */
export function localDay(daysAgo: number, from = new Date()): string {
  const d = new Date(from);
  d.setDate(d.getDate() - daysAgo);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** First letters of the first two words: "Selam Tadesse" → "ST". */
export function initials(name: string): string {
  return (
    String(name || "")
      .split(/\s+/)
      .map((n) => n[0])
      .filter(Boolean)
      .join("")
      .toUpperCase()
      .slice(0, 2) || "?"
  );
}
