import { apiFetch, apiPicture } from "./api";
import type { Paper, SoldReport } from "@/lib/shared/paper";
import type { StockItem } from "./inventory/stock";

/** An inventory item as the server sends it (more fields than the Store uses). */
type InventoryRow = StockItem & Record<string, unknown>;
import type { CafeQr, GuestMenuItem, GuestMenuPatch, GuestMenuResponse, QrPayments, QrSettings, TransferAccounts } from "./qr";

// Centralized resource calls. The backend wraps lists as
// { status, data: { <key>, count } }; these unwrap to the inner payload.
const j = (body: any) => ({ method: "POST", body: JSON.stringify(body) });
const put = (body: any) => ({ method: "PUT", body: JSON.stringify(body) });
const patch = (body: any) => ({ method: "PATCH", body: JSON.stringify(body) });
const del = { method: "DELETE" };

export const Menu = {
  items: () => apiFetch("/menu").then((d) => d.data.menuItems ?? []),
  // "Main categories" are the printing/kitchen departments — the table that
  // feeds a menu item's `main_category` and drives department→printer routing.
  // Exposed here as `departments` so the UI stops conflating them with the
  // item's real `category`.
  departments: () =>
    apiFetch("/menu/main-categories").then((d) => d.data.mainCategories ?? []),
  // The real menu categories — the list waiters/cashiers filter the menu by,
  // and the source for a menu item's `category`.
  categories: () =>
    apiFetch("/menu/categories").then((d) => d.data.categories ?? []),
  createCategory: (b: any) => apiFetch("/menu/categories", j(b)),
  removeCategory: (id: string) => apiFetch(`/menu/categories/${id}`, del),
  create: (b: any) => apiFetch("/menu", j(b)),
  // Bulk create/update. The backend upserts each item and emits sync events,
  // scoped to the branch from the X-Branch-Id header.
  bulkSync: (menuItems: any[]) => apiFetch("/menu/sync", j({ menuItems })),
  update: (id: string, b: any) => apiFetch(`/menu/${id}`, put(b)),
  remove: (id: string) => apiFetch(`/menu/${id}`, del),
  toggle: (id: string) => apiFetch(`/menu/${id}/toggle-availability`, { method: "POST" }),
  createDepartment: (b: any) => apiFetch("/menu/main-categories", j(b)),
  // Rename a section (its slug stays, so cashiers and printers keep working).
  updateDepartment: (id: string, b: { name: string }) => apiFetch(`/menu/main-categories/${id}`, put(b)),
  // Delete a section; its items move ({ move_to: slug }) or go too ({ items: "delete" }).
  removeDepartment: (id: string, how: { move_to?: string; items?: "delete" } = {}) =>
    apiFetch(`/menu/main-categories/${id}?${new URLSearchParams(how as Record<string, string>)}`, del),
};

/** One item sold from one store. Amounts are in the small unit (base_unit). */
export type SoldItem = {
  location_id: string;
  inventory_item_id: string;
  name: string;
  unit: string;
  base_unit: string;
  pieces_per_unit: number;
  sold: number;
  /** In the store now. */
  left: number;
  /** Brought into this store in the chosen days (item requests, transfers, bought). */
  came_in: number;
};

/** What came into one store for one item: item requests / transfers in, or bought. */
export type CameInRow = {
  inventory_item_id: string;
  location_id: string;
  movement_type: "transfer_in" | "purchase";
  /** Inside the chosen days. */
  came_in: number;
  /** After the chosen days, up to now. */
  came_in_after: number;
};

/** was + came_in - sold - given + fixed = left. In the small unit (base_unit). */
export type DayBookLine = {
  /** In the store before the chosen days. */
  was: number;
  came_in: number;
  sold: number;
  /** Given to another store. */
  given: number;
  /** Corrected by hand (up or down), thrown away or sent back. */
  fixed: number;
  /** In the store at the end of the chosen days. */
  left: number;
};

export type DayBookItem = DayBookLine &
  Pick<SoldItem, "location_id" | "inventory_item_id" | "name" | "unit" | "base_unit" | "pieces_per_unit">;

/** One day of one item. */
export type DayBookDay = DayBookLine & { day: string };

