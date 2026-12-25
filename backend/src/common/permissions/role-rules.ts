// GENERATED FILE — do not edit. Edit shared/permissions/role-rules.ts and run `node scripts/sync-shared.mjs`.
// What each staff role may see and do: the one list the server and the web
// app both use (copied by scripts/sync-shared.mjs, so they can never disagree).
// No imports on purpose.
//
// Three layers, from strongest to weakest:
//   1. NEVER  – switches a role can never have, whatever the owner saves.
//               (A waiter never sees the money, never changes settings.)
//   2. NEEDED – switches a role always has, because its work stops without
//               them. (A waiter always takes orders.)
//   3. START  – what a role has until the owner changes it on the Roles page.
//               Everything not listed starts OFF.
// On the Roles page each area is one plain choice: No, Only look (just
// "see") or Yes (every switch). Starting sets use only those three.
// The owner's saved choices sit between 3 and 1/2: they replace START, and
// NEVER and NEEDED are put on top of them every time.

export const ACTIONS = ["read", "write", "update", "delete"] as const;
export type Action = (typeof ACTIONS)[number];

export type ResourcePermissions = Record<Action, boolean> & {
  // Store ids this permission is limited to (inventory and transfers only).
  // "*" means every store, also stores added later. Empty means no store.
  locations?: string[];
};
export type PermissionMatrix = Record<string, ResourcePermissions>;

/** "*" in a store list: every store, also ones added later. */
export const ALL_STORES = "*";

export const RESOURCES = [
  "orders",
  "order_cancellation",
  "payments",
  "items_sold",
  "tables",
  "menu",
  "inventory",
  "stock_locations",
  "transfers",
  "staff",
  "staff_penalty",
  "customers",
  "reports",
  "expenses",
  "settings",
  "payment_methods",
  "roles",
  "devices",
  "housekeeping",
  "procurement",
] as const;
export type Resource = (typeof RESOURCES)[number];

/** Resources that also carry a store list. */
export const STORE_RESOURCES: Resource[] = ["inventory", "transfers"];

// ── Switches ────────────────────────────────────────────────────────────────
// The Roles page shows only switches that really do something. Each switch
// opens one or more server actions together (GET = read, POST = write,
// PUT/PATCH = update, DELETE = delete). Actions no switch names are always off.

export type SwitchKey = "see" | "add" | "change" | "take" | "cancel" | "tick" | "move" | "work";
export type SwitchDef = { key: SwitchKey; actions: Action[] };

export const SWITCHES: Record<Resource, SwitchDef[]> = {
  orders: [
    { key: "see", actions: ["read"] },
    { key: "add", actions: ["write"] },
    { key: "change", actions: ["update"] },
  ],
  order_cancellation: [{ key: "cancel", actions: ["delete"] }],
  payments: [
    { key: "see", actions: ["read"] },
    { key: "take", actions: ["write", "update"] },
  ],
  items_sold: [{ key: "see", actions: ["read"] }],
  reports: [{ key: "see", actions: ["read"] }],
  expenses: [
    { key: "see", actions: ["read"] },
    { key: "add", actions: ["write"] },
    { key: "change", actions: ["update", "delete"] },
  ],
  tables: [
    { key: "see", actions: ["read"] },
    { key: "change", actions: ["write", "update", "delete"] },
  ],
  menu: [
    { key: "see", actions: ["read"] },
    { key: "change", actions: ["write", "update", "delete"] },
  ],
  inventory: [
    { key: "see", actions: ["read"] },
    { key: "change", actions: ["write", "update", "delete"] },
  ],
  stock_locations: [
    { key: "see", actions: ["read"] },
    { key: "change", actions: ["write", "update", "delete"] },
  ],
  transfers: [
    { key: "see", actions: ["read"] },
    { key: "move", actions: ["write", "update", "delete"] },
  ],
  staff: [
    { key: "see", actions: ["read"] },
    { key: "change", actions: ["write", "update", "delete"] },
  ],
  staff_penalty: [
    { key: "see", actions: ["read"] },
    { key: "add", actions: ["write"] },
    { key: "change", actions: ["update", "delete"] },
  ],
  customers: [
    { key: "see", actions: ["read"] },
    { key: "change", actions: ["write", "update", "delete"] },
  ],
  settings: [
    { key: "see", actions: ["read"] },
    { key: "change", actions: ["write", "update", "delete"] },
  ],
  payment_methods: [
    { key: "see", actions: ["read"] },
    { key: "change", actions: ["write", "update", "delete"] },
  ],
  roles: [
    { key: "see", actions: ["read"] },
    { key: "change", actions: ["write", "update", "delete"] },
  ],
  devices: [
    { key: "see", actions: ["read"] },
    { key: "change", actions: ["write", "update", "delete"] },
  ],
  housekeeping: [
    { key: "see", actions: ["read"] },
    { key: "tick", actions: ["write", "update", "delete"] },
  ],
  procurement: [
    { key: "see", actions: ["read"] },
    { key: "work", actions: ["write", "update", "delete"] },
  ],
};

