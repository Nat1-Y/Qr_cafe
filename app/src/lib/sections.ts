// GENERATED FILE — do not edit. Edit shared/ordering/sections.ts and run `node scripts/sync-shared.mjs`.
/**
 * A cashier can be held to some menu sections (Coffee, Bar1, Kitchen1 …): they
 * see and take money for those only. One order can be paid section by section,
 * by different cashiers.
 *
 * The server can't see who stands at the till, so the till keeps these rules
 * itself, also without internet. Same sums as backend order-sections.ts.
 */

/** One spelling for a section: "Hot Drinks", "hot_drinks" and "hot-drinks" are the same. */
export const sectionKey = (value: unknown): string =>
  String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "-");

/** The sections on a staff row. null = this person sees everything. */
export function sectionsOfUser(user: any): string[] | null {
  if (String(user?.role ?? "").toLowerCase() !== "cashier") return null;
  // The staff list calls it cashier_departments, signing in calls it departments.
  const raw = user.cashier_departments ?? user.departments;
  const list = Array.from(new Set((Array.isArray(raw) ? raw : []).map(sectionKey).filter(Boolean)));
  return list.length > 0 ? list : null;
}

const CASHIER_ROLES = new Set(["cashier", "cafe_cashier"]);
const isOff = (u: any) => [false, 0, "0", "false"].includes(u?.is_active);

/**
 * Sections that no switched-on cashier looks after: a section added after the
 * cashiers were set up, an old section that still has items, or items with no
 * section ("other"). Every section cashier gets these too, so an order is never
 * hidden from all cashiers. Empty when some cashier has "All sections".
 * Same rule as the backend's sectionsNobodyHas.
 */
export function sectionsNobodyHas(staff: any[], knownSections: unknown[]): string[] {
  const taken = new Set<string>();
  for (const u of staff) {
    if (!CASHIER_ROLES.has(String(u?.role ?? "").toLowerCase()) || isOff(u)) continue;
    const own = sectionsOfUser({ ...u, role: "cashier" });
    if (!own) return [];
    own.forEach((s) => taken.add(s));
  }
  const all = new Set<string>(["other", ...knownSections.map(sectionKey)]);
  return Array.from(all).filter((s) => s && !taken.has(s));
}

export type SectionPayment = { id: string; department: string; amount: number };
export type SectionDue = { department: string; total: number; paid: number; left: number };

const metaOf = (row: any): any => {
  if (typeof row?.meta !== "string") return row?.meta ?? null;
  try {
    return JSON.parse(row.meta);
  } catch {
    return null;
  }
};

/** True for money taken for one section of an order, not for all of it. */
export const isSectionPayment = (payment: any): boolean => metaOf(payment)?.scope === "department";

/** The section a payment was taken for ("" when it was for the whole order). */
export const paymentSection = (payment: any): string =>
  isSectionPayment(payment) ? sectionKey(metaOf(payment)?.department) : "";

const VOID = new Set(["cancelled", "canceled", "voided", "deleted", "refunded", "failed"]);
const isVoid = (p: any) => VOID.has(String(p?.status ?? "").toLowerCase());

/** Finds an item's section; items made without one take it from the menu. */
export type SectionFinder = (item: any) => string;
export const sectionFinder =
  (menuSectionById?: Map<string, string>): SectionFinder =>
  (item) =>
    sectionKey(item?.main_category) ||
    menuSectionById?.get(String(item?.menu_item_id ?? "")) ||
    "other";

const cents = (n: number) => Math.round(n * 100) / 100;

const lineTotal = (item: any): number => {
  const subtotal = parseFloat(item?.subtotal);
  if (Number.isFinite(subtotal)) return subtotal;
  return (parseFloat(item?.unit_price ?? item?.price) || 0) * (parseFloat(item?.quantity) || 0);
};

/**
 * Every section payment for an order: the ones the server told us about (other
 * tills, the web) and the ones on this till, each counted once.
 */
export function sectionPaymentsOf(order: any, localPayments: any[]): SectionPayment[] {
  const byId = new Map<string, SectionPayment>();
  const fromServer = metaOf(order)?.section_payments;
  for (const p of Array.isArray(fromServer) ? fromServer : []) {
    if (p?.id) byId.set(String(p.id), { id: String(p.id), department: sectionKey(p.department), amount: Number(p.amount) || 0 });
  }
  for (const p of localPayments) {
    if (String(p?.order_id) !== String(order?.id) || !isSectionPayment(p)) continue;
    if (isVoid(p)) byId.delete(String(p.id));
    else byId.set(String(p.id), { id: String(p.id), department: paymentSection(p), amount: Number(p.amount) || 0 });
  }
  return Array.from(byId.values());
}

/** What each section has to pay, in the order of the items. */
export function sectionDues(items: any[], paid: SectionPayment[], find: SectionFinder): SectionDue[] {
  const totals = new Map<string, number>();
  for (const it of items) totals.set(find(it), (totals.get(find(it)) ?? 0) + lineTotal(it));
  return Array.from(totals, ([department, sum]) => {
    const total = cents(sum);
    const got = cents(paid.filter((p) => p.department === department).reduce((s, p) => s + p.amount, 0));
    return { department, total, paid: got, left: Math.max(0, cents(total - got)) };
  });
}

const sumOf = (dues: SectionDue[], key: "total" | "paid" | "left") => cents(dues.reduce((s, d) => s + d[key], 0));

/**
 * An order on the "To pay" list: only the items and money still to be paid, and
 * only this cashier's sections (null = all). null when nothing is left to pay.
 */
export function orderToPay(order: any, sections: string[] | null, paid: SectionPayment[], find: SectionFinder): any | null {
  if (!sections && paid.length === 0) return order;
  const all = Array.isArray(order?.items) ? order.items : [];
  const mine = sections ? all.filter((it: any) => sections.includes(find(it))) : all;
  const dues = sectionDues(mine, paid, find);
  const left = sumOf(dues, "left");
  if (left <= 0) return null;
  const open = new Set(dues.filter((d) => d.left > 0).map((d) => d.department));
  return {
    ...order,
    items: mine.filter((it: any) => open.has(find(it))),
    total_amount: left,
    already_paid: sumOf(dues, "paid"),
    section_scoped: sections !== null,
    other_sections: mine.length < all.length,
  };
}

/**
 * The part of an order a section cashier may see on every other page: their
 * items, their money, paid once their own sections are. null = nothing theirs.
 */
export function orderForSections(order: any, sections: string[], paid: SectionPayment[], find: SectionFinder): any | null {
  const all = Array.isArray(order?.items) ? order.items : [];
  const items = all.filter((it: any) => sections.includes(find(it)));
  if (items.length === 0) return null;
  const dues = sectionDues(items, paid, find);
  const before = String(order?.payment_status ?? "").toLowerCase();
  const isPaid = before === "paid" || sumOf(dues, "left") <= 0;
  return {
    ...order,
    items,
    total_amount: sumOf(dues, "total"),
    payment_status: VOID.has(before) ? order.payment_status : isPaid ? "paid" : "pending",
    section_scoped: true,
    other_sections: items.length < all.length,
  };
}
