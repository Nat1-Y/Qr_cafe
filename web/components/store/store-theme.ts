import { WarehouseIcon, type IconType } from "@/components/icons";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import type { ResourceId } from "@/lib/permissions";
import { humanize } from "@/lib/format";
import { t } from "@/lib/i18n";
import { bottleSize, inBottles, type StockItem } from "@/lib/inventory/stock";

// Colours, words and the list of sections for the Store pages. One place,
// so every Store screen looks and speaks the same.
//
// Words used everywhere in the Store:
//   Store · Store locations / store · item · New item · Add · Edit

/** Colours handed out to items and locations. */
export const storePalette: Tone[] = [
  tones.peach,
  tones.sea,
  tones.lilac,
  tones.mint,
  tones.rose,
  tones.sky,
  tones.sun,
  { tile: "bg-[#e8edfd]", ink: "text-[#3553c4]", dot: "bg-[#3553c4]", bold: "bg-[#3553c4]" },
  { tile: "bg-[#ecf6df]", ink: "text-[#4c7f17]", dot: "bg-[#4c7f17]", bold: "bg-[#4f8a14]" },
];

function hashOf(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/** A steady colour for one thing (same id → same colour on every page). */
export function toneFor(id: string): Tone {
  return storePalette[hashOf(id) % storePalette.length];
}

/**
 * One colour per location. The colour comes from the location's own id, so it
 * stays the same when other locations are added or deleted. When two
 * locations would get the same colour, the later one takes the next free one.
 */
export function placeTones(places: { id: string }[]): Record<string, Tone> {
  const out: Record<string, Tone> = {};
  const used = new Set<number>();
  for (const p of [...places].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    let slot = hashOf(p.id) % storePalette.length;
    if (used.size < storePalette.length) {
      while (used.has(slot)) slot = (slot + 1) % storePalette.length;
    }
    used.add(slot);
    out[p.id] = storePalette[slot];
  }
  return out;
}

/** Colours for how much is left. */
export const statusTone = {
  ok: { label: "In stock", pill: "bg-[#e1f6ee] text-[#17855c]", bar: "bg-[#17855c]" },
  low: { label: "Running low", pill: "bg-[#fdf1d6] text-[#a46800]", bar: "bg-[#e09a10]" },
  empty: { label: "Empty", pill: "bg-[#fdebef] text-[#c23a5b]", bar: "bg-[#c23a5b]" },
} as const;

export type StockStatus = keyof typeof statusTone;

export function stockStatus(qty: number, min: unknown): StockStatus {
  if (qty <= 0) return "empty";
  const m = Number(min || 0);
  return m > 0 && qty < m ? "low" : "ok";
}

/** Plain number: no long tails after the dot. */
export const qtyText = (n: number) => String(Number(n.toFixed(2)));

/** "shots" for 27 shots, "bottle" for 1 bottle, in the language shown. Other units stay as they are. */
export const unitWord = (n: number, unit: string) =>
  unit === "shot" || unit === "bottle" ? t(n === 1 ? unit : `${unit}s`) : unit;

/** An amount as number + unit pairs: full bottles first, then loose shots (0 bottles is left out). */
export function amountParts(
  qty: number,
  item: Pick<StockItem, "unit" | "base_unit" | "pieces_per_unit">,
): [number, string][] {
  const unit = item.base_unit || item.unit;
  const parts = inBottles(qty, bottleSize(item));
  if (!parts || parts.bottles === 0) return [[qty, unit]];
  return parts.loose ? [[parts.bottles, "bottle"], [parts.loose, unit]] : [[parts.bottles, "bottle"]];
}

/** An amount in words: "5 bottles + 27 shots" for drinks kept by the shot, else "4 kg". */
export function amountText(qty: number, item: Pick<StockItem, "unit" | "base_unit" | "pieces_per_unit">): string {
  const unit = item.base_unit || item.unit;
  const parts = inBottles(qty, bottleSize(item));
  if (!parts) return `${qtyText(qty)} ${unitWord(qty, unit)}`;
  const bottles = `${parts.bottles} ${unitWord(parts.bottles, "bottle")}`;
  return parts.loose ? `${bottles} + ${qtyText(parts.loose)} ${unitWord(parts.loose, unit)}` : bottles;
}

export type StoreLink = {
  key: string;
  title: string;
  href: string;
  icon: IconType;
  tone: Tone;
  /** Who may open it (none = anyone who can open the Store). */
  resource?: ResourceId;
};

/** The one card on the Store page: every store, each in its own colour. */
export const locationsSection: StoreLink = {
  key: "locations",
  title: "Store locations",
  href: "/dashboard/store/locations",
  icon: WarehouseIcon,
  tone: tones.sea,
};

/** The page of one store. */
export const storeHref = (id: string) => `/dashboard/store/locations/${id}`;

/** The location types the server accepts, with their plain names. */
export const LOCATION_TYPES = ["storage", "prep_station", "retail", "cold_storage"].map((value) => ({
  value,
  label: humanize(value),
}));

/** One colour per kind of change in Item history. */
export const historyTone: Record<string, Tone> = {
  sale: tones.rose,
  order_deduction: tones.rose,
  waste: tones.rose,
  sale_reversal: tones.sea,
  transfer_out: tones.peach,
  transfer_in: tones.mint,
  purchase: tones.mint,
  restock: tones.mint,
  adjustment: tones.lilac,
  count: tones.lilac,
  initial: tones.sky,
};

/** Status of a move between locations. */
export const moveStatus: Record<string, { label: string; pill: string }> = {
  sent: { label: "Not received yet", pill: statusTone.low.pill },
  received: { label: "Received", pill: statusTone.ok.pill },
  cancelled: { label: "Cancelled", pill: statusTone.empty.pill },
};
