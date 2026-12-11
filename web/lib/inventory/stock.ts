// Stock math for the Stock page: what is where, what is low, and unit sizes.
// Pure, so it can be unit-tested (tests/inventory-stock.test.ts).

export type StockEntry = {
  location_id: string;
  location_name?: string;
  quantity: number;
  min_quantity?: number;
};

export type StockItem = {
  id: string;
  name: string;
  unit: string;
  base_unit: string;
  pieces_per_unit?: number;
  min_quantity: number;
  stock_by_location?: StockEntry[];
};

export type StockPlace = {
  id: string;
  name: string;
  slug: string;
  location_type: string;
  is_default: boolean;
};

export type PlaceStats = { inStock: number; lowStock: number; totalItems: number };

const hasEntries = (item: StockItem) => (item.stock_by_location?.length ?? 0) > 0;

/** Quantity of an item held at one stock place. */
export const qtyAt = (item: StockItem, placeId: string): number =>
  Number(item.stock_by_location?.find((s) => s.location_id === placeId)?.quantity ?? 0);

/**
 * An item is counted at a place when it has a stock row there, or when it has
 * no stock rows at all and this is the main place (same as the desktop app,
 * so new items show up in the main store). `strict` = only real stock rows
 * (for people who see just some stores, where "no rows" means "elsewhere").
 */
export const isTrackedAt = (
  item: StockItem,
  place: Pick<StockPlace, "id" | "is_default">,
  strict = false,
): boolean =>
  hasEntries(item)
    ? item.stock_by_location!.some((s) => s.location_id === place.id)
    : !strict && place.is_default;

/** Below its warning level (a level of 0 means "never warn"). */
export const isLow = (qty: number, min: unknown): boolean => {
  const m = Number(min || 0);
  return m > 0 && qty < m;
};

export function placeStats(places: StockPlace[], items: StockItem[], strict = false): Record<string, PlaceStats> {
  const stats: Record<string, PlaceStats> = {};
  for (const place of places) {
    let inStock = 0;
    let lowStock = 0;
    let totalItems = 0;
    for (const item of items) {
      if (!isTrackedAt(item, place, strict)) continue;
      totalItems++;
      const qty = qtyAt(item, place.id);
      if (qty > 0) inStock++;
      if (isLow(qty, item.min_quantity)) lowStock++;
    }
    stats[place.id] = { inStock, lowStock, totalItems };
  }
  return stats;
}

/** Items whose stock across every place is below their warning level. */
export function countLowOverall(items: StockItem[]): number {
  return items.filter((i) => {
    const total = (i.stock_by_location ?? []).reduce((s, x) => s + Number(x.quantity || 0), 0);
    return isLow(total, i.min_quantity);
  }).length;
}

// ── units ────────────────────────────────────────────────────────────────
// Weight and volume units carry a `factor`, so the size of one in another is
// worked out for you. Containers (box, carton…) have no fixed size: the user
// types how many small units are in one.

export type UnitDef = {
  value: string;
  label: string;
  dim?: "weight" | "volume";
  factor?: number;
};

export const UNIT_GROUPS: { group: string; units: UnitDef[] }[] = [
  {
    group: "Count",
    units: [
      { value: "piece", label: "Piece" },
      { value: "dozen", label: "Dozen (12 pieces)" },
      { value: "pack", label: "Pack" },
      { value: "box", label: "Box" },
      { value: "carton", label: "Carton" },
      { value: "case", label: "Case" },
      { value: "crate", label: "Crate" },
      { value: "bag", label: "Bag" },
      { value: "sack", label: "Sack" },
      { value: "bottle", label: "Bottle" },
      { value: "can", label: "Can" },
      { value: "sachet", label: "Sachet" },
      { value: "roll", label: "Roll" },
    ],
  },
  {
    group: "Weight",
    units: [
      { value: "g", label: "Gram (g)", dim: "weight", factor: 1 },
      { value: "kg", label: "Kilogram (kg)", dim: "weight", factor: 1000 },
      { value: "oz", label: "Ounce (oz)", dim: "weight", factor: 28.3495 },
      { value: "lb", label: "Pound (lb)", dim: "weight", factor: 453.592 },
    ],
  },
  {
    group: "Volume",
    units: [
      { value: "ml", label: "Millilitre (ml)", dim: "volume", factor: 1 },
      { value: "l", label: "Litre (L)", dim: "volume", factor: 1000 },
      { value: "gal", label: "Gallon", dim: "volume", factor: 3785.41 },
    ],
  },
];

export const UNIT_DEFS: Record<string, UnitDef> = Object.fromEntries(
  UNIT_GROUPS.flatMap((g) => g.units).map((u) => [u.value, u]),
);

// Count units with a known number of pieces.
const COUNT_FACTORS: Record<string, number> = { piece: 1, dozen: 12 };

/** Best guess of how many `base` units are in one `purchase` unit, or null. */
export function suggestPiecesPerUnit(purchase: string, base: string): number | null {
  if (!purchase || !base) return null;
  if (purchase === base) return 1;
  const p = UNIT_DEFS[purchase];
  const b = UNIT_DEFS[base];
  // Same kind (weight or volume) → ratio of their factors (kg→g = 1000).
  if (p?.dim && b?.dim && p.dim === b.dim && p.factor && b.factor) return p.factor / b.factor;
  // Count units with a fixed size (dozen→piece = 12).
  const pc = COUNT_FACTORS[purchase];
  const bc = COUNT_FACTORS[base];
  if (pc && bc) return pc / bc;
  return null;
}

/** Change units and, when the pair is known, fill in how many small in one big. */
export function withUnits<T extends { unit: string; base_unit: string; pieces_per_unit: string }>(
  current: T,
  patch: { unit?: string; base_unit?: string },
): T {
  const merged = { ...current, ...patch };
  const suggested = suggestPiecesPerUnit(merged.unit, merged.base_unit);
  if (suggested != null) merged.pieces_per_unit = String(suggested);
  return merged;
}

// ── changing an amount ──────────────────────────────────────────────────

export type AdjustInput = {
  mode: "set" | "delta";
  value: string;
  unit: "base" | "purchase";
  piecesPerUnit: number | undefined;
};

/**
 * The body for "change stock amount", always in small (base) units, or a
 * plain-words error to show instead.
 */
export function adjustBody(
  placeId: string,
  input: AdjustInput,
): { ok: true; body: { location_id: string; quantity?: number; delta?: number } } | { ok: false; error: string } {
  const pieces = Math.max(1, Number(input.piecesPerUnit || 1));
  const entered = Number(input.value);
  if (input.value.trim() === "" || Number.isNaN(entered)) return { ok: false, error: "Enter an amount." };
  const base = input.unit === "purchase" ? entered * pieces : entered;
  if (input.mode === "delta") {
    if (base === 0) return { ok: false, error: "Enter an amount to add or take away." };
    return { ok: true, body: { location_id: placeId, delta: base } };
  }
  if (base < 0) return { ok: false, error: "The amount can't be below zero." };
  return { ok: true, body: { location_id: placeId, quantity: base } };
}
