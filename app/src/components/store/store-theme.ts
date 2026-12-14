import { tn } from '@/i18n';
import {
  ArrowLeftRight,
  Link2,
  Package,
  ScrollText,
  SlidersHorizontal,
  Store,
  Warehouse,
  type IconType,
} from '@/components/icons';
import { humanize } from '@/lib/format';

// Colours, words and the list of sections for the Store pages. One place, so
// every Store screen looks and speaks the same — and the same as the web.
//
// Words used everywhere in the Store:
//   Store · Inventory · item · Store locations / location · Move items ·
//   Item history · Pack contents

export type Tone = { tile: string; ink: string; dot: string; bold: string };

export const tones = {
  sky: { tile: 'bg-[#e4f1fe]', ink: 'text-[#0b72d0]', dot: 'bg-[#0b72d0]', bold: 'bg-[#0b72d0]' },
  mint: { tile: 'bg-[#e1f6ee]', ink: 'text-[#17855c]', dot: 'bg-[#17855c]', bold: 'bg-[#13875c]' },
  peach: { tile: 'bg-[#fff0e4]', ink: 'text-[#c4621b]', dot: 'bg-[#c4621b]', bold: 'bg-[#d9601a]' },
  lilac: { tile: 'bg-[#efeafd]', ink: 'text-[#6a4fc9]', dot: 'bg-[#6a4fc9]', bold: 'bg-[#6a4fc9]' },
  sun: { tile: 'bg-[#fdf5d9]', ink: 'text-[#9a6c00]', dot: 'bg-[#9a6c00]', bold: 'bg-[#b07a00]' },
  sea: { tile: 'bg-[#e0f4f6]', ink: 'text-[#0b7d86]', dot: 'bg-[#0b7d86]', bold: 'bg-[#0b7d86]' },
  rose: { tile: 'bg-[#fdebef]', ink: 'text-[#c23a5b]', dot: 'bg-[#c23a5b]', bold: 'bg-[#c9345a]' },
} satisfies Record<string, Tone>;

/** Colours handed out to items and locations. */
export const storePalette: Tone[] = [
  tones.peach,
  tones.sea,
  tones.lilac,
  tones.mint,
  tones.rose,
  tones.sky,
  tones.sun,
  { tile: 'bg-[#e8edfd]', ink: 'text-[#3553c4]', dot: 'bg-[#3553c4]', bold: 'bg-[#3553c4]' },
  { tile: 'bg-[#ecf6df]', ink: 'text-[#4c7f17]', dot: 'bg-[#4c7f17]', bold: 'bg-[#4f8a14]' },
];

function hashOf(id: string) {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/** A steady colour for one thing (same id → same colour on every page). */
export function toneFor(id: string | number): Tone {
  return storePalette[hashOf(String(id)) % storePalette.length];
}

/**
 * One colour per location, from the location's own id, so it stays the same
 * when other locations are added or turned off. When two locations would get
 * the same colour, the later one takes the next free one.
 */
export function placeTones(places: { id: string | number }[]): Record<string, Tone> {
  const out: Record<string, Tone> = {};
  const used = new Set<number>();
  const sorted = [...places].map((p) => String(p.id)).sort();
  for (const id of sorted) {
    let slot = hashOf(id) % storePalette.length;
    if (used.size < storePalette.length) {
      while (used.has(slot)) slot = (slot + 1) % storePalette.length;
    }
    used.add(slot);
    out[id] = storePalette[slot];
  }
  return out;
}

/** Colours for how much is left. */
export const statusTone = {
  ok: { label: 'In stock', pill: 'bg-[#e1f6ee] text-[#17855c]', bar: 'bg-[#17855c]' },
  low: { label: 'Running low', pill: 'bg-[#fdf1d6] text-[#a46800]', bar: 'bg-[#e09a10]' },
  empty: { label: 'Empty', pill: 'bg-[#fdebef] text-[#c23a5b]', bar: 'bg-[#c23a5b]' },
} as const;

export type StockStatus = keyof typeof statusTone;

export function stockStatus(qty: number, min: unknown): StockStatus {
  if (qty <= 0) return 'empty';
  const m = Number(min || 0);
  return m > 0 && qty < m ? 'low' : 'ok';
}

/** Plain number: no long tails after the dot. */
export const qtyText = (n: number) => String(Number((Number(n) || 0).toFixed(2)));

export const plural = (n: number, one: string, many = one + 's') => tn(n, `{n} ${one}`, `{n} ${many}`);

export type StoreLink = {
  key: string;
  title: string;
  href: string;
  icon: IconType;
  tone: Tone;
};

export const storeOverview: StoreLink = {
  key: 'overview',
  title: 'Overview',
  href: '/dashboard/store',
  icon: Store,
  tone: tones.sky,
};

export const inventorySection: StoreLink = {
  key: 'inventory',
  title: 'Inventory',
  href: '/dashboard/inventory',
  icon: Package,
  tone: tones.peach,
};

export const locationsSection: StoreLink = {
  key: 'locations',
  title: 'Store locations',
  href: '/dashboard/inventory/locations',
  icon: Warehouse,
  tone: tones.sea,
};

export const manageSection: StoreLink = {
  key: 'manage',
  title: 'Store management',
  href: '/dashboard/store/manage',
  icon: SlidersHorizontal,
  tone: tones.lilac,
};

/** The tools inside Store management. */
export const manageTools: StoreLink[] = [
  { key: 'transfers', title: 'Move items', href: '/dashboard/inventory/transfers', icon: ArrowLeftRight, tone: tones.sky },
  { key: 'history', title: 'Item history', href: '/dashboard/inventory/history', icon: ScrollText, tone: tones.rose },
  { key: 'links', title: 'Pack contents', href: '/dashboard/inventory/links', icon: Link2, tone: tones.mint },
];

export const storeSections: StoreLink[] = [storeOverview, inventorySection, locationsSection, manageSection];

/** Every page that belongs to the Store (for the menu's "you are here"). */
export const isStorePath = (path: string) =>
  path === '/dashboard/store' ||
  path.startsWith('/dashboard/store/') ||
  path === '/dashboard/inventory' ||
  path.startsWith('/dashboard/inventory/');

/** The location types the server accepts, with their plain names. */
export const LOCATION_TYPES = ['storage', 'prep_station', 'retail', 'cold_storage'].map((value) => ({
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

/** The kinds of change people can filter Item history by. */
export const HISTORY_TYPES = ['sale', 'sale_reversal', 'transfer_out', 'transfer_in', 'adjustment', 'count', 'initial'];
export const historyTypeLabel = (t: string) => (t === 'count' ? 'Stock count' : humanize(t));

/** Status of a move between locations. */
export const moveStatus: Record<string, { label: string; pill: string }> = {
  sent: { label: 'Not received yet', pill: statusTone.low.pill },
  received: { label: 'Received', pill: statusTone.ok.pill },
  cancelled: { label: 'Cancelled', pill: statusTone.empty.pill },
};
