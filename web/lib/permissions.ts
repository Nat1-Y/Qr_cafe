// Client-side RBAC: resources, roles, and the cached permission matrix that
// drives the sidebar nav and the route guard. Kept in sync with the backend's
// backend/src/common/permissions/permissions.constants.ts.

import { apiFetch, tokenRole } from "./api";
import { roleLabel } from "./auth";
import { hasFixedPages, ownFirstPage, roleMayOpen } from "./role-pages";
import { windowPersonId } from "./window-session";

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

// The lists themselves (what each role starts with, what is locked) are in
// lib/shared/role-rules.ts, the same file the server uses.
import {
  ACTIONS,
  ALL_ACCESS_ROLES,
  CONFIGURABLE_ROLES as CONFIGURABLE_ROLE_VALUES,
  allAllowedMatrix,
  isAllAccessRole,
  noneAllowedMatrix,
  STOREKEEPER_PAGE_KEYS,
  STOREKEEPER_PAGE_PATHS,
  cleanStorekeeperPages,
  storekeeperPageOf,
  type StorekeeperPage,
  type Action,
  type PermissionMatrix,
  type ResourcePermissions,
} from "./shared/role-rules";

export { ACTIONS, ALL_ACCESS_ROLES, isAllAccessRole };
export type { Action, PermissionMatrix, ResourcePermissions };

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
  { id: "menu", label: "Menu", routes: ["/dashboard/menu", "/dashboard/fb"] },
  { id: "stock_locations", label: "Store locations", routes: ["/dashboard/inventory/locations"] },
  { id: "transfers", label: "Move items", routes: ["/dashboard/inventory/transfers"] },
  { id: "inventory", label: "Inventory", routes: ["/dashboard/inventory", "/dashboard/store/locations", "/dashboard/store/sold"] },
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
export const CONFIGURABLE_ROLES: { value: string; readonly label: string }[] =
  CONFIGURABLE_ROLE_VALUES.map((value) => ({
    value,
    get label() {
      return roleLabel(value);
    },
  }));

// Owners see everything; staff see nothing until their real permissions load.
function fallbackMatrix(): PermissionMatrix {
  return isAllAccessRole(currentRole()) ? allAllowedMatrix() : noneAllowedMatrix();
}

// A person's own app window on a shared tablet keeps its own copy, so another
// person signing in in their own app icon never changes this one.
const BASE_KEY = "pa_permissions";
const forWindow = (key: string) => {
  const id = windowPersonId();
  return id ? `${key}:${id}` : key;
};
const storageKey = () => forWindow(BASE_KEY);

// In-memory cache so `can()` is synchronous for nav/guard renders.
let cached: PermissionMatrix | null = null;

// Counts up whenever the permissions (or who is signed in) change, so the side
// menu and the page guard draw again with the new answer.
let version = 0;
const listeners = new Set<() => void>();

function changed() {
  version++;
  listeners.forEach((l) => l());
}

export const permissionsVersion = () => version;

