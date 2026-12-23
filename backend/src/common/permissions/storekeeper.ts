import { ForbiddenException } from "@nestjs/common";
import { and, eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { users } from "../../db/schema";
import { getTenant } from "../tenant/tenant-context";
import { storekeeperPagesFromMeta, type StorekeeperPage } from "./role-rules";

// Storekeepers work only in the stores the owner gave them (Staff → the
// person → Stores). The list lives on the user's meta as
// `store_location_ids`, so no table change is needed. They can't add, change or
// delete items by hand: things come in only through an Item request or a
// Purchase request (modules/store-requests).

export const STOREKEEPER_ROLE = "storekeeper";

export const isStorekeeper = (role?: string | null) => role === STOREKEEPER_ROLE;

/** The store ids on a user's meta (always an array). */
export function storeIdsFromMeta(meta: unknown): string[] {
  const raw = (meta as { store_location_ids?: unknown } | null)?.store_location_ids;
  return Array.isArray(raw) ? raw.map((x) => String(x)).filter(Boolean) : [];
}

/** True when the person making this request is a storekeeper. */
export function callerIsStorekeeper(): boolean {
  const t = getTenant();
  return !!t && t.scope === "branch" && isStorekeeper(t.role);
}

/**
 * The stores the signed-in storekeeper may use, or null when the caller is not
 * a storekeeper (then the normal role rules apply).
 */
export async function myStoreIds(): Promise<string[] | null> {
  const t = getTenant();
  if (!callerIsStorekeeper()) return null;
  if (!t?.userId) return [];
  const where = t.branchId
    ? and(eq(users.id, t.userId), eq(users.branch_id, t.branchId))
    : eq(users.id, t.userId);
  const [row] = await db.select({ meta: users.meta }).from(users).where(where).limit(1);
  return row ? storeIdsFromMeta(row.meta) : [];
}

/**
 * The pages the signed-in storekeeper has (the owner picks them per person),
 * or null when the caller is not a storekeeper.
 */
export async function myStorekeeperPages(): Promise<StorekeeperPage[] | null> {
  const t = getTenant();
  if (!callerIsStorekeeper()) return null;
  if (!t?.userId) return [];
  const [row] = await db.select({ meta: users.meta }).from(users).where(eq(users.id, t.userId)).limit(1);
  return row ? storekeeperPagesFromMeta(row.meta) : [];
}

/** Stop a storekeeper whose owner did not give them this page. */
export async function refuseIfPageOff(page: StorekeeperPage, message = "This page is not open for you. Ask the owner.") {
  const pages = await myStorekeeperPages();
  if (pages !== null && !pages.includes(page)) throw new ForbiddenException(message);
}

/** Stop storekeepers from adding, changing or removing things by hand. */
export function refuseStorekeeper(
  message = "You can't add or change items here. Send an item request or a purchase request.",
) {
  if (callerIsStorekeeper()) throw new ForbiddenException(message);
}
