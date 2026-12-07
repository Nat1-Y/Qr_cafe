// Small sums over stock items, shared by every Store page.

export type StockEntry = {
  location_id: string | number;
  location_name?: string;
  quantity: number | string;
  min_quantity?: number | string | null;
};

export type StockItemLike = {
  id: string | number;
  name: string;
  unit?: string;
  base_unit?: string;
  pieces_per_unit?: number | string;
  min_quantity?: number | string;
  min_quantity_mode?: string;
  notes?: string;
  stock_by_location?: StockEntry[];
};

export type StorePlace = {
  id: string | number;
  name: string;
  slug?: string;
  /** Server type: storage, prep_station, retail, cold_storage. */
  kind?: string;
  is_default?: boolean;
  description?: string | null;
  active?: boolean;
};

/** A location from the inventory screens → the shape the Store cards use. */
export const toPlace = (l: {
  id: string | number;
  name: string;
  slug?: string;
  type?: string;
  is_default?: boolean;
  active?: boolean;
}): StorePlace => ({
  id: l.id,
  name: l.name,
  slug: l.slug,
  kind: l.type,
  is_default: l.is_default,
  active: l.active,
});

export type PlaceStats = { totalItems: number; inStock: number; lowStock: number };

const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const entries = (item: StockItemLike) => (Array.isArray(item.stock_by_location) ? item.stock_by_location : []);

export const entryAt = (item: StockItemLike, placeId: string | number) =>
  entries(item).find((s) => String(s.location_id) === String(placeId));

/** How much of the item is in one location. */
export const qtyAt = (item: StockItemLike, placeId: string | number) => num(entryAt(item, placeId)?.quantity);

/** How much of the item there is in all locations together. */
export const totalQty = (item: StockItemLike) => entries(item).reduce((s, e) => s + num(e.quantity), 0);

const perLocation = (item: StockItemLike) => (item.min_quantity_mode || 'global') === 'per_location';

/** The warning level for the item in all locations together. */
export const overallMin = (item: StockItemLike) =>
  perLocation(item) ? entries(item).reduce((s, e) => s + num(e.min_quantity), 0) : num(item.min_quantity);

/** The warning level for the item in one location (0 = none). */
export const minAt = (item: StockItemLike, place: StorePlace) => {
  if (perLocation(item)) return num(entryAt(item, place.id)?.min_quantity);
  return place.is_default ? num(item.min_quantity) : 0;
};

/** Items that are running low or empty, in all locations together. */
export const isLowOverall = (item: StockItemLike) => {
  const min = overallMin(item);
  return min > 0 && totalQty(item) < min;
};

export const countLow = (items: StockItemLike[]) => items.filter(isLowOverall).length;

/** Is the item kept in this location? (Items with no locations live in the main one.) */
export const keptAt = (item: StockItemLike, place: StorePlace) =>
  entries(item).length === 0 ? Boolean(place.is_default) : entryAt(item, place.id) !== undefined;

export function placeStats(places: StorePlace[], items: StockItemLike[]): Record<string, PlaceStats> {
  const out: Record<string, PlaceStats> = {};
  for (const place of places) {
    let totalItems = 0;
    let inStock = 0;
    let lowStock = 0;
    for (const item of items) {
      if (!keptAt(item, place)) continue;
      totalItems++;
      const qty = qtyAt(item, place.id);
      if (qty > 0) inStock++;
      const min = minAt(item, place);
      if (min > 0 && qty < min) lowStock++;
    }
    out[String(place.id)] = { totalItems, inStock, lowStock };
  }
  return out;
}

/** The server's reply wrapper: { data: { data: T } }. */
export type ApiReply<T> = { data?: { data?: T } };