export const Inventory = {
  // Every item in the branch: reads page after page, so big stores get all of them.
  list: async (): Promise<InventoryRow[]> => {
    const all: InventoryRow[] = [];
    for (let page = 1; page <= 1000; page++) {
      const d = await apiFetch<{ data: { items?: InventoryRow[]; count?: number } }>(
        `/inventory?page=${page}&limit=500`,
      );
      const rows = d.data.items ?? [];
      all.push(...rows);
      const total = Number(d.data.count ?? 0);
      if (rows.length < 500 || (total > 0 && all.length >= total)) break;
    }
    return all;
  },
  // Paginated + searchable list, for pickers that search on the server.
  page: (params?: Record<string, any>): Promise<Page<any>> =>
    apiFetch(`/inventory${qs(params)}`).then((d) => ({
      rows: d.data.items ?? [],
      count: d.data.count ?? 0,
      page: d.data.page ?? 1,
      limit: d.data.limit ?? 0,
      window: null,
      stats: {},
    })),
  // How many of each menu item can still be made from store stock (only items
  // with a recipe; the same number waiters see).
  menuAvailability: (): Promise<{ menu_item_id: string; makeable: number; status: string; location_id?: string }[]> =>
    apiFetch("/inventory/menu-availability").then((d) => d.data.items ?? []),
  create: (b: any) => apiFetch("/inventory", j(b)),
  update: (id: string, b: any) => apiFetch(`/inventory/${id}`, put(b)),
  // Bulk create/update. The backend upserts each item (and seeds/reconciles
  // stock) and emits sync events, scoped to the branch from x-branch-id.
  bulkSync: (inventoryItems: any[]) =>
    apiFetch("/inventory/sync", j({ inventoryItems })),
  remove: (id: string) => apiFetch(`/inventory/${id}`, del),
  setQuantity: (id: string, b: any) => apiFetch(`/inventory/${id}/quantity`, put(b)),
  // Store page "New item": a known name gets the amount added in this store,
  // a new name becomes a new item there.
  storeAdd: (b: {
    location_id: string;
    name: string;
    unit: string;
    quantity: number;
    min_quantity?: number;
    item_id?: string;
  }) => apiFetch("/inventory/store-add", j(b)).then((d) => d.data as { item: InventoryRow; created: boolean }),
  // Paginated stock-transfer history, with server-computed status counts.
  transfers: (params?: Record<string, any>): Promise<Page<any>> =>
    apiFetch(`/inventory/transfers${qs(params)}`).then((d) => ({
      rows: d.data.transfers ?? [],
      count: d.data.count ?? 0,
      page: d.data.page ?? 1,
      limit: d.data.limit ?? 0,
      window: null,
      stats: d.data.stats ?? {},
    })),
  // Full detail for one transfer: items, quantities, and the exact balance
  // left at both the source and destination locations.
  transfer: (id: string) =>
    apiFetch(`/inventory/transfers/${id}`).then((d) => d.data.transfer),
  createTransfer: (b: any) => apiFetch("/inventory/transfers", j(b)),
  // Branch-wide stock ledger — every deduction/addition (sale, transfer,
  // adjustment, initial stock-in) with the running balance after each entry.
  ledger: (params?: Record<string, any>): Promise<Page<any>> =>
    apiFetch(`/inventory/ledger${qs(params)}`).then((d) => ({
      rows: d.data.movements ?? [],
      count: d.data.count ?? 0,
      page: d.data.page ?? 1,
      limit: d.data.limit ?? 0,
      window: null,
      stats: d.data.stats ?? {},
    })),
  // What was sold from each store in the chosen days. Storekeepers get only
  // their own stores (the server checks).
  sold: (params: { date_from?: string; date_to?: string; location_id?: string }): Promise<SoldItem[]> =>
    apiFetch(`/inventory/sold${qs(params)}`).then((d) => d.data.items ?? []),
  // How much came into each store in the chosen days (and after them).
  cameIn: (params: { date_from?: string; date_to?: string }): Promise<CameInRow[]> =>
    apiFetch(`/inventory/came-in${qs(params)}`).then((d) => d.data.items ?? []),
  // The owner's Store day book. With an item, also that item day by day.
  dayBook: (params: {
    date_from?: string;
    date_to?: string;
    item_id?: string;
    location_id?: string;
  }): Promise<{ items: DayBookItem[]; days: DayBookDay[] }> =>
    apiFetch(`/inventory/day-book${qs(params)}`).then((d) => ({ items: d.data.items ?? [], days: d.data.days ?? [] })),
  // One-to-many transfer links: a source item is received as its target item
  // (quantity × conversion_factor) when transferred. Create upserts by source.
  links: () => apiFetch("/inventory/links").then((d) => d.data.links ?? []),
  createLink: (b: any) => apiFetch("/inventory/links", j(b)),
  removeLink: (id: string) => apiFetch(`/inventory/links/${id}`, del),
};

