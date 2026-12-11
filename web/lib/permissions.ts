// Client-side RBAC: resources, roles, and the cached permission matrix that
// drives the sidebar nav and the route guard. Kept in sync with the backend's
// backend/src/common/permissions/permissions.constants.ts.

import { apiFetch, tokenRole } from "./api";
import { roleLabel } from "./auth";

// Read the signed-in user's role straight from storage to avoid a circular
// import with lib/auth.ts (which calls fetchMyPermissions here on login).
function currentRole(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    // The sign-in token's role first; the saved copy only when there is none.
    return tokenRole() ?? JSON.parse(localStorage.getItem("pa_user") || "null")?.role;
  } catch {
    return undefined;
  }
}

export const ACTIONS = ["read", "write", "update", "delete"] as const;
export type Action = (typeof ACTIONS)[number];

export type ResourcePermissions = Record<Action, boolean> & {
  // Stock-location ids this permission is restricted to. Only meaningful for
  // LOCATION_SCOPED_RESOURCES below. An empty/missing list means NO
  // locations — unlike the CRUD flags, which default open when unset.
  locations?: string[];
};
export type PermissionMatrix = Record<string, ResourcePermissions>;

// Resources whose permission also carries a stock-location allow-list.
export const LOCATION_SCOPED_RESOURCES: ResourceId[] = ["inventory", "transfers"];

export type ResourceId =
  | "orders"
  | "order_cancellation"
  | "payments"
  | "items_sold"
  | "tables"
  | "menu"
  | "inventory"
  | "stock_locations"
  | "transfers"
  | "staff"
  | "staff_penalty"
  | "customers"
  | "reports"
  | "expenses"
  | "settings"
  | "payment_methods"
  | "roles"
  | "devices"
  | "housekeeping"
  | "procurement";

// Each resource and the dashboard routes it guards. `routes` are matched
// longest-prefix-first so nested pages resolve to the most specific resource.
export const RESOURCES: { id: ResourceId; label: string; routes: string[] }[] = [
  { id: "orders", label: "Orders", routes: ["/dashboard/orders"] },
  // Capability-only permission (no page of its own): controls who may cancel a
  // placed order from the dashboard. Guarded on the "delete" action. Empty
  // routes so it renders as a toggle row in the roles editor without appearing
  // in the sidebar / landing resolution.
  { id: "order_cancellation", label: "Cancel orders", routes: [] },
  { id: "items_sold", label: "Items sold", routes: ["/dashboard/payments/items"] },
  { id: "payments", label: "Payments", routes: ["/dashboard/payments"] },
  { id: "tables", label: "Tables", routes: ["/dashboard/tables"] },
  { id: "menu", label: "Menu", routes: ["/dashboard/menu"] },
  { id: "stock_locations", label: "Store locations", routes: ["/dashboard/inventory/locations"] },
  { id: "transfers", label: "Move items", routes: ["/dashboard/inventory/transfers"] },
  { id: "inventory", label: "Inventory", routes: ["/dashboard/inventory", "/dashboard/store/locations"] },
  { id: "staff", label: "Staff", routes: ["/dashboard/staff"] },
  // Capability-only permission (no page of its own): controls who may log
  // disciplinary penalties from the Staff → Penalties tab. Empty routes so it
  // renders as a toggle row in the roles editor without its own nav entry.
  { id: "staff_penalty", label: "Staff warnings & fines", routes: [] },
  { id: "customers", label: "Company accounts", routes: ["/dashboard/customers"] },
  { id: "reports", label: "Reports", routes: ["/dashboard/reports"] },
  { id: "expenses", label: "Expenses", routes: ["/dashboard/expenses"] },
  { id: "payment_methods", label: "Payment types", routes: ["/dashboard/settings/payment-methods"] },
  { id: "roles", label: "Roles", routes: ["/dashboard/settings/roles"] },
  { id: "devices", label: "Devices", routes: ["/dashboard/settings/devices"] },
  { id: "settings", label: "Settings", routes: ["/dashboard/settings"] },
  // The cafe cleaning list. Everyone with it can tap Done; only the owner and
  // managers can change the list (the server checks that).
  { id: "housekeeping", label: "Housekeeping", routes: ["/dashboard/housekeeping"] },
  // Buying: ask for items, approve, buy orders, goods in, bills, paying
  // suppliers, returns. Who does each step is fixed by role on the server.
  { id: "procurement", label: "Buying", routes: ["/dashboard/buying"] },
];

export const RESOURCE_IDS = RESOURCES.map((r) => r.id);

// Roles the owner can configure. super_admin / owner / business_admin are
// always full-access and never appear here. Labels come from roleLabel() in
// lib/auth.ts, read lazily because the two modules import each other.
const CONFIGURABLE_ROLE_VALUES = [
  "admin",
  "fb_manager",
  "finance",
  "cashier",
  "cafe_waiter",
  "kitchen_staff",
  "barista",
  "host",
  "storekeeper",
  "accountant",
  "housekeeping",
  "buyer",
  "purchaser",
];

export const CONFIGURABLE_ROLES: { value: string; readonly label: string }[] =
  CONFIGURABLE_ROLE_VALUES.map((value) => ({
    value,
    get label() {
      return roleLabel(value);
    },
  }));

export const ALL_ACCESS_ROLES = ["super_admin", "owner", "business_admin"];

