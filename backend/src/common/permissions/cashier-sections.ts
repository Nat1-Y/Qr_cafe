import { ForbiddenException } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { mainCategories, menuItems, users } from "../../db/schema";
import { getTenant } from "../tenant/tenant-context";

// A cashier can be held to some menu sections (Staff → Add staff → Cashier, or
// the person → Sections). They then see and take money for those sections only.
// The list lives on the user's meta as `cashier_departments` (section slugs).
// An empty list means "All sections": whole orders, like before.
//
// The till app has no sign-in token, so these checks don't see who is at the
// till; the till keeps the same rule itself (app/src/lib/sections.ts).

const CASHIER_ROLES = new Set(["cashier", "cafe_cashier"]);

export const isCashier = (role?: string | null) => !!role && CASHIER_ROLES.has(role);

/**
 * One spelling for a section: "Hot Drinks", "hot_drinks" and "hot-drinks" are
 * the same one. The web (lib/cashier/queue.ts), the till (lib/sections.ts) and
 * orderHasSections (SQL) do exactly the same.
 */
export const sectionKey = (value: unknown): string =>
  String(value ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "-");

/** Section slugs, cleaned: one spelling, no blanks, no repeats. */
export function cleanSections(raw: unknown): string[] {
  return Array.from(new Set((Array.isArray(raw) ? raw : []).map(sectionKey).filter(Boolean)));
}

/** The sections on a user's meta (always a list; empty = all sections). */
export function sectionsFromMeta(meta: unknown): string[] {
  return cleanSections((meta as { cashier_departments?: unknown } | null)?.cashier_departments);
}

/**
 * Sections that no switched-on cashier looks after: a section added after the
 * cashiers were set up, an old section that still has items, or items with no
 * section ("other"). Every section cashier gets these too, so an order is never
 * hidden from all cashiers. Empty when some cashier has "All sections".
 * The till does the same (app/src/lib/sections.ts, sectionsNobodyHas).
 */
export async function sectionsNobodyHas(branchId: string): Promise<string[]> {
  const cashiers = await db
    .select({ meta: users.meta, is_active: users.is_active })
    .from(users)
    .where(and(eq(users.branch_id, branchId), inArray(users.role, Array.from(CASHIER_ROLES))));
  const taken = new Set<string>();
  for (const c of cashiers) {
    if (c.is_active === false) continue;
    const own = sectionsFromMeta(c.meta);
    if (own.length === 0) return [];
    own.forEach((s) => taken.add(s));
  }
  const [saved, onMenu] = await Promise.all([
    db.select({ slug: mainCategories.slug }).from(mainCategories).where(eq(mainCategories.branch_id, branchId)),
    db
      .selectDistinct({ main: menuItems.main_category, category: menuItems.category })
      .from(menuItems)
      .where(eq(menuItems.branch_id, branchId)),
  ]);
  // Same order as orderHasSections: the item's section, else its category.
  const all = new Set<string>(["other"]);
  saved.forEach((r) => all.add(sectionKey(r.slug)));
  onMenu.forEach((r) => all.add(sectionKey(r.main) || sectionKey(r.category) || "other"));
  return Array.from(all).filter((s) => s && !taken.has(s));
}

/**
 * The sections the signed-in cashier is held to, or null when they may see
 * everything (any other role, or a cashier with all sections). Read fresh each
 * time, so a change by the owner works at once. Includes the sections nobody
 * looks after (see sectionsNobodyHas).
 */
export async function mySections(): Promise<string[] | null> {
  const t = getTenant();
  if (!t || t.scope !== "branch" || !t.userId || !isCashier(t.role)) return null;
  const where = t.branchId
    ? and(eq(users.id, t.userId), eq(users.branch_id, t.branchId))
    : eq(users.id, t.userId);
  const [row] = await db
    .select({ meta: users.meta, branch_id: users.branch_id })
    .from(users)
    .where(where)
    .limit(1);
  const sections = sectionsFromMeta(row?.meta);
  if (sections.length === 0) return null;
  const branchId = t.branchId ?? row?.branch_id;
  const extra = branchId ? await sectionsNobodyHas(branchId) : [];
  return Array.from(new Set([...sections, ...extra]));
}

/** Stop a cashier who is held to some sections. */
export async function refuseSectionCashier(
  message = "You take payment for your section only.",
): Promise<void> {
  if (await mySections()) throw new ForbiddenException(message);
}