// Storekeeper Item requests and Purchase requests.
export type StoreRequestLine = {
  id?: string;
  inventory_item_id: string | null;
  name: string;
  unit: string;
  /** The bigger unit and how many small ones are in it (a bottle of 40 shots); null when none. */
  big_unit?: string | null;
  per_big?: number | null;
  quantity: number;
  /** What was asked for, when the giving store changed the amount. */
  asked_quantity?: number | null;
  /** What the giving store has now; only for the people who decide. */
  in_store?: number | null;
  /** Workflow A: the owner's price for one, and price × how many. Null for people who don't see money. */
  unit_price?: number | null;
  line_total?: number | null;
  /** Workflow A: the purchaser ticked it as bought (null = not yet). */
  bought?: boolean | null;
};
export type StoreRequest = {
  id: string;
  number: number;
  kind: "item" | "purchase";
  status:
    | "waiting_store"
    | "waiting_owner"
    | "sent_back"
    | "approved"
    | "bought"
    // Workflow A: the owner checks what the purchaser bought and spent.
    | "buy_check"
    // F&B steps: the F&B manager checks, then the owner's final OK.
    | "checking"
    | "final_check"
    | "received"
    | "done"
    | "cancelled";
  from: { id: string; name: string | null } | null;
  to: { id: string; name: string | null } | null;
  note: string | null;
  back_note: string | null;
  rounds: number;
  requested_by: string | null;
  requested_by_name: string | null;
  store_ok_by_name: string | null;
  store_ok_at: string | null;
  owner_ok_by_name: string | null;
  owner_ok_at: string | null;
  bought_by_name: string | null;
  bought_at: string | null;
  bought_note: string | null;
  /** This request goes through the F&B check (fixed when it was sent). */
  fb_check: boolean;
  checked_by_name: string | null;
  checked_at: string | null;
  /** Workflow A: prices, one-by-one buying, owner checks the buying (fixed when it was sent). */
  flow_a: boolean;
  /** No purchaser: the owner's OK puts the items in the store (fixed when it was sent). */
  direct: boolean;
  buy_ok_by_name: string | null;
  buy_ok_at: string | null;
  /** Workflow A birr: given, spent, still with the purchaser. Null for people who don't see money. */
  money: { total: number; spent: number; left: number } | null;
  received_by_name: string | null;
  received_at: string | null;
  sent_back_by_name: string | null;
  created_at: string;
  updated_at: string;
  items: StoreRequestLine[];
  can: {
    approve: boolean;
    /** The giving store, or the F&B manager checking, may change the amounts while approving. */
    change_amounts: boolean;
    /** Workflow A: the owner types a price for each item. */
    set_prices: boolean;
    /** Workflow A: the purchaser ticks items one by one. */
    tick: boolean;
    send_back: boolean;
    edit: boolean;
    cancel: boolean;
    bought: boolean;
    receive: boolean;
  };
};
export type StoreRequestBody = {
  kind?: "item" | "purchase";
  from_location_id?: string | null;
  to_location_id: string;
  note?: string;
  items: { inventory_item_id?: string | null; name?: string; unit?: string; quantity: number }[];
};
const oneRequest = (d: any) => d.data.request as StoreRequest;
export type CatalogStore = {
  id: string;
  name: string;
  is_default: boolean;
  /** quantity is null for a store whose amounts this person may not see. */
  items: { id: string; name: string; unit: string; big_unit?: string | null; per_big?: number | null; quantity: number | null }[];
};
export type PurchaseMode = "normal" | "workflow_a" | "direct";
export type PurchaseSteps = {
  mode: PurchaseMode;
  workflow_a: boolean;
  direct: boolean;
  has_fb_manager: boolean;
  has_purchaser: boolean;
};
export const StoreRequests = {
  catalog: (): Promise<{ my_store_ids: string[]; stores: CatalogStore[] }> =>
    apiFetch("/store-requests/catalog").then((d) => d.data),
  list: (scope: "mine" | "todo" | "all", kind?: "item" | "purchase"): Promise<StoreRequest[]> =>
    apiFetch(`/store-requests${qs({ scope, ...(kind ? { kind } : {}) })}`).then((d) => d.data.requests ?? []),
  summary: (): Promise<{
    todo: number;
    to_approve: number;
    to_buy: number;
    to_receive: number;
    to_check: number;
    sent_back: number;
    /** "F&B manager checks purchases" is on for this business. */
    fb_check: boolean;
    /** Workflow A is on for this business. */
    workflow_a: boolean;
    /** No purchaser: the owner's OK puts the items in the store. */
    direct: boolean;
  }> =>
    apiFetch("/store-requests/summary").then((d) => d.data),
  get: (id: string) => apiFetch(`/store-requests/${id}`).then(oneRequest),
  create: (b: StoreRequestBody) => apiFetch("/store-requests", j(b)).then(oneRequest),
  resend: (id: string, b: StoreRequestBody) => apiFetch(`/store-requests/${id}`, put(b)).then(oneRequest),
  approve: (id: string, items?: { id: string; quantity: number }[]) =>
    apiFetch(`/store-requests/${id}/approve`, j(items ? { items } : {})).then(oneRequest),
  /** Workflow A: the owner's price for one of each item. */
  approvePrices: (id: string, prices: { id: string; unit_price: number }[]) =>
    apiFetch(`/store-requests/${id}/approve`, j({ prices })).then(oneRequest),
  /** Workflow A: the purchaser ticks one item as bought (or takes the tick off). */
  tick: (id: string, lineId: string, bought: boolean) =>
    apiFetch(`/store-requests/${id}/tick`, j({ line_id: lineId, bought })).then(oneRequest),
  /** Owner: Settings → Purchase steps. */
  steps: (): Promise<PurchaseSteps> => apiFetch("/store-requests/steps").then((d) => d.data),
  setSteps: (mode: PurchaseMode): Promise<PurchaseSteps> =>
    apiFetch("/store-requests/steps", put({ mode })).then((d) => d.data),
  sendBack: (id: string, note: string) => apiFetch(`/store-requests/${id}/send-back`, j({ note })).then(oneRequest),
  cancel: (id: string) => apiFetch(`/store-requests/${id}/cancel`, j({})).then(oneRequest),
  bought: (id: string, note?: string) => apiFetch(`/store-requests/${id}/bought`, j({ note })).then(oneRequest),
  receive: (id: string) => apiFetch(`/store-requests/${id}/receive`, j({})).then(oneRequest),
};

// Papers for requests and store lists (Settings → Request printing).
export type PrintKind = "item" | "purchase" | "lists" | "sold";
export type PrintPick = { device_id: string; printer: string };
export type PrintSetup = {
  picks: Record<Exclude<PrintKind, "item">, PrintPick | null>;
  /** Item requests: each store has its own printer. */
  stores: { id: string; name: string; pick: PrintPick | null }[];
  tills: { id: string; name: string | null; on: boolean; printers: string[] }[];
  /** Papers that should be out by now. */
  stuck: number;
};
/** One request, a list of them (history), or a store's items. */
export type PrintAsk = { request_ids: string[]; list?: boolean } | { store_id: string };

export const RequestPrints = {
  setup: (): Promise<PrintSetup> => apiFetch("/request-prints/setup").then((d) => d.data),
  /** storeId: only for "item", the store this printer is for. */
  save: (kind: PrintKind, pick: PrintPick | null, storeId?: string): Promise<PrintSetup> =>
    apiFetch("/request-prints/setup", put({ kind, store_id: storeId, ...(pick ?? { printer: null }) })).then((d) => d.data),
  test: (kind: PrintKind, storeId?: string): Promise<{ till_on: boolean }> =>
    apiFetch("/request-prints/test", j({ kind, store_id: storeId })).then((d) => d.data),
  /** paper is set when no printer is picked: open the print window with it. */
  print: (ask: PrintAsk): Promise<{ sent: boolean; till_on: boolean; paper: Paper | null }> =>
    apiFetch("/request-prints", j(ask)).then((d) => d.data),
  /** Owner: items sold, on the printer picked for "sold". */
  sold: (sold: SoldReport): Promise<{ sent: boolean; till_on: boolean; paper: Paper | null }> =>
    apiFetch("/request-prints/sold", j({ sold })).then((d) => d.data),
};

export const StockLocations = {
  list: () => apiFetch("/stock-locations").then((d) => d.data.locations ?? []),
  create: (b: any) => apiFetch("/stock-locations", j(b)),
  update: (id: string, b: Record<string, unknown>) => apiFetch(`/stock-locations/${id}`, put(b)),
  remove: (id: string) => apiFetch(`/stock-locations/${id}`, del),
};

export const Tables = {
  list: () => apiFetch("/tables").then((d) => d.data.tables ?? []),
  create: (b: any) => apiFetch("/tables", j(b)),
  update: (id: string, b: any) => apiFetch(`/tables/${id}`, put(b)),
  remove: (id: string) => apiFetch(`/tables/${id}`, del),
};

