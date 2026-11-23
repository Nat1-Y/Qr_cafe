// GENERATED FILE — do not edit. Edit shared/ordering/order-line.ts and run `node scripts/sync-shared.mjs`.
// How a menu item becomes an order line: price, section, item type, total.
//
// THIS IS THE ONE SOURCE OF TRUTH. `node scripts/sync-shared.mjs` copies it to:
//   backend/src/common/ordering/order-line.ts  (server re-prices guest orders)
//   web/lib/ordering/order-line.ts             (waiter screen + guest QR app)
//   app/src/lib/ordering/order-line.ts         (desktop till)
// Each app is built on its own (Docker builds one folder at a time), so they
// get a copy rather than an import. CI fails if a copy differs from this file.
// Keep it dependency-free.

export interface MenuItemLike {
  price?: unknown;
  main_category?: unknown;
  category?: unknown;
  meta?: unknown;
}

/** Unit price: parseFloat of the menu's numeric price, unrounded. */
export function menuUnitPrice(price: unknown): number {
  return parseFloat(String(price));
}

/**
 * Orders/order_items store whole birr (integer columns). A fractional menu
 * price is rejected by Postgres for every order path today, so callers check
 * this up front and turn it into a clear error instead of a failed insert.
 */
export function isStorablePrice(unitPrice: number): boolean {
  return Number.isFinite(unitPrice) && Number.isInteger(unitPrice) && unitPrice >= 0;
}

function normalizeMainCategory(value: unknown): string {
  const v = String(value || "").trim().toLowerCase();
  return v || "other";
}

/** The item's section ("where it prints"), same everywhere. */
export function menuMainCategory(item: MenuItemLike): string {
  const meta = (item.meta ?? {}) as { main_category?: unknown };
  const value =
    meta.main_category || item.main_category || normalizeMainCategory(item.category);
  return String(value || "barista");
}

/** Barista lines are beverages; everything else is food. */
export function itemTypeFor(mainCategory: string): "beverage" | "food" {
  return mainCategory === "barista" ? "beverage" : "food";
}

/** Order total: sum, then toFixed(2) → number. */
export function orderTotal(lines: Array<{ unit_price: number; quantity: number }>): number {
  const sum = lines.reduce((acc, l) => acc + l.unit_price * l.quantity, 0);
  return parseFloat(sum.toFixed(2));
}