// ── Roles ───────────────────────────────────────────────────────────────────

/** Always everything; never on the Roles page. */
export const ALL_ACCESS_ROLES = ["super_admin", "owner", "business_admin"];

export function isAllAccessRole(role?: string | null): boolean {
  return !!role && ALL_ACCESS_ROLES.includes(role);
}

/** Roles the owner sets on the Roles page, in the order shown there. */
export const CONFIGURABLE_ROLES = [
  "cafe_waiter",
  "cashier",
  "tablet",
  "host",
  "supervisor",
  "housekeeping",
  "admin",
  "fb_manager",
  "finance",
  "accountant",
  "buyer",
  "storekeeper",
  "purchaser",
  "control_person",
] as const;
export type ConfigurableRole = (typeof CONFIGURABLE_ROLES)[number];

export function isConfigurableRole(role?: string | null): role is ConfigurableRole {
  return !!role && (CONFIGURABLE_ROLES as readonly string[]).includes(role);
}

/**
 * Roles with their own short, fixed list of pages. Nothing on the Roles page
 * changes them: they always get exactly their START set.
 */
export const FIXED_ROLES: ConfigurableRole[] = ["storekeeper", "purchaser", "control_person", "tablet"];

export function isFixedRole(role?: string | null): boolean {
  return !!role && (FIXED_ROLES as string[]).includes(role);
}

type Grants = Partial<Record<Resource, SwitchKey[]>>;
const EVERY_SWITCH = (r: Resource) => SWITCHES[r].map((s) => s.key);
const ALL: Grants = Object.fromEntries(RESOURCES.map((r) => [r, EVERY_SWITCH(r)]));
/** Every switch of every resource, except the ones given. */
const allBut = (off: Grants): Grants =>
  Object.fromEntries(
    RESOURCES.map((r) => [r, EVERY_SWITCH(r).filter((k) => !(off[r] ?? []).includes(k))]),
  );

// The money: what someone who works the floor (or the store) never sees.
const MONEY: Grants = {
  payments: ["see", "take"],
  items_sold: ["see"],
  reports: ["see"],
  expenses: ["see", "add", "change"],
  customers: ["see", "change"],
  order_cancellation: ["cancel"],
};
// Running the business: accounts, roles, devices, settings.
const MANAGING: Grants = {
  staff: ["see", "change"],
  staff_penalty: ["see", "add", "change"],
  roles: ["see", "change"],
  devices: ["see", "change"],
  settings: ["see", "change"],
  payment_methods: ["see", "change"],
};
const join = (...g: Grants[]): Grants => {
  const out: Grants = {};
  for (const one of g) {
    for (const [r, keys] of Object.entries(one) as [Resource, SwitchKey[]][]) {
      out[r] = Array.from(new Set([...(out[r] ?? []), ...keys]));
    }
  }
  return out;
};

export type RoleRule = {
  /** What the role has until the owner changes it. */
  start: Grants;
  /** Always on: the role's work stops without these. */
  needed: Grants;
  /** Always off, whatever is saved. */
  never: Grants;
};

// Buying stays open to floor staff: for them it only means asking for items
// (who approves, buys and pays is fixed by role in procurement-roles.ts).
const FLOOR_NEVER = join(MONEY, MANAGING, {
  stock_locations: ["change"],
  inventory: ["change"],
  transfers: ["move"],
  menu: ["change"],
  tables: ["change"],
});
const ASK_TO_BUY: Grants = { procurement: ["see", "work"] };