// QR self-ordering settings for the current branch (see web/lib/qr.ts).
export const QrOrdering = {
  get: () => apiFetch("/settings/qr").then((d) => d.data),
  update: (b: Partial<QrSettings>) => apiFetch("/settings/qr", put(b)).then((d) => d.data.settings as QrSettings),
  // The café's telebirr number / CBE account for "pay by transfer".
  updateTransferAccounts: (b: Partial<TransferAccounts> | { lists: NonNullable<TransferAccounts["lists"]> }) =>
    apiFetch("/settings/qr", put({ transferAccounts: b })).then(
      (d) => d.data as { transfer_accounts: TransferAccounts; payments: QrPayments },
    ),
  testTicket: (section: string) => apiFetch("/settings/qr/test-ticket", j({ section })),
  // New café QR code: every printed copy of the old one stops working at once.
  newCode: () => apiFetch("/settings/qr/new-code", j({})).then((d) => d.data.cafe_qr as CafeQr),
  // The guest page's logo: the picture itself (see lib/image-prep.ts).
  putLogo: (image: Blob) =>
    apiFetch("/settings/qr/logo", { method: "PUT", body: image, headers: { "Content-Type": image.type } }).then(
      (d) => d.data.logo as { version: string },
    ),
  deleteLogo: () => apiFetch("/settings/qr/logo", del),
};

// What guests see on the QR menu: photos, descriptions, hidden, recommended.
export const GuestMenu = {
  list: () => apiFetch("/guest-menu").then((d) => d.data as GuestMenuResponse),
  update: (id: string, b: GuestMenuPatch) => apiFetch(`/guest-menu/items/${id}`, patch(b)).then((d) => d.data.item as GuestMenuItem),
  putPhoto: (id: string, image: Blob) =>
    apiFetch(`/guest-menu/items/${id}/photo`, { method: "PUT", body: image, headers: { "Content-Type": image.type } }).then(
      (d) => d.data.item as GuestMenuItem,
    ),
  deletePhoto: (id: string) => apiFetch(`/guest-menu/items/${id}/photo`, del).then((d) => d.data.item as GuestMenuItem),
};

export const Users = {
  list: () => apiFetch("/users").then((d) => d.data.users ?? d.data ?? []),
  // Active waiters for the current branch — used when an owner places an order
  // on a waiter's behalf and must attribute it to a real waiter.
  waiters: () =>
    apiFetch("/users?role=cafe_waiter&is_active=true").then(
      (d) => d.data.users ?? [],
    ),
  get: (id: string) => apiFetch(`/users/${id}`).then((d) => d.data.user),
  create: (b: any) => apiFetch("/users", j(b)),
  // Bulk create/update staff. The backend upserts by id, scopes tenancy from
  // the device/owner token, and hashes a default password for new accounts.
  bulkSync: (users: any[]) => apiFetch("/users/sync", j({ users })),
  update: (id: string, b: any) => apiFetch(`/users/${id}`, put(b)),
  toggle: (id: string) => apiFetch(`/users/${id}/toggle-status`, patch({})),
  // Owner-driven access management: reset a staff login (password OR 4-digit PIN,
  // no current secret needed) and change their role.
  resetPassword: (id: string, b: { password?: string; pin?: string }) =>
    apiFetch(`/users/${id}/reset-password`, j(b)),
  changeRole: (id: string, role: string) =>
    apiFetch(`/users/${id}/role`, patch({ role })),
  // A one-time code (shown as a QR) that sets up this person's own phone.
  // app: which page the QR opens ("waiter" = the waiter app).
  signInCode: (id: string): Promise<{ code: string; expires_at: string; app?: "waiter" | "person" }> =>
    apiFetch(`/users/${id}/sign-in-code`, j({})).then((d) => d.data),
  // The menu sections a cashier takes payment for (main_category slugs).
  // They see and confirm only these; an empty list means all sections.
  setCashierDepartments: (id: string, departments: string[]) =>
    apiFetch(`/users/${id}/cashier-departments`, put({ departments })),
  // The stores (Store locations) a storekeeper works in.
  setStores: (id: string, store_location_ids: string[]) =>
    apiFetch(`/users/${id}/stores`, put({ store_location_ids })),
  // Which of the five pages a storekeeper gets (stores, sold, items, purchase, history).
  setStorekeeperPages: (id: string, pages: string[]) =>
    apiFetch(`/users/${id}/storekeeper-pages`, put({ pages })),
};

/** Where a recipe's stock comes from (the same place orders use it up). */
export type RecipeStockSource = {
  location_id: string;
  location_name: string;
  /** picked = chosen on the recipe · section = the item's section location · main = main location */
  reason: "picked" | "section" | "main";
} | null;

export const Recipes = {
  // Every recipe of the branch with its ingredients (one request).
  list: () => apiFetch("/recipes").then((d) => d.data.recipes ?? []),
  // The backend returns a single recipe (with ingredients) per menu item, or null.
  forMenuItem: (menuItemId: string) =>
    apiFetch(`/recipes/menu-item/${menuItemId}`).then((d) => d.data.recipe),
  // The recipe (or null) plus where its stock comes from right now.
  detailForMenuItem: (menuItemId: string) =>
    apiFetch(`/recipes/menu-item/${menuItemId}`).then((d) => ({
      recipe: d.data.recipe,
      stockSource: (d.data.stock_source ?? null) as RecipeStockSource,
    })),
  // Make or replace the recipe of one menu item.
  saveForMenuItem: (menuItemId: string, b: any) =>
    apiFetch(`/recipes/menu-item/${menuItemId}`, put(b)).then((d) => d.data.recipe),
  create: (b: any) => apiFetch("/recipes", j(b)),
  update: (id: string, b: any) => apiFetch(`/recipes/${id}`, put(b)),
  remove: (id: string) => apiFetch(`/recipes/${id}`, del),
};

export const Organizations = {
  list: () => apiFetch("/organizations").then((d) => d.data.organizations ?? []),
  get: (id: string) =>
    apiFetch(`/organizations/${id}`).then((d) => d.data.organization),
  create: (b: any) => apiFetch("/organizations", j(b)),
  update: (id: string, b: any) => apiFetch(`/organizations/${id}`, put(b)),
  remove: (id: string) => apiFetch(`/organizations/${id}`, del), // deactivate
  orders: (id: string) =>
    apiFetch(`/organizations/${id}/orders`).then((d) => d.data.orders ?? []),
  credit: (id: string) =>
    apiFetch(`/organizations/${id}/credit`).then((d) => d.data),
  payments: (id: string) =>
    apiFetch(`/organizations/${id}/payments`).then((d) => d.data.payments ?? []),
  addPayment: (id: string, b: any) =>
    apiFetch(`/organizations/${id}/payments`, j(b)),
  transactions: (id: string, params?: Record<string, any>) =>
    apiFetch(`/organizations/${id}/transactions${qs(params)}`).then((d) => d.data),
  addTransaction: (id: string, b: any) =>
    apiFetch(`/organizations/${id}/transactions`, j(b)),
};

