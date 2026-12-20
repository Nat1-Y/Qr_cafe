import { ForbiddenException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { users } from "../../db/schema";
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
 * The sections the signed-in cashier is held to, or null when they may see
 * everything (any other role, or a cashier with all sections). Read fresh each
 * time, so a change by the owner works at once.
 */
export async function mySections(): Promise<string[] | null> {
  const t = getTenant();
  if (!t || t.scope !== "branch" || !t.userId || !isCashier(t.role)) return null;
  const where = t.branchId
    ? and(eq(users.id, t.userId), eq(users.branch_id, t.branchId))
    : eq(users.id, t.userId);
  const [row] = await db.select({ meta: users.meta }).from(users).where(where).limit(1);
  const sections = sectionsFromMeta(row?.meta);
  return sections.length > 0 ? sections : null;
}

/** Stop a cashier who is held to some sections. */
export async function refuseSectionCashier(
  message = "You take payment for your section only.",
): Promise<void> {
  if (await mySections()) throw new ForbiddenException(message);
}