export const ROLE_RULES: Record<ConfigurableRole, RoleRule> = {
  cafe_waiter: {
    start: join({ orders: ["see", "add", "change"], menu: ["see"], tables: ["see"], housekeeping: ["see", "tick"] }, ASK_TO_BUY),
    needed: { orders: ["see", "add", "change"], menu: ["see"], tables: ["see"] },
    never: FLOOR_NEVER,
  },
  cashier: {
    start: {
      orders: ["see", "add", "change"],
      payments: ["see", "take"],
      payment_methods: ["see"],
      customers: ["see"],
      menu: ["see"],
      tables: ["see"],
      housekeeping: ["see", "tick"],
      procurement: ["see", "work"],
    },
    needed: { orders: ["see", "add", "change"], payments: ["see", "take"], menu: ["see"], tables: ["see"] },
    // The cashier takes the money but doesn't run the business: payment
    // types are only read (to pick one), the rest is the owner's.
    never: {
      staff: ["see", "change"],
      staff_penalty: ["see", "add", "change"],
      roles: ["see", "change"],
      devices: ["see", "change"],
      settings: ["see", "change"],
      payment_methods: ["change"],
      stock_locations: ["change"],
      inventory: ["change"],
      transfers: ["move"],
      menu: ["change"],
    },
  },
  // The person on a kitchen or bar order tablet (one role for both; the old
  // Kitchen and Barista roles now mean this one, see ROLE_ALIASES). They see
  // only the orders sent to their tablet (/kitchen, checked by the screens
  // module itself): no dashboard page, no menu, store or money.
  tablet: {
    start: {},
    needed: {},
    never: ALL,
  },
  host: {
    start: join({ orders: ["see", "add", "change"], tables: ["see"], menu: ["see"], housekeeping: ["see", "tick"] }, ASK_TO_BUY),
    needed: { tables: ["see"] },
    never: FLOOR_NEVER,
  },
  supervisor: {
    // Looks after the cleaning: keeps the cleaning list, and sends and checks
    // places that are not clean (with the owner, managers and housekeepers).
    start: join({ housekeeping: ["see", "tick"] }, ASK_TO_BUY),
    needed: { housekeeping: ["see", "tick"] },
    never: FLOOR_NEVER,
  },
  housekeeping: {
    start: join({ housekeeping: ["see", "tick"] }, ASK_TO_BUY),
    needed: { housekeeping: ["see", "tick"] },
    never: FLOOR_NEVER,
  },
  admin: {
    // The manager runs the café day to day: everything but the Roles page
    // (only the owner changes what roles can do).
    start: allBut({ roles: ["change"] }),
    needed: {},
    never: {},
  },
  fb_manager: {
    // A manager for food and drinks: also their own Telegram alerts, which
    // live under Settings, and the reports those alerts are about.
    start: {
      orders: ["see"],
      items_sold: ["see"],
      reports: ["see"],
      menu: ["see", "change"],
      tables: ["see"],
      inventory: ["see", "change"],
      stock_locations: ["see"],
      transfers: ["see", "move"],
      procurement: ["see", "work"],
      housekeeping: ["see", "tick"],
      settings: ["see", "change"],
    },
    needed: { menu: ["see"] },
    never: { roles: ["change"], devices: ["change"] },
  },
  finance: {
    start: {
      orders: ["see"],
      payments: ["see"],
      items_sold: ["see"],
      reports: ["see"],
      expenses: ["see", "add", "change"],
      customers: ["see", "change"],
      payment_methods: ["see"],
      procurement: ["see", "work"],
    },
    needed: {},
    never: { roles: ["change"], devices: ["change"] },
  },
  accountant: {
    start: {
      orders: ["see"],
      payments: ["see"],
      items_sold: ["see"],
      reports: ["see"],
      expenses: ["see"],
      customers: ["see"],
      procurement: ["see"],
    },
    needed: {},
    never: { roles: ["change"], devices: ["change"] },
  },
  buyer: {
    start: { procurement: ["see", "work"], inventory: ["see"], stock_locations: ["see"] },
    needed: { procurement: ["see", "work"] },
    never: join(MONEY, MANAGING),
  },
  storekeeper: {
    // Fixed pages: their stores, item requests and items sold (amounts only).
    // Which stores is set per person (Staff → the person → Stores).
    // Adding or changing items by hand is refused by the store's own rules
    // (refuseStorekeeper), with a clear message; that is why "change" is on.
    start: {
      inventory: ["see", "change"],
      stock_locations: ["see"],
      transfers: ["see", "move"],
      menu: ["see"],
      procurement: ["see", "work"],
    },
    needed: {},
    never: join(MONEY, MANAGING, { orders: ["see", "add", "change"] }),
  },
  purchaser: {
    start: { inventory: ["see"], stock_locations: ["see"], procurement: ["see", "work"] },
    needed: {},
    never: join(MONEY, MANAGING, { orders: ["see", "add", "change"] }),
  },
  control_person: {
    start: {},
    needed: {},
    never: join(MONEY, MANAGING, { orders: ["see", "add", "change"] }),
  },
};