// Debts (እዳ): people who take now and pay later. Owner only.
export const Debts = {
  /** Everyone with what they owe. `since`: count payments from this ISO time. */
  list: (since?: string) => apiFetch(`/debts${qs({ since })}`).then((d) => d.data),
  person: (id: string) => apiFetch(`/debts/people/${id}`).then((d) => d.data),
  addPerson: (b: { name: string; phone?: string; note?: string }) =>
    apiFetch("/debts/people", j(b)).then((d) => d.data.person),
  updatePerson: (id: string, b: { name?: string; phone?: string; note?: string }) =>
    apiFetch(`/debts/people/${id}`, put(b)).then((d) => d.data.person),
  removePerson: (id: string) => apiFetch(`/debts/people/${id}`, del),
  /** kind "debt" = they took; "payment" = they paid back. date: YYYY-MM-DD. */
  addEntry: (id: string, b: { kind: "debt" | "payment"; amount: number; note?: string; date?: string }) =>
    apiFetch(`/debts/people/${id}/entries`, j(b)).then((d) => d.data),
  removeEntry: (entryId: string) => apiFetch(`/debts/entries/${entryId}`, del).then((d) => d.data),
};

// Housekeeping: the cafe cleaning list. Staff tap Done; the owner and
// managers change the list.
export type HowOften = "day" | "week";
export type CleaningStepInput = { note?: string; photo_id?: string };
export type CleaningStep = {
  id: string;
  kind: "sent" | "passed" | "cleaned" | "not_clean";
  by: string | null;
  to: string | null;
  note: string | null;
  photo_id: string | null;
  at: string;
};
export type CleaningProblem = {
  id: string;
  place: string;
  status: "open" | "clean";
  sent_by: string | null;
  sent_to: string | null;
  sent_to_id: string | null;
  for_me: boolean;
  by_me: boolean;
  created_at: string;
  cleaned_at: string | null;
  can_clean: boolean;
  can_pass: boolean;
  can_send_back: boolean;
  can_remove: boolean;
  steps: CleaningStep[];
};
export type CleaningPerson = { id: string; name: string; role: string };
export type CleaningProblems = {
  open: CleaningProblem[];
  clean: CleaningProblem[];
  people: CleaningPerson[];
  places: string[];
};
export const Housekeeping = {
  /** The list with what is done today (and this week for weekly jobs). */
  today: () => apiFetch("/housekeeping").then((d) => d.data),
  /** The last `days` days (branch time, newest first): done and missed jobs. */
  history: (days: number) =>
    apiFetch(`/housekeeping/history${qs({ days })}`).then((d) => d.data),
  addJob: (b: { name: string; place?: string; how_often: HowOften }) =>
    apiFetch("/housekeeping/jobs", j(b)).then((d) => d.data.job),
  addStarter: () => apiFetch("/housekeeping/jobs/starter", j({})).then((d) => d.data as { added: number }),
  updateJob: (id: string, b: { name?: string; place?: string; how_often?: HowOften }) =>
    apiFetch(`/housekeeping/jobs/${id}`, put(b)).then((d) => d.data.job),
  moveJob: (id: string, direction: "up" | "down") =>
    apiFetch(`/housekeeping/jobs/${id}/move`, put({ direction })).then((d) => d.data),
  removeJob: (id: string) => apiFetch(`/housekeeping/jobs/${id}`, del),
  done: (id: string, note?: string) =>
    apiFetch(`/housekeeping/jobs/${id}/done`, j({ note })).then((d) => d.data.done),
  undo: (doneId: string) => apiFetch(`/housekeeping/done/${doneId}`, del),

  // Places that are not clean, sent with a photo to one person.
  problems: () => apiFetch("/housekeeping/problems").then((d) => d.data as CleaningProblems),
  /** Upload a photo first; its id goes with the next step. */
  putPhoto: (image: Blob) =>
    apiFetch("/housekeeping/photos", { method: "POST", body: image, headers: { "Content-Type": image.type } }).then(
      (d) => d.data.id as string,
    ),
  photo: (id: string) => apiPicture(`/housekeeping/photos/${id}`),
  sendProblem: (b: { place: string; to: string } & CleaningStepInput) => apiFetch("/housekeeping/problems", j(b)),
  passProblem: (id: string, b: { to: string } & CleaningStepInput) => apiFetch(`/housekeeping/problems/${id}/pass`, j(b)),
  problemCleaned: (id: string, b: CleaningStepInput) => apiFetch(`/housekeeping/problems/${id}/cleaned`, j(b)),
  problemNotClean: (id: string, b: CleaningStepInput) => apiFetch(`/housekeeping/problems/${id}/not-clean`, j(b)),
  removeProblem: (id: string) => apiFetch(`/housekeeping/problems/${id}`, del),
};

