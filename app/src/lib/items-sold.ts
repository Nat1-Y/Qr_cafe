// GENERATED FILE — do not edit. Edit shared/reports/items-sold.ts and run `node scripts/sync-shared.mjs`.
/**
 * Items sold, for the cashier's page and the owner's print: every paid item in the chosen days, added up by
 * section and item. A section paid on its own (one cashier per bar/kitchen)
 * counts as sold even when the rest of the order is still open.
 */
import { sectionDues, sectionPaymentsOf, isSectionPayment, type SectionFinder } from "./sections";

export type DatePreset = "today" | "yesterday" | "week" | "month" | "custom" | "range";

export type SoldRow = { section: string; item: string; qty: number; money: number };
export type SoldSection = { section: string; rows: SoldRow[]; qty: number; money: number };
export type ItemsSold = { sections: SoldSection[]; qty: number; money: number; orders: number };

const day = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}-${String(d.getDate()).padStart(2, "0")}`;
};

/** The first and last day (YYYY-MM-DD) of a date choice. Week starts on Monday, like the web. */
export function daysOf(preset: DatePreset, now: Date, custom: { day?: string; from?: string; to?: string } = {}) {
  const today = day(now);
  if (preset === "yesterday") {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    return { from: day(y), to: day(y) };
  }
  if (preset === "week") {
    const monday = new Date(now);
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    return { from: day(monday), to: today };
  }
  if (preset === "month") return { from: day(new Date(now.getFullYear(), now.getMonth(), 1)), to: today };
  if (preset === "custom") return { from: custom.day || today, to: custom.day || today };
  if (preset === "range") {
    const from = custom.from || today;
    const to = custom.to || from;
    return from <= to ? { from, to } : { from: to, to: from };
  }
  return { from: today, to: today };
}

const VOID = new Set(["cancelled", "canceled", "voided", "deleted", "refunded", "failed", "rejected"]);
const DONE = new Set(["paid", "completed", "done"]);
const low = (v: unknown) => String(v ?? "").trim().toLowerCase();

const lineMoney = (it: any): number => {
  const subtotal = parseFloat(it?.subtotal);
  if (Number.isFinite(subtotal)) return subtotal;
  const qty = parseFloat(it?.quantity) || 0;
  return (parseFloat(it?.unit_price ?? it?.price) || 0) * qty;
};

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Adds up what was sold between `from` and `to` (local days, YYYY-MM-DD, both
 * included). `section` = one section key, or "all". Options:
 *   only        leave out items whose name it says no to (one item picked, or a search)
 *   showIn      the section an item is listed and filtered under, when that is not
 *               the one it was paid in (the menu changed after the order)
 *   withUnpaid  also count what is not paid yet; `orders` still counts paid ones
 */
export function itemsSold(
  orders: any[],
  payments: any[],
  find: SectionFinder,
  range: { from: string; to: string },
  section = "all",
  { only, showIn = find, withUnpaid = false }: { only?: (name: string) => boolean; showIn?: SectionFinder; withUnpaid?: boolean } = {},
): ItemsSold {
  const wholePaid = new Set(
    payments
      .filter((p) => low(p?.status) === "paid" && !isSectionPayment(p))
      .map((p) => String(p?.order_id ?? ""))
      .filter(Boolean),
  );
  const paymentsByOrder = new Map<string, any[]>();
  for (const p of payments) {
    const key = String(p?.order_id ?? "");
    paymentsByOrder.set(key, [...(paymentsByOrder.get(key) ?? []), p]);
  }

  const rows = new Map<string, SoldRow>();
  let orderCount = 0;

  for (const o of orders) {
    if (VOID.has(low(o?.status)) || VOID.has(low(o?.payment_status))) continue;
    const when = new Date(o?.created_at || o?.updated_at);
    if (Number.isNaN(when.getTime())) continue;
    const d = day(when);
    if (d < range.from || d > range.to) continue;

    const items: any[] = Array.isArray(o?.items) ? o.items : [];
    const allPaid = wholePaid.has(String(o?.id)) || DONE.has(low(o?.status)) || DONE.has(low(o?.payment_status));
    let paidSections: Set<string> | null = null;
    if (!allPaid) {
      const paid = sectionPaymentsOf(o, paymentsByOrder.get(String(o?.id)) ?? []);
      paidSections = new Set(
        paid.length === 0 ? [] : sectionDues(items, paid, find).filter((s) => s.total > 0 && s.left <= 0).map((s) => s.department),
      );
      if (paidSections.size === 0 && !withUnpaid) continue;
    }

    let counted = false;
    for (const it of items) {
      const itemPaid = !paidSections || paidSections.has(find(it));
      if (!itemPaid && !withUnpaid) continue;
      const sec = showIn(it);
      if (section !== "all" && sec !== section) continue;
      const name = String(it?.menu_item_name || it?.name || "").trim();
      const qty = parseFloat(it?.quantity) || 0;
      if (!name || qty <= 0 || (only && !only(name))) continue;
      const key = `${sec}__${name}`;
      const row = rows.get(key) ?? { section: sec, item: name, qty: 0, money: 0 };
      row.qty += qty;
      row.money += lineMoney(it);
      rows.set(key, row);
      if (itemPaid) counted = true;
    }
    if (counted) orderCount++;
  }

  const bySection = new Map<string, SoldSection>();
  for (const r of rows.values()) {
    r.money = cents(r.money);
    const s = bySection.get(r.section) ?? { section: r.section, rows: [], qty: 0, money: 0 };
    s.rows.push(r);
    s.qty += r.qty;
    s.money = cents(s.money + r.money);
    bySection.set(r.section, s);
  }
  const sections = Array.from(bySection.values());
  sections.forEach((s) => s.rows.sort((a, b) => b.qty - a.qty || a.item.localeCompare(b.item)));
  sections.sort((a, b) => b.money - a.money);

  return {
    sections,
    qty: sections.reduce((n, s) => n + s.qty, 0),
    money: cents(sections.reduce((n, s) => n + s.money, 0)),
    orders: orderCount,
  };
}
