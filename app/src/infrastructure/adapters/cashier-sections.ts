import { inArray } from "drizzle-orm";
import { localDbTables } from "@/db/localDb";
import { findById, readRows, readRowsWhere } from "@/infrastructure/database/local-db-query";
import { getSessionUser } from "@/shared/utils/sessionUser";
import {
  orderForSections,
  orderToPay,
  paymentSection,
  sectionFinder,
  sectionKey,
  sectionPaymentsOf,
  sectionsNobodyHas,
  sectionsOfUser,
  type SectionFinder,
} from "@/lib/sections";

/**
 * The sections of the cashier who is signed in, or null when they may see
 * everything. Read from the staff list each time, so a change by the owner
 * counts after the next sync, without signing in again. Also holds the sections
 * no cashier looks after, so no order is left out of every cashier's list.
 */
export async function mySections(): Promise<string[] | null> {
  const me = getSessionUser();
  if (!me?.id || String(me.role ?? "").toLowerCase() !== "cashier") return null;
  const saved = await findById(localDbTables.users, String(me.id));
  const known = saved && (saved.cashier_departments ?? saved.departments) != null;
  const own = sectionsOfUser(known ? { ...saved, role: me.role } : me);
  if (!own) return null;
  try {
    const [staff, savedSections, menu] = await Promise.all([
      readRows(localDbTables.users),
      readRows(localDbTables.mainCategories),
      readRows(localDbTables.menuItems),
    ]);
    const knownSections = [
      ...savedSections.map((c: any) => c.slug || c.name),
      ...menu.map((m: any) => sectionKey(m.main_category) || sectionKey(m.category)),
    ];
    return Array.from(new Set([...own, ...sectionsNobodyHas(staff, knownSections)]));
  } catch {
    return own;
  }
}

/** Items made on a till can be missing their section: look it up on the menu. */
export async function sectionFinderFor(orders: any[]): Promise<SectionFinder> {
  const missing = orders.some((o) => (Array.isArray(o?.items) ? o.items : []).some((it: any) => !sectionKey(it?.main_category)));
  if (!missing) return sectionFinder();
  const menu = await readRows(localDbTables.menuItems);
  return sectionFinder(
    new Map(menu.map((m: any) => [String(m.id), sectionKey(m.main_category) || sectionKey(m.category)] as [string, string])),
  );
}

const CHUNK = 500;

export async function localPaymentsFor(orders: any[]): Promise<any[]> {
  const ids = orders.map((o) => String(o?.id ?? "")).filter(Boolean);
  const out: any[] = [];
  for (let i = 0; i < ids.length; i += CHUNK) {
    const part = ids.slice(i, i + CHUNK);
    out.push(...(await readRowsWhere(localDbTables.payments, inArray(localDbTables.payments.order_id, part))));
  }
  return out;
}

const groupByOrder = (payments: any[]) => {
  const map = new Map<string, any[]>();
  for (const p of payments) {
    const key = String(p?.order_id);
    const list = map.get(key);
    if (list) list.push(p);
    else map.set(key, [p]);
  }
  return map;
};

/** The "To pay" list for whoever is signed in. */
export async function ordersToPay(orders: any[]): Promise<any[]> {
  if (orders.length === 0) return orders;
  const sections = await mySections();
  const byOrder = groupByOrder(await localPaymentsFor(orders));
  const withPaid = orders.map((order) => ({ order, paid: sectionPaymentsOf(order, byOrder.get(String(order.id)) ?? []) }));
  // Nobody here works by section: leave the list exactly as it is.
  if (!sections && withPaid.every((x) => x.paid.length === 0)) return orders;
  const find = await sectionFinderFor(orders);
  return withPaid.map(({ order, paid }) => orderToPay(order, sections, paid, find)).filter(Boolean);
}

/** Orders as the signed-in cashier may see them. Only for showing, never for saving or printing tickets. */
export async function ordersForMe(orders: any[]): Promise<any[]> {
  const sections = await mySections();
  if (!sections || orders.length === 0) return orders;
  const byOrder = groupByOrder(await localPaymentsFor(orders));
  const find = await sectionFinderFor(orders);
  return orders
    .map((o) => orderForSections(o, sections, sectionPaymentsOf(o, byOrder.get(String(o.id)) ?? []), find))
    .filter(Boolean);
}

/** Payments taken for the signed-in cashier's sections. */
export async function paymentsForMe(payments: any[]): Promise<any[]> {
  const sections = await mySections();
  return sections ? payments.filter((p) => sections.includes(paymentSection(p))) : payments;
}