/** Old names some accounts still carry. */
export const ROLE_ALIASES: Record<string, ConfigurableRole> = {
  waiter: "cafe_waiter",
  cafe_cashier: "cashier",
  kitchen: "tablet",
  kitchen_staff: "tablet",
  barista: "tablet",
};

/**
 * Any other role (an old "employee" account, a role name made by hand): a
 * plain floor worker. It sees the orders, the menu and the tables, and never
 * the money or the settings.
 */
export const OTHER_ROLE_RULE: RoleRule = {
  start: { orders: ["see"], menu: ["see"], tables: ["see"], housekeeping: ["see", "tick"] },
  needed: {},
  never: FLOOR_NEVER,
};

/** The rule a role follows (null for owners: they have everything). */
export function ruleFor(role: string | null | undefined): RoleRule | null {
  if (!role || isAllAccessRole(role)) return null;
  const name = ROLE_ALIASES[role] ?? role;
  return isConfigurableRole(name) ? ROLE_RULES[name] : OTHER_ROLE_RULE;
}

// ── Building a role's matrix ────────────────────────────────────────────────

function emptyRow(resource: Resource): ResourcePermissions {
  return {
    read: false,
    write: false,
    update: false,
    delete: false,
    ...(STORE_RESOURCES.includes(resource) ? { locations: [] } : {}),
  };
}

/** Is this switch on in this row? (All of its actions are on.) */
export function switchOn(row: ResourcePermissions | undefined, def: SwitchDef): boolean {
  return !!row && def.actions.every((a) => row[a] === true);
}

function setSwitch(row: ResourcePermissions, def: SwitchDef, on: boolean) {
  for (const a of def.actions) row[a] = on;
}

function fromGrants(grants: Grants): PermissionMatrix {
  const m: PermissionMatrix = {};
  for (const r of RESOURCES) {
    const row = emptyRow(r);
    for (const def of SWITCHES[r]) setSwitch(row, def, (grants[r] ?? []).includes(def.key));
    if (row.locations && row.read) row.locations = [ALL_STORES];
    m[r] = row;
  }
  return m;
}

/** Everything allowed: owners and platform admins. */
export function allAllowedMatrix(): PermissionMatrix {
  const m = fromGrants(ALL);
  return m;
}

/** Nothing allowed. */
export function noneAllowedMatrix(): PermissionMatrix {
  return fromGrants({});
}

/** A role's own START set, with its locks. No role at all gets nothing. */
export function startingMatrix(role: string | null | undefined): PermissionMatrix {
  if (isAllAccessRole(role)) return allAllowedMatrix();
  const rule = ruleFor(role);
  if (!rule) return noneAllowedMatrix();
  return applyLocks(role, fromGrants(rule.start));
}

/** Put NEEDED (on) and NEVER (off) over a matrix; unused actions off. */
export function applyLocks(role: string | null | undefined, matrix: PermissionMatrix): PermissionMatrix {
  if (isAllAccessRole(role)) return allAllowedMatrix();
  const rule = ruleFor(role);
  const out: PermissionMatrix = {};
  for (const r of RESOURCES) {
    const have = matrix[r];
    const row = emptyRow(r);
    for (const def of SWITCHES[r]) {
      let on = switchOn(have, def);
      if (rule?.needed[r]?.includes(def.key)) on = true;
      if (rule?.never[r]?.includes(def.key)) on = false;
      setSwitch(row, def, on);
    }
    if (row.locations) {
      const stores = Array.isArray(have?.locations) ? have.locations.map(String) : [];
      row.locations = stores.includes(ALL_STORES) ? [ALL_STORES] : stores;
    }
    out[r] = row;
  }
  return out;
}

