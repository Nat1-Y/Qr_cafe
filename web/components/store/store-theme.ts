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

// Colours and the list of sections for the Store pages (overview, inventory,
// store locations, store management). One place, so every Store screen agrees.

/** Colours handed out to items and places, so neighbours look different. */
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

/** A steady colour for one thing (same id → same colour on every page). */
export function toneFor(id: string): Tone {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return storePalette[h % storePalette.length];
}

/** Each stock place keeps the same colour on every Store page (by its order). */
export function placeTones(places: { id: string }[]): Record<string, Tone> {
  return Object.fromEntries(places.map((p, i) => [p.id, storePalette[(i + 1) % storePalette.length]]));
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
  blurb: string;
  href: string;
  icon: IconType;
  tone: Tone;
  /** Who may open it (none = anyone who can open the Store). */
  resource?: ResourceId;
};

export const storeOverview: StoreLink = {
  key: "overview",
  title: "Overview",
  blurb: "Your whole store at a glance",
  href: "/dashboard/store",
  icon: StoreIcon,
  tone: tones.sky,
};

export const inventorySection: StoreLink = {
  key: "inventory",
  title: "Inventory",
  blurb: "Every item and how much you have",
  href: "/dashboard/inventory",
  icon: BoxesIcon,
  tone: tones.peach,
  resource: "inventory",
};

export const locationsSection: StoreLink = {
  key: "locations",
  title: "Store locations",
  blurb: "The places where you keep stock",
  href: "/dashboard/inventory/locations",
  icon: WarehouseIcon,
  tone: tones.sea,
  resource: "stock_locations",
};

export const manageSection: StoreLink = {
  key: "manage",
  title: "Store management",
  blurb: "Move stock, see history, packs",
  href: "/dashboard/store/manage",
  icon: SlidersHorizontalIcon,
  tone: tones.lilac,
};

/** The tools inside Store management. */
export const manageTools: StoreLink[] = [
  {
    key: "transfers",
    title: "Move stock",
    blurb: "Send stock from one place to another",
    href: "/dashboard/inventory/transfers",
    icon: ArrowLeftRightIcon,
    tone: tones.sky,
    resource: "transfers",
  },
  {
    key: "ledger",
    title: "Stock history",
    blurb: "Every time stock was used or added",
    href: "/dashboard/inventory/ledger",
    icon: ScrollTextIcon,
    tone: tones.rose,
    resource: "inventory",
  },
  {
    key: "links",
    title: "Pack contents",
    blurb: "What is inside a pack (1 crate = 24 bottles)",
    href: "/dashboard/inventory/links",
    icon: Link2Icon,
    tone: tones.mint,
    resource: "inventory",
  },
  {
    key: "bulk",
    title: "Add many items",
    blurb: "Add many items at once from a file",
    href: "/dashboard/inventory/bulk-import",
    icon: UploadIcon,
    tone: tones.sun,
    resource: "inventory",
  },
];

export const LOCATION_TYPES = [
  { value: "storage", label: "Store room" },
  { value: "service", label: "Service area" },
  { value: "kitchen", label: "Kitchen" },
];
