// Which pages belong to which role: the part that never depends on the
// owner's permission settings. No imports, because proxy.ts (which runs before
// a page is sent) and the app itself must both answer from this one list. When
// they disagreed, staff saw the owner's page for a moment after signing in.

const OWNER_ROLES = ["super_admin", "owner", "business_admin"];

const isOwnerRole = (role?: string | null) => !!role && OWNER_ROLES.includes(role);

/** The owner's money and the cards that lead to it: never for staff, whatever the roles say. */
export const OWNER_PAGES = [
  "/dashboard/home",
  "/dashboard/daily",
  "/dashboard/overview",
  "/dashboard/payments/mine",
  "/dashboard/debts",
  "/dashboard/waiter-wallet",
  "/dashboard/expenses/profit",
  "/dashboard/expenses/percents",
  "/dashboard/settings/cash-in",
  "/dashboard/settings/purchase-steps",
  "/dashboard/settings/request-printing",
  "/dashboard/store/day-book",
];

/** Storekeepers see only their stores, their requests and their profile. */
export const STOREKEEPER_PAGES = ["/dashboard/store", "/dashboard/requests", "/dashboard/profile"];
/** Purchasers see only what they must buy. */
export const PURCHASER_PAGES = ["/dashboard/purchases", "/dashboard/requests/history", "/dashboard/profile"];
/** The control person takes the cash at closing time: one page and their profile. */
export const CONTROL_PERSON_PAGES = ["/dashboard/cash-in", "/dashboard/profile"];
/** Tablet people (and the old Kitchen / Barista names): only the order tablet, never a dashboard page. */
const TABLET_ROLES = ["tablet", "kitchen_staff", "kitchen", "barista"];
export const isTabletRole = (role?: string | null) => !!role && TABLET_ROLES.includes(role);
/** Pages only the control person (and owners) open. */
const CONTROL_ONLY_PAGES = ["/dashboard/cash-in"];
/** What the control person wrote: only owners and the food & drinks manager. */
export const CONTROL_REPORT_PAGES = ["/dashboard/control-report"];

const under = (pages: string[], pathname: string) =>
  pages.some((p) => pathname === p || pathname.startsWith(p + "/"));

/** Has this role a fixed, short list of pages (no permission settings needed)? */
export function hasFixedPages(role?: string | null): boolean {
  return role === "storekeeper" || role === "purchaser" || role === "control_person";
}

/** May this role ever open this page? (Staff permissions are checked on top of this.) */
export function roleMayOpen(role: string | null | undefined, pathname: string): boolean {
  if (isOwnerRole(role)) return true;
  if (isTabletRole(role)) return false;
  if (under(OWNER_PAGES, pathname)) return false;
  if (role === "storekeeper") return under(STOREKEEPER_PAGES, pathname);
  if (role === "purchaser") return under(PURCHASER_PAGES, pathname);
  if (role === "control_person") return under(CONTROL_PERSON_PAGES, pathname);
  if (under(CONTROL_REPORT_PAGES, pathname)) return role === "fb_manager";
  return !under(CONTROL_ONLY_PAGES, pathname);
}

/** A role's own first page, or null when it depends on their permissions. */
export function ownFirstPage(role?: string | null): string | null {
  switch (role) {
    case "super_admin":
      return "/dashboard/overview";
    case "owner":
    case "business_admin":
      return "/dashboard/home";
    case "storekeeper":
      return "/dashboard/store/locations";
    case "purchaser":
      return "/dashboard/purchases";
    case "control_person":
      return "/dashboard/cash-in";
    case "fb_manager":
      return "/dashboard/fb";
    case "supervisor":
    case "housekeeping":
      return "/dashboard/housekeeping";
    case "buyer":
      return "/dashboard/buying";
    case "tablet":
    case "kitchen_staff":
    case "kitchen":
    case "barista":
      return "/kitchen";
    default:
      return null;
  }
}