/**
 * The matrix a role really has: the saved one (a resource missing from it
 * keeps the START value), with the locks on top. Roles with fixed pages
 * always get their START set.
 */
export function effectiveMatrix(
  role: string | null | undefined,
  saved: PermissionMatrix | null | undefined,
): PermissionMatrix {
  if (isAllAccessRole(role)) return allAllowedMatrix();
  const start = startingMatrix(role);
  // Only the roles on the Roles page can have saved choices.
  if (!saved || isFixedRole(role) || !isConfigurableRole(role)) return start;
  const merged: PermissionMatrix = {};
  for (const r of RESOURCES) merged[r] = saved[r] ? { ...start[r], ...saved[r] } : start[r];
  return applyLocks(role, merged);
}

/** Is this switch locked for this role, and which way? */
export function lockOf(role: string, resource: Resource, key: SwitchKey): "on" | "off" | null {
  const rule = ruleFor(role);
  if (!rule) return null;
  if (rule.never[resource]?.includes(key)) return "off";
  if (rule.needed[resource]?.includes(key)) return "on";
  return null;
}

/** May this role ever have this resource at all (any switch)? */
export function resourceUsable(role: string, resource: Resource): boolean {
  return SWITCHES[resource].some((def) => lockOf(role, resource, def.key) !== "off");
}

// ── A storekeeper's pages ───────────────────────────────────────────────────
// A storekeeper has up to five pages. The owner picks which ones for each
// person (when adding them, or later on their page). Saved on the person as
// meta.storekeeper_pages. Someone with no list saved has all five.

export const STOREKEEPER_PAGE_KEYS = ["stores", "sold", "items", "purchase", "history"] as const;
export type StorekeeperPage = (typeof STOREKEEPER_PAGE_KEYS)[number];

/** Where each page lives (the first part of its address). */
export const STOREKEEPER_PAGE_PATHS: Record<StorekeeperPage, string> = {
  stores: "/dashboard/store",
  sold: "/dashboard/store/sold",
  items: "/dashboard/requests/items",
  purchase: "/dashboard/requests/purchase",
  history: "/dashboard/requests/history",
};

export function isStorekeeperPage(x: unknown): x is StorekeeperPage {
  return typeof x === "string" && (STOREKEEPER_PAGE_KEYS as readonly string[]).includes(x);
}

/** Only real page names, each once, in the usual order. */
export function cleanStorekeeperPages(list: unknown): StorekeeperPage[] {
  const given = Array.isArray(list) ? list.filter(isStorekeeperPage) : [];
  return STOREKEEPER_PAGE_KEYS.filter((k) => given.includes(k));
}

/** The pages saved on a person; all five when nothing is saved. */
export function storekeeperPagesFromMeta(meta: unknown): StorekeeperPage[] {
  const raw = (meta as { storekeeper_pages?: unknown } | null)?.storekeeper_pages;
  return Array.isArray(raw) ? cleanStorekeeperPages(raw) : [...STOREKEEPER_PAGE_KEYS];
}

/** Which of the five pages this address belongs to (the longest match wins). */
export function storekeeperPageOf(pathname: string): StorekeeperPage | null {
  let best: StorekeeperPage | null = null;
  for (const k of STOREKEEPER_PAGE_KEYS) {
    const p = STOREKEEPER_PAGE_PATHS[k];
    if ((pathname === p || pathname.startsWith(p + "/")) && (!best || p.length > STOREKEEPER_PAGE_PATHS[best].length)) best = k;
  }
  return best;
}

// ── Cleaning problems ───────────────────────────────────────────────────────
// Who sends and gets places that are not clean (Housekeeping), besides owners.
// The leads see every one; a housekeeper only what they sent or got.

export const CLEANING_PROBLEM_ROLES = ["admin", "supervisor", "housekeeping"];
export const CLEANING_LEAD_ROLES = ["admin", "supervisor"];

export const usesCleaningProblems = (role?: string | null): boolean =>
  isAllAccessRole(role) || (!!role && CLEANING_PROBLEM_ROLES.includes(role));
export const leadsCleaning = (role?: string | null): boolean =>
  isAllAccessRole(role) || (!!role && CLEANING_LEAD_ROLES.includes(role));