// Buying (procurement). Types live in components/buying/buying-types.ts.
const B = "/procurement";
const data = (d: any) => d.data;
export const Buying = {
  me: () => apiFetch(`${B}/me`).then(data),
  saveSettings: (b: { approval_limit: number }) => apiFetch(`${B}/settings`, j(b)).then(data),
  items: () => apiFetch(`${B}/items`).then(data),
  lowItems: () => apiFetch(`${B}/items/low`).then(data),
  locations: () => apiFetch(`${B}/locations`).then(data),
  approvals: () => apiFetch(`${B}/approvals`).then(data),

  requests: (p?: { scope?: "mine" | "all"; status?: string }) => apiFetch(`${B}/requests${qs(p)}`).then(data),
  request: (id: string) => apiFetch(`${B}/requests/${id}`).then(data),
  createRequest: (b: any) => apiFetch(`${B}/requests`, j(b)).then(data),
  editRequest: (id: string, b: any) => apiFetch(`${B}/requests/${id}/edit`, j(b)).then(data),
  sendRequest: (id: string) => apiFetch(`${B}/requests/${id}/send`, j({})).then(data),
  decideRequest: (id: string, b: { decision: string; note?: string }) => apiFetch(`${B}/requests/${id}/decide`, j(b)).then(data),
  cancelRequest: (id: string, note?: string) => apiFetch(`${B}/requests/${id}/cancel`, j({ note })).then(data),

  orders: (p?: { status?: string; supplier_id?: string }) => apiFetch(`${B}/orders${qs(p)}`).then(data),
  toReceive: () => apiFetch(`${B}/orders/to-receive`).then(data),
  order: (id: string) => apiFetch(`${B}/orders/${id}`).then(data),
  createOrder: (b: any) => apiFetch(`${B}/orders`, j(b)).then(data),
  editOrder: (id: string, b: any) => apiFetch(`${B}/orders/${id}/edit`, j(b)).then(data),
  submitOrder: (id: string) => apiFetch(`${B}/orders/${id}/submit`, j({})).then(data),
  decideOrder: (id: string, b: { decision: string; note?: string }) => apiFetch(`${B}/orders/${id}/decide`, j(b)).then(data),
  markOrdered: (id: string, note?: string) => apiFetch(`${B}/orders/${id}/ordered`, j({ note })).then(data),
  cancelOrder: (id: string, note?: string) => apiFetch(`${B}/orders/${id}/cancel`, j({ note })).then(data),
  closeOrder: (id: string, note?: string) => apiFetch(`${B}/orders/${id}/close`, j({ note })).then(data),
  receive: (id: string, b: any) => apiFetch(`${B}/orders/${id}/receive`, j(b)).then(data),
  addBill: (orderId: string, b: any) => apiFetch(`${B}/orders/${orderId}/invoice`, j(b)).then(data),
  startReturn: (orderId: string, b: any) => apiFetch(`${B}/orders/${orderId}/returns`, j(b)).then(data),

  suppliers: () => apiFetch(`${B}/suppliers`).then(data),
  supplier: (id: string) => apiFetch(`${B}/suppliers/${id}`).then(data),
  addSupplier: (b: any) => apiFetch(`${B}/suppliers`, j(b)).then(data),
  editSupplier: (id: string, b: any) => apiFetch(`${B}/suppliers/${id}`, put(b)).then(data),

  bills: (p?: { supplier_id?: string; open?: "1" }) => apiFetch(`${B}/invoices${qs(p)}`).then(data),
  cancelBill: (id: string, note: string) => apiFetch(`${B}/invoices/${id}/cancel`, j({ note })).then(data),
  payments: (p?: { supplier_id?: string; from?: string; to?: string }) => apiFetch(`${B}/payments${qs(p)}`).then(data),
  pay: (b: any) => apiFetch(`${B}/payments`, j(b)).then(data),

  returns: (p?: { status?: string }) => apiFetch(`${B}/returns${qs(p)}`).then(data),
  returnOne: (id: string) => apiFetch(`${B}/returns/${id}`).then(data),
  editReturn: (id: string, b: any) => apiFetch(`${B}/returns/${id}/edit`, j(b)).then(data),
  decideReturn: (id: string, b: { decision: string; note?: string }) => apiFetch(`${B}/returns/${id}/decide`, j(b)).then(data),
  cancelReturn: (id: string, note?: string) => apiFetch(`${B}/returns/${id}/cancel`, j({ note })).then(data),

  history: (p?: { from?: string; to?: string; type?: string }) => apiFetch(`${B}/history${qs(p)}`).then(data),
  reports: (p?: { from?: string; to?: string }) => apiFetch(`${B}/reports${qs(p)}`).then(data),
};

const qs = (params?: Record<string, any>) => {
  if (!params) return "";
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null && v !== "",
  );
  if (entries.length === 0) return "";
  return "?" + entries.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
};

export type Page<T> = {
  rows: T[];
  count: number;
  page: number;
  limit: number;
  window: { from: string; to: string } | null;
  stats: Record<string, number>;
};

export const Orders = {
  list: (params?: Record<string, any>) =>
    apiFetch(`/orders${qs(params)}`).then((d) => d.data.orders ?? []),
  // Paginated + date-windowed list with server-computed stats. Pass page/limit
  // (and optionally date_from/date_to/search) to opt into pagination.
  page: <T = any>(params?: Record<string, any>): Promise<Page<T>> =>
    apiFetch(`/orders${qs(params)}`).then((d) => ({
      rows: d.data.orders ?? [],
      count: d.data.count ?? 0,
      page: d.data.page ?? 1,
      limit: d.data.limit ?? 0,
      window: d.data.window ?? null,
      stats: d.data.stats ?? {},
    })),
  get: (id: string) => apiFetch(`/orders/${id}`).then((d) => d.data.order),
  // Cancel (void) an order. The backend voids its payments and reverses stock,
  // then realtime-pushes the cancellation to the desktop POS. Gated server-side
  // by the `order_cancellation` permission (DELETE → delete action).
  cancel: (id: string, updated_by?: string) =>
    apiFetch(`/orders/${id}/cancel`, {
      method: "DELETE",
      body: JSON.stringify({ updated_by }),
    }).then((d) => d.data?.order),
  forPayment: () =>
    apiFetch("/orders/for-payment").then((d) => d.data.orders ?? []),
  create: (b: any) => apiFetch("/orders", j(b)),
  zReport: (params: { start_date?: string; end_date?: string }) =>
    apiFetch(`/orders/z-report${qs(params)}`).then((d) => d.data.zReport),
  // Owner-only: settles an organization-attributed order on that
  // organization's own credit ledger — never the shared `payments` table.
  // The backend independently re-checks that `confirmed_by` actually
  // resolves to an owner-level role.
  confirmOrganizationPayment: (id: string, confirmed_by?: string) =>
    apiFetch(`/orders/${id}/organization-payment/confirm`, j({ confirmed_by })),
};

