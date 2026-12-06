import {
  ArrowLeftRightIcon,
  BoxesIcon,
  Link2Icon,
  ScrollTextIcon,
  SlidersHorizontalIcon,
  StoreIcon,
  UploadIcon,
  WarehouseIcon,
  type IconType,
} from "@/components/icons";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import type { ResourceId } from "@/lib/permissions";
import { humanize } from "@/lib/format";

// Colours, words and the list of sections for the Store pages. One place,
// so every Store screen looks and speaks the same.
//
// Words used everywhere in the Store:
//   Store · Inventory · item · Store locations / location · Move items ·
//   Item history · Pack contents · Add many items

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

export type StoreLink = {
  key: string;
  title: string;
  href: string;
  icon: IconType;
  tone: Tone;
  /** Who may open it (none = anyone who can open the Store). */
  resource?: ResourceId;
};

export const storeOverview: StoreLink = {
  key: "overview",
  title: "Overview",
  href: "/dashboard/store",
  icon: StoreIcon,
  tone: tones.sky,
};

export const inventorySection: StoreLink = {
  key: "inventory",
  title: "Inventory",
  href: "/dashboard/inventory",
  icon: BoxesIcon,
  tone: tones.peach,
  resource: "inventory",
};

export const locationsSection: StoreLink = {
  key: "locations",
  title: "Store locations",
  href: "/dashboard/inventory/locations",
  icon: WarehouseIcon,
  tone: tones.sea,
  resource: "stock_locations",
};

export const manageSection: StoreLink = {
  key: "manage",
  title: "Store management",
  href: "/dashboard/store/manage",
  icon: SlidersHorizontalIcon,
  tone: tones.lilac,
};

/** The tools inside Store management. */
export const manageTools: StoreLink[] = [
  {
    key: "transfers",
    title: "Move items",
    href: "/dashboard/inventory/transfers",
    icon: ArrowLeftRightIcon,
    tone: tones.sky,
    resource: "transfers",
  },
  {
    key: "ledger",
    title: "Item history",
    href: "/dashboard/inventory/ledger",
    icon: ScrollTextIcon,
    tone: tones.rose,
    resource: "inventory",
  },
  {
    key: "links",
    title: "Pack contents",
    href: "/dashboard/inventory/links",
    icon: Link2Icon,
    tone: tones.mint,
    resource: "inventory",
  },
  {
    key: "bulk",
    title: "Add many items",
    href: "/dashboard/inventory/bulk-import",
    icon: UploadIcon,
    tone: tones.sun,
    resource: "inventory",
  },
];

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
