import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { getTenant } from "../tenant/tenant-context";
import { ALL_ACCESS_ROLES } from "./permissions.constants";
import { ROLE_ALIASES } from "./role-rules";

// Who may hold which role, and who may manage whom. Kept apart from the
// owner's permission grid on purpose: the grid is a setting, these are rules
// no setting can switch off.

/** "Super Admin", "super-admin", " OWNER " … all mean the same role. */
export function normalizeRole(role: unknown): string {
  return String(role ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
}

/** Platform admins and owners: accounts that reach beyond one branch. */
export function isPrivilegedRole(role: unknown): boolean {
  return ALL_ACCESS_ROLES.includes(normalizeRole(role));
}

const ROLE_SHAPE = /^[a-z][a-z0-9_]{0,31}$/;

/**
 * The role for a branch staff account, cleaned up. Owner and platform roles
 * are never given out from a branch: they are created by the platform admin
 * only (PlatformService), whatever the caller sent.
 */
export function branchStaffRole(role: unknown, fallback = "employee"): string {
  // "Waiter", "waiter" or "cafe waiter" (from a JSON or CSV file) all become
  // the one real role name: the waiter app and the till look for that name.
  const clean = normalizeRole(role);
  if (!clean) return fallback;
  const raw = ROLE_ALIASES[clean] ?? clean;
  if (isPrivilegedRole(raw)) {
    throw new ForbiddenException("Only the platform admin can add owners.");
  }
  if (!ROLE_SHAPE.test(raw)) {
    throw new BadRequestException("Choose a role from the list.");
  }
  return raw;
}

/** Every stored role name that means this role, old names too. */
export function sameRoleNames(role: string): string[] {
  const clean = normalizeRole(role);
  const main = ROLE_ALIASES[clean] ?? clean;
  return [main, ...Object.keys(ROLE_ALIASES).filter((k) => ROLE_ALIASES[k] === main)];
}

// Staff who work the floor. They sign in on shared phones and tills with a
// short PIN, so they can never manage accounts, roles or devices — even if the
// permission grid says so.
const FLOOR_ROLES = new Set([
  "cafe_waiter",
  "waiter",
  "cashier",
  "cafe_cashier",
  "kitchen_staff",
  "kitchen",
  "barista",
  "tablet",
  "host",
  "supervisor",
  "housekeeping",
  "employee",
]);

export function isFloorRole(role: unknown): boolean {
  return FLOOR_ROLES.has(normalizeRole(role));
}

/** Resources a floor role may read but never change. */
export const MANAGER_ONLY_RESOURCES = new Set(["staff", "roles", "devices"]);

// Storekeepers and purchasers have a short fixed list of pages (stores and
// requests). Orders and money are never theirs, whatever the role settings
// say: every switch starts "on", so without this the server would send a
// storekeeper the café's sales.
const NO_MONEY_ROLES = new Set(["storekeeper", "purchaser", "control_person", "tablet", "kitchen_staff", "kitchen", "barista"]);

export function isNoMoneyRole(role: unknown): boolean {
  return NO_MONEY_ROLES.has(normalizeRole(role));
}

/** Resources closed to those roles, reading too. */
export const MONEY_RESOURCES = [
  "orders",
  "order_cancellation",
  "payments",
  "items_sold",
  "reports",
  "expenses",
  "customers",
] as const;

/** Is the caller an owner or platform admin (by token scope, not by a header)? */
export function callerIsOwnerTier(): boolean {
  const t = getTenant();
  return t?.scope === "owner" || t?.scope === "platform";
}

/**
 * Branch tools must not touch an owner or platform account, even one that
 * somehow carries a branch. Owners and platform admins manage those.
 */
export function assertCanManageAccount(target: { role?: string | null }): void {
  if (isPrivilegedRole(target.role) && !callerIsOwnerTier()) {
    throw new ForbiddenException("Only the owner can change this account.");
  }
}