export const Payments = {
  history: () => apiFetch("/payments/history").then((d) => d.data.payments ?? []),
  // Paginated + date-windowed history with server-computed stats.
  page: <T = any>(params?: Record<string, any>): Promise<Page<T>> =>
    apiFetch(`/payments/history${qs(params)}`).then((d) => ({
      rows: d.data.payments ?? [],
      count: d.data.count ?? 0,
      page: d.data.page ?? 1,
      limit: d.data.limit ?? 0,
      window: d.data.window ?? null,
      stats: d.data.stats ?? {},
    })),
  get: (id: string) => apiFetch(`/payments/${id}`).then((d) => d.data.payment),
  // Money guests paid online themselves, grouped by way of paying.
  customer: (params?: Record<string, any>) =>
    apiFetch(`/payments/customer${qs(params)}`).then((d) => d.data),
  create: (b: any) => apiFetch("/payments", j(b)).then((d) => d.data.payment),
  confirm: (id: string, processed_by?: string) =>
    apiFetch(`/payments/${id}/confirm`, j({ processed_by })),
};

export const Expenses = {
  list: (params?: Record<string, any>) =>
    apiFetch(`/expenses${qs(params)}`).then((d) => d.data.expenses ?? []),
  summary: (params?: Record<string, any>) =>
    apiFetch(`/expenses/summary${qs(params)}`).then((d) => d.data),
  create: (b: any) => apiFetch("/expenses", j(b)),
  update: (id: string, b: any) => apiFetch(`/expenses/${id}`, put(b)),
  remove: (id: string) => apiFetch(`/expenses/${id}`, del),
};

export const StaffPenalties = {
  list: (params?: Record<string, any>) =>
    apiFetch(`/staff-penalties${qs(params)}`).then((d) => d.data.penalties ?? []),
  summary: (params?: Record<string, any>) =>
    apiFetch(`/staff-penalties/summary${qs(params)}`).then((d) => d.data),
  create: (b: any) => apiFetch("/staff-penalties", j(b)),
  update: (id: string, b: any) => apiFetch(`/staff-penalties/${id}`, put(b)),
  remove: (id: string) => apiFetch(`/staff-penalties/${id}`, del),
};

export const Settings = {
  paymentMethods: () =>
    apiFetch("/settings/payment-methods").then((d) => d.data.payment_methods ?? []),
  createPaymentMethod: (b: any) => apiFetch("/settings/payment-methods", j(b)),
  updatePaymentMethod: (id: string, b: any) =>
    apiFetch(`/settings/payment-methods/${id}`, put(b)),
  removePaymentMethod: (id: string) =>
    apiFetch(`/settings/payment-methods/${id}`, del),
  // Waiter/cashier ids the owner has allowed to attach an order to an
  // organization while placing it. Distinct from allow_cashier_manage_org_orders
  // above (which is a branch-wide, cashier-only toggle for the standalone
  // Organizations screens) — this is per-employee and covers both roles.
  organizationOrderAllowedUsers: () =>
    apiFetch("/settings/system/organization-order-allowed-users").then(
      (d) => d.data?.user_ids ?? [],
    ),
  updateOrganizationOrderAllowedUsers: (user_ids: string[]) =>
    apiFetch(
      "/settings/system/organization-order-allowed-users",
      put({ user_ids }),
    ).then((d) => d.data?.user_ids ?? []),
  roles: () => apiFetch("/settings/roles").then((d) => d.data.roles ?? []),
  createRole: (b: any) => apiFetch("/settings/roles", j(b)),
  removeRole: (id: string) => apiFetch(`/settings/roles/${id}`, del),

  // Per-branch POS behavior rules. All of these are scoped to the branch the
  // owner has selected (sent as x-branch-id by apiFetch).
  tableSelection: () =>
    apiFetch("/settings/system/table-selection").then((d) => d.data),
  updateTableSelection: (b: { force_table_selection: boolean }) =>
    apiFetch("/settings/system/table-selection", put(b)).then((d) => d.data),
  inventory: () => apiFetch("/settings/system/inventory").then((d) => d.data),
  updateInventory: (b: { allow_low_stock_orders: boolean }) =>
    apiFetch("/settings/system/inventory", put(b)).then((d) => d.data),
  menuAvailability: () =>
    apiFetch("/settings/system/menu-availability").then((d) => d.data),
  updateMenuAvailability: (b: { show_menu_inventory_availability: boolean }) =>
    apiFetch("/settings/system/menu-availability", put(b)).then((d) => d.data),
  waiterMenuColors: () =>
    apiFetch("/settings/system/waiter-menu-colors").then((d) => d.data),
  updateWaiterMenuColors: (b: { waiter_menu_colors: boolean }) =>
    apiFetch("/settings/system/waiter-menu-colors", put(b)).then((d) => d.data),
  waiterSeesOrders: () =>
    apiFetch("/settings/system/waiter-sees-orders").then((d) => d.data),
  updateWaiterSeesOrders: (b: { waiter_sees_orders: boolean }) =>
    apiFetch("/settings/system/waiter-sees-orders", put(b)).then((d) => d.data),
  cashierConfirmAll: () =>
    apiFetch("/settings/system/cashier-confirm-all").then((d) => d.data),
  updateCashierConfirmAll: (b: { cashier_confirm_all: boolean }) =>
    apiFetch("/settings/system/cashier-confirm-all", put(b)).then((d) => d.data),
  waiterReceipts: () =>
    apiFetch("/settings/system/waiter-receipts").then((d) => d.data),
  updateWaiterReceipts: (b: { waiter_receipts: boolean }) =>
    apiFetch("/settings/system/waiter-receipts", put(b)).then((d) => d.data),
  // Inventory item ids the owner has chosen to expose to waiters (sign-in
  // page's Inventory tab).
  waiterVisibleInventory: () =>
    apiFetch("/settings/system/waiter-visible-inventory").then(
      (d) => (d.data.item_ids ?? []) as string[],
    ),
  updateWaiterVisibleInventory: (item_ids: string[]) =>
    apiFetch("/settings/system/waiter-visible-inventory", put({ item_ids })).then(
      (d) => (d.data.item_ids ?? []) as string[],
    ),
  organizations: () =>
    apiFetch("/settings/system/organizations").then((d) => d.data),
  updateOrganizations: (b: { allow_cashier_manage_org_orders: boolean }) =>
    apiFetch("/settings/system/organizations", put(b)).then((d) => d.data),
  itemRequestFinalApprover: () =>
    apiFetch("/settings/system/item-request-final-approver").then(
      (d) => d.data as { final_approver: "owner" | "store" },
    ),
  updateItemRequestFinalApprover: (final_approver: "owner" | "store") =>
    apiFetch("/settings/system/item-request-final-approver", put({ final_approver })).then(
      (d) => d.data as { final_approver: "owner" | "store" },
    ),
  receipt: () => apiFetch("/settings/system/receipt").then((d) => d.data),
  updateReceipt: (b: { enable_cashier_receipt: boolean }) =>
    apiFetch("/settings/system/receipt", put(b)).then((d) => d.data),
  // Whether the POS prints a void/"DO NOT PREPARE" ticket when a cancelled
  // order had already reached the kitchen. Off by default.
  cancellationPrint: () =>
    apiFetch("/settings/system/cancellation-print").then((d) => d.data),
  updateCancellationPrint: (b: { print_cancelled_order_tickets: boolean }) =>
    apiFetch("/settings/system/cancellation-print", put(b)).then(
      (d) => d.data,
    ),
  // Cancel-order override password. The backend never returns the hash, only
  // whether one is set.
  cancelPassword: () =>
    apiFetch("/settings/system/cancel-password").then((d) => d.data),
  updateCancelPassword: (cancel_password: string) =>
    apiFetch("/settings/system/cancel-password", put({ cancel_password })).then(
      (d) => d.data,
    ),
  // Printer-settings password. Cashiers must enter this before opening the POS
  // printer settings. As with the cancel password, the backend never returns
  // the hash, only whether one is set.
  printerPassword: () =>
    apiFetch("/settings/system/printer-password").then((d) => d.data),
  updatePrinterPassword: (printer_password: string) =>
    apiFetch(
      "/settings/system/printer-password",
      put({ printer_password }),
    ).then((d) => d.data),
  // Per-role history lookback: how many days of past payment/order history each
  // role may view. Returned as { role_history_lookback: { role: days } }; a
  // negative value means "unlimited".
  roleHistoryLookback: () =>
    apiFetch("/settings/system/role-history-lookback").then(
      (d) => d.data.role_history_lookback as Record<string, number>,
    ),
  updateRoleHistoryLookback: (role_history_lookback: Record<string, number>) =>
    apiFetch("/settings/system/role-history-lookback", put({ role_history_lookback })).then(
      (d) => d.data.role_history_lookback as Record<string, number>,
    ),
  // Permanently delete every order and payment for the selected branch
  // (scoped server-side via x-branch-id). Irreversible.
  cleanupData: () => apiFetch("/settings/cleanup-data", j({})),
};