export function isAllAccessRole(role?: string | null): boolean {
  return !!role && ALL_ACCESS_ROLES.includes(role);
}

// Nothing allowed: what staff get when their permissions can't be loaded.
function noneAllowedMatrix(): PermissionMatrix {
  const m: PermissionMatrix = {};
  for (const r of RESOURCE_IDS) {
    m[r] = {
      read: false,
      write: false,
      update: false,
      delete: false,
      ...(LOCATION_SCOPED_RESOURCES.includes(r) ? { locations: [] } : {}),
    };
  }
  return m;
}

// Owners see everything; staff see nothing until their real permissions load.
function fallbackMatrix(): PermissionMatrix {
  return isAllAccessRole(currentRole()) ? allAllowedMatrix() : noneAllowedMatrix();
}

function allAllowedMatrix(): PermissionMatrix {
  const m: PermissionMatrix = {};
  for (const r of RESOURCE_IDS) {
    m[r] = {
      read: true,
      write: true,
      update: true,
      delete: true,
      ...(LOCATION_SCOPED_RESOURCES.includes(r) ? { locations: [] } : {}),
    };
  }
  return m;
}

const STORAGE_KEY = "pa_permissions";

// In-memory cache so `can()` is synchronous for nav/guard renders.
let cached: PermissionMatrix | null = null;

function readCache(): PermissionMatrix {
  if (cached) return cached;
  if (typeof window === "undefined") return allAllowedMatrix();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    cached = raw ? (JSON.parse(raw) as PermissionMatrix) : fallbackMatrix();
  } catch {
    cached = fallbackMatrix();
  }
  return cached;
}

export function setPermissions(matrix: PermissionMatrix) {
  cached = matrix;
  if (typeof window !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(matrix));
  }
}

export function clearPermissions() {
  cached = null;
  if (typeof window !== "undefined") localStorage.removeItem(STORAGE_KEY);
}

// Fetch the signed-in user's effective matrix and cache it. Called after login
// and on dashboard mount so nav/guard reflect the latest config.
export async function fetchMyPermissions(): Promise<PermissionMatrix> {
  try {
    const res = await apiFetch<{ data: { permissions: PermissionMatrix } }>(
      "/role-permissions/me",
    );
    const matrix = res?.data?.permissions ?? fallbackMatrix();
    setPermissions(matrix);
    return matrix;
  } catch {
    // On failure keep what was loaded before. With nothing loaded, owners
    // still see everything, but staff never do: a failed load must not open
    // the owner's pages to them.
    if (typeof window !== "undefined" && localStorage.getItem(STORAGE_KEY)) return readCache();
    const m = fallbackMatrix();
    setPermissions(m);
    return m;
  }
}

export function can(resource: ResourceId, action: Action = "read"): boolean {
  if (isAllAccessRole(currentRole())) return true;
  const m = readCache();
  return m[resource]?.[action] ?? true;
}

// Resolve a pathname to the resource that guards it (longest prefix wins).
export function resourceForPath(pathname: string): ResourceId | null {
  let best: { id: ResourceId; len: number } | null = null;
  for (const r of RESOURCES) {
    for (const route of r.routes) {
      if (pathname === route || pathname.startsWith(route + "/")) {
        if (!best || route.length > best.len) best = { id: r.id, len: route.length };
      }
    }
  }
  return best?.id ?? null;
}

// The dashboard route a role should land on after sign-in: its own dashboard
// where possible, else the first page it's allowed to read.
/**
 * Storekeepers see only their stores, their requests and their profile;
 * purchasers only what they must buy. Any other page sends them home.
 */
export const STOREKEEPER_PAGES = ["/dashboard/store", "/dashboard/requests", "/dashboard/profile"];
export const PURCHASER_PAGES = ["/dashboard/purchases", "/dashboard/requests/history", "/dashboard/profile"];

const under = (pages: string[], pathname: string) =>
  pages.some((p) => pathname === p || pathname.startsWith(p + "/"));

export function storekeeperMayOpen(pathname: string): boolean {
  return under(STOREKEEPER_PAGES, pathname);
}

/** For roles with a fixed short list of pages: may they open this one? (true for other roles) */
export function fixedRoleMayOpen(role: string | null | undefined, pathname: string): boolean {
  if (role === "storekeeper") return under(STOREKEEPER_PAGES, pathname);
  if (role === "purchaser") return under(PURCHASER_PAGES, pathname);
  return true;
}

export function landingRoute(role?: string | null): string {
  if (role === "super_admin") return "/dashboard/overview";
  if (role === "owner" || role === "business_admin") return "/dashboard/home";
  if (role === "fb_manager" && can("menu")) return "/dashboard/fb";
  // Cleaning staff go straight to their list.
  if (role === "housekeeping" && can("housekeeping")) return "/dashboard/housekeeping";
  // Storekeepers start on their own stores; buyers on Buying.
  if (role === "storekeeper") return "/dashboard/store/locations";
  if (role === "purchaser") return "/dashboard/purchases";
  if (role === "buyer" && can("procurement")) return "/dashboard/buying";
  for (const r of RESOURCES) {
    // Skip capability-only resources (no route of their own, e.g. cancel-orders).
    if (r.routes[0] && can(r.id, "read")) return r.routes[0];
  }
  return "/dashboard/home";
}