export function onPermissionsChange(listener: () => void): () => void {
  listeners.add(listener);
  // Someone signed in or out in another tab of this browser.
  const onStorage = (e: StorageEvent) => {
    if (e.key !== null && !e.key.startsWith(BASE_KEY) && e.key !== "pa_user") return;
    cached = null;
    changed();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Are this person's real permissions here yet? */
export function permissionsLoaded(): boolean {
  return typeof window !== "undefined" && localStorage.getItem(storageKey()) !== null;
}

function readCache(): PermissionMatrix {
  if (cached) return cached;
  if (typeof window === "undefined") return allAllowedMatrix();
  try {
    const raw = localStorage.getItem(storageKey());
    cached = raw ? (JSON.parse(raw) as PermissionMatrix) : fallbackMatrix();
  } catch {
    cached = fallbackMatrix();
  }
  return cached;
}

export function setPermissions(matrix: PermissionMatrix) {
  cached = matrix;
  if (typeof window !== "undefined") {
    localStorage.setItem(storageKey(), JSON.stringify(matrix));
  }
  changed();
}

// A storekeeper's own pages (the owner picks them per person). Loaded with
// the permissions; until then (or for an old saved copy) all five.
const PAGES_KEY = "pa_storekeeper_pages";
const pagesKey = () => forWindow(PAGES_KEY);

export function myStorekeeperPages(): StorekeeperPage[] {
  if (typeof window === "undefined") return [...STOREKEEPER_PAGE_KEYS];
  try {
    const raw = localStorage.getItem(pagesKey());
    return raw ? cleanStorekeeperPages(JSON.parse(raw)) : [...STOREKEEPER_PAGE_KEYS];
  } catch {
    return [...STOREKEEPER_PAGE_KEYS];
  }
}

function setStorekeeperPages(pages: unknown) {
  if (typeof window === "undefined") return;
  if (Array.isArray(pages)) localStorage.setItem(pagesKey(), JSON.stringify(cleanStorekeeperPages(pages)));
  else localStorage.removeItem(pagesKey());
}

export function clearPermissions() {
  cached = null;
  if (typeof window !== "undefined") localStorage.removeItem(storageKey());
  setStorekeeperPages(null);
  changed();
}

// Fetch the signed-in user's effective matrix and cache it. Called after login
// and on dashboard mount so nav/guard reflect the latest config.
export async function fetchMyPermissions(): Promise<PermissionMatrix> {
  try {
    const res = await apiFetch<{ data: { permissions: PermissionMatrix; storekeeper_pages?: string[] } }>(
      "/role-permissions/me",
    );
    const matrix = res?.data?.permissions ?? fallbackMatrix();
    setStorekeeperPages(res?.data?.storekeeper_pages);
    setPermissions(matrix);
    return matrix;
  } catch {
    // On failure keep what was loaded before. With nothing loaded, owners
    // still see everything, but staff never do: a failed load must not open
    // the owner's pages to them. It isn't saved, so the next try still counts.
    return permissionsLoaded() ? readCache() : fallbackMatrix();
  }
}

export function can(resource: ResourceId, action: Action = "read"): boolean {
  if (isAllAccessRole(currentRole())) return true;
  const m = readCache();
  // Anything not in the list is closed: the server sends every switch.
  return m[resource]?.[action] ?? false;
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

/**
 * May this role open this page? "wait" = their permissions aren't here yet, so
 * show nothing of the page until they are.
 */
export function pageAccess(role: string | null | undefined, pathname: string): "yes" | "no" | "denied" | "wait" {
  if (!roleMayOpen(role, pathname)) return "no";
  if (role === "storekeeper") {
    // Only the pages the owner gave this storekeeper; the others quietly
    // send them to their first page.
    const page = storekeeperPageOf(pathname);
    if (!page) return "yes";
    if (!permissionsLoaded()) return "wait";
    return myStorekeeperPages().includes(page) ? "yes" : "no";
  }
  if (isAllAccessRole(role) || hasFixedPages(role)) return "yes";
  const resource = resourceForPath(pathname);
  if (!resource) return "yes";
  if (!permissionsLoaded()) return "wait";
  return can(resource, "read") ? "yes" : "denied";
}

// The dashboard route a role should land on after sign-in: its own page where
// it has one, else the first page it's allowed to read.
export function landingRoute(role?: string | null): string {
  if (role === "storekeeper") {
    const first = myStorekeeperPages()[0];
    if (!first) return "/dashboard/profile";
    return first === "stores" ? "/dashboard/store/locations" : STOREKEEPER_PAGE_PATHS[first];
  }
  const own = ownFirstPage(role);
  if (own) {
    // Owners, storekeepers and purchasers always have theirs. The others'
    // page can be switched off for their role.
    const needs: ResourceId | null = role === "fb_manager" ? "menu" : isAllAccessRole(role) || hasFixedPages(role) ? null : resourceForPath(own);
    if (!needs || !permissionsLoaded() || can(needs)) return own;
  }
  // Not loaded (bad internet): the page guard loads them and decides there.
  if (!permissionsLoaded()) return "/dashboard/orders";
  for (const r of RESOURCES) {
    // Skip capability-only resources (no route of their own, e.g. cancel-orders).
    if (r.routes[0] && can(r.id, "read")) return r.routes[0];
  }
  // Nothing switched on for this role: their own profile is always theirs.
  return "/dashboard/profile";
}