// Per-role permission matrices (owner-configurable). `me` is the effective
// matrix for the signed-in user; `list` returns every configurable role for the
// editor; `save` upserts one role's matrix.
export const Permissions = {
  me: () => apiFetch("/role-permissions/me").then((d) => d.data),
  list: () =>
    apiFetch("/role-permissions").then((d) => d.data.roles ?? []),
  // `permissions` values may also carry a `locations?: string[]` allow-list
  // (see PermissionMatrix in lib/permissions.ts) for location-scoped
  // resources like "inventory"/"transfers".
  save: (role: string, permissions: Record<string, Record<string, boolean | string[] | undefined>>) =>
    apiFetch(`/role-permissions/${encodeURIComponent(role)}`, put({ permissions })),
  // Forget the owner's choices: the role goes back to its starting set.
  reset: (role: string) => apiFetch(`/role-permissions/${encodeURIComponent(role)}`, del),
};

export const Account = {
  // Update the signed-in user's profile. The backend splits full_name into
  // first/last and returns the refreshed user under `user`.
  updateProfile: (userId: string, b: { full_name: string; username: string }) =>
    apiFetch(`/auth/profile/${userId}`, put(b)).then((d) => d.user),
  changePassword: (userId: string, current_password: string, new_password: string) =>
    apiFetch(`/users/${userId}/change-password`, j({ current_password, new_password })),
};

export const Devices = {
  // The devices enrolled to a branch, with an online flag.
  list: (branch_id: string) =>
    apiFetch(`/devices?branch_id=${encodeURIComponent(branch_id)}`),
  // Reusable per-branch enrollment code: view the current one, or rotate it.
  getEnrollmentCode: (branch_id: string) =>
    apiFetch(`/devices/enrollment-codes?branch_id=${encodeURIComponent(branch_id)}`),
  rotateEnrollmentCode: (branch_id: string) =>
    apiFetch("/devices/enrollment-codes", j({ branch_id })),
  // Kick out (permanently remove) an enrolled device. The device's token stops
  // working immediately and it falls back to the enrollment screen.
  remove: (id: string, branch_id: string) =>
    apiFetch(
      `/devices/${id}?branch_id=${encodeURIComponent(branch_id)}`,
      del,
    ),
};

// Desktop devices request a local data wipe; the owner approves/rejects it here.
// Once approved, the device clears its local tables and the backend drops this
// branch's orders & payments. Scoped to the branch via branch_id / x-branch-id.
export const DataCleanup = {
  list: (branch_id: string) =>
    apiFetch(
      `/data-cleanup/requests?branch_id=${encodeURIComponent(branch_id)}`,
    ).then((d) => d.requests ?? []),
  approve: (id: string) =>
    apiFetch(`/data-cleanup/requests/${id}/approve`, j({})),
  reject: (id: string) =>
    apiFetch(`/data-cleanup/requests/${id}/reject`, j({})),
  // Owner-initiated: pushes a pre-approved wipe straight to a device, skipping
  // the device-request step. The device clears it on its next poll (~30s).
  push: (branch_id: string, device_id: string, reason?: string) =>
    apiFetch("/data-cleanup/push", j({ branch_id, device_id, reason })),
};
