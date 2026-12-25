// Order tablets in the kitchen and bar (instead of printed tickets).
// Server: backend/src/modules/screens. The platform admin turns tablets on per
// business; the owner makes tablet sections; kitchen/bar staff use /kitchen.
import { apiFetch } from "./api";

export type ScreenMode = "printer" | "tablet";
export type ScreenStatus = "new" | "cooking" | "ready";

/** hide_after: seconds a new order stays on the tablet, then it goes away (0 = it stays). */
export type Screen = { id: string; name: string; sections: string[]; people: string[]; hide_after?: number };

/** The owner's choices for hide_after (same list as the server). */
export const HIDE_AFTER_CHOICES = [0, 10, 30, 60, 120, 300];

/** When an order (or its newest added item) reached the tablet, by the server's clock. */
export function arrivedAt(o: Pick<ScreenOrder, "created_at" | "items">): number {
  let at = Date.parse(o.created_at ?? "") || 0;
  for (const it of o.items) at = Math.max(at, Date.parse(it.created_at ?? "") || 0);
  return at;
}

/**
 * With "hide after" on: the orders to show now. An order that comes back
 * because the waiter added items shows only the new ones (and what is made):
 * the rest was already on the tablet, so it must not be made twice.
 */
export function stillShown(orders: ScreenOrder[], hideMs: number, serverNow: number): ScreenOrder[] {
  if (hideMs <= 0) return orders;
  return orders.flatMap((o) => {
    if (serverNow - arrivedAt(o) >= hideMs) return [];
    const items = o.items.filter((i) => i.done || serverNow - (Date.parse(i.created_at ?? o.created_at ?? "") || 0) < hideMs);
    return items.length > 0 ? [{ ...o, items }] : [];
  });
}
export type ScreenPerson = { id: string; role: string; name: string; active: boolean };

/** How many of each dish (by dish + note, see itemKey on the server). */
export type Counts = Record<string, number>;

export type ScreenItem = {
  id: string;
  key: string;
  name: string;
  quantity: number;
  note: string | null;
  section: string;
  created_at: string | null;
  added: boolean;
  done: boolean;
};

export type ScreenOrder = {
  id: string;
  order_number: number | null;
  table_number: number | null;
  no_table: boolean;
  takeaway: boolean;
  qr: boolean;
  waiter_name: string | null;
  notes: string | null;
  created_at: string | null;
  status: ScreenStatus;
  started_at: string | null;
  ready_at: string | null;
  items: ScreenItem[];
};

export type MyScreen = {
  screen: { id: string; name: string; sections: string[]; hide_after?: number } | null;
  screens: Array<{ id: string; name: string }>;
  orders: ScreenOrder[];
  server_time?: string;
};

/** Staff jobs that can be put on a tablet (same list as the server). */
export const SCREEN_ROLES = ["tablet", "kitchen_staff", "kitchen", "barista"];

const put = (body: unknown) => ({ method: "PUT", body: JSON.stringify(body) });

export const Screens = {
  setup: () =>
    apiFetch<{ data: { mode: ScreenMode; screens: Screen[]; staff: ScreenPerson[] } }>("/screens/setup").then((r) => r.data),
  save: (screens: Array<Omit<Screen, "id"> & { id?: string }>) =>
    apiFetch<{ data: { screens: Screen[] } }>("/screens/setup", put({ screens })).then((r) => r.data.screens),
  mine: (tablet?: string | null) =>
    apiFetch<{ data: MyScreen }>(`/screens/mine${tablet ? `?tablet=${encodeURIComponent(tablet)}` : ""}`).then((r) => r.data),
  mark: (tap: QueuedTap) =>
    apiFetch(`/screens/orders/${encodeURIComponent(tap.order_id)}`, {
      method: "POST",
      body: JSON.stringify({ screen_id: tap.screen_id, status: tap.status, items: tap.items }),
    }),
  // Platform admin
  mode: (businessId: string) =>
    apiFetch<{ data: { mode: ScreenMode } }>(`/platform/businesses/${businessId}/order-screen`).then((r) => r.data.mode),
  setMode: (businessId: string, mode: ScreenMode) =>
    apiFetch<{ data: { mode: ScreenMode } }>(`/platform/businesses/${businessId}/order-screen`, put({ mode })).then(
      (r) => r.data.mode,
    ),
};

/** "Table 4", "No table" or "Takeaway" (same rule as orderPlaceLabel). */
export function placeOf(o: Pick<ScreenOrder, "table_number" | "no_table">): { key: string; n?: number } {
  if (o.table_number != null) return { key: "Table {n}", n: o.table_number };
  return { key: o.no_table ? "No table" : "Takeaway" };
}

/** Whole minutes since a time, never below 0. */
export function minutesSince(iso: string | null | undefined, now: number): number {
  if (!iso) return 0;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now - t) / 60_000)) : 0;
}

/** How late an order is: fine under 10 minutes, then hurry, then late. */
export function lateness(minutes: number): "fine" | "hurry" | "late" {
  return minutes >= 20 ? "late" : minutes >= 10 ? "hurry" : "fine";
}

/** Everything on the card, made or not. */
export function countsOf(o: Pick<ScreenOrder, "items">): Counts {
  const out: Counts = {};
  for (const it of o.items) out[it.key] = (out[it.key] ?? 0) + it.quantity;
  return out;
}

/** Is there more on this order than the tablet has seen (so: ring)? */
export function hasMore(o: ScreenOrder, seen: Counts | undefined): boolean {
  if (o.status === "ready") return false;
  return !seen || Object.entries(countsOf(o)).some(([k, n]) => n > (seen[k] ?? 0));
}

// ── Taps: kept on the tablet until the server has them ──────────────────────

const QUEUE_KEY = "qr_screen_taps";
const CACHE_KEY = "qr_screen_cache";

export type QueuedTap = {
  order_id: string;
  screen_id: string;
  status: ScreenStatus;
  /** When it was tapped; also its identity. */
  at: number;
  /** What was on the card: later items are never counted as made. */
  items: Counts;
};

export function queuedTaps(): QueuedTap[] {
  try {
    const list = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return memoryTaps;
  }
}

// Used only when the browser refuses to store anything (private window).
let memoryTaps: QueuedTap[] = [];

function saveTaps(list: QueuedTap[]) {
  memoryTaps = list;
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
  } catch {
    // full or private window: kept in memory
  }
}

const sameTap = (a: QueuedTap, b: QueuedTap) => a.order_id === b.order_id && a.screen_id === b.screen_id && a.at === b.at;

/** One tap per order: the last one wins. */
export function queueTap(tap: QueuedTap) {
  saveTaps([...queuedTaps().filter((q) => !(q.order_id === tap.order_id && q.screen_id === tap.screen_id)), tap]);
}

/** Try again later: no internet, signed out, too busy or a server problem. */
const tryLater = (status: number | undefined) => status == null || status === 401 || status === 408 || status === 429 || status >= 500;

export type SendResult = { sent: QueuedTap[]; refused: Array<{ tap: QueuedTap; error: unknown }>; offline: boolean };

let sending: Promise<SendResult> | null = null;

/**
 * Send the waiting taps, one at a time and never twice at once. A tap leaves
 * the list only when the server took it or refused it for good.
 */
export function sendTaps(): Promise<SendResult> {
  sending ??= (async () => {
    const out: SendResult = { sent: [], refused: [], offline: false };
    const drop = (tap: QueuedTap) => saveTaps(queuedTaps().filter((q) => !sameTap(q, tap)));
    for (;;) {
      const tap = queuedTaps()[0];
      if (!tap) break;
      try {
        await Screens.mark(tap);
        drop(tap);
        out.sent.push(tap);
      } catch (error) {
        const status = (error as { status?: number })?.status;
        if (tryLater(status)) {
          out.offline = status == null;
          break;
        }
        drop(tap);
        out.refused.push({ tap, error });
      }
    }
    return out;
  })().finally(() => {
    sending = null;
  });
  return sending;
}

/** Show queued taps on top of what the server last said. */
export function withTaps(orders: ScreenOrder[], taps: QueuedTap[], screenId: string | undefined): ScreenOrder[] {
  if (!screenId || taps.length === 0) return orders;
  return orders.map((o) => {
    const tap = taps.find((q) => q.order_id === o.id && q.screen_id === screenId);
    if (!tap) return o;
    const now = new Date(tap.at).toISOString();
    if (tap.status === "cooking") return o.status === "ready" ? o : { ...o, status: "cooking", started_at: o.started_at ?? now };
    if (tap.status === "new") return { ...o, status: "new", ready_at: null, items: o.items.map((i) => ({ ...i, done: o.status === "ready" ? false : i.done })) };
    // Ready: only what was on the card; anything that came later stays to do.
    const left = { ...tap.items };
    for (const i of o.items) if (i.done) left[i.key] = (left[i.key] ?? 0) - i.quantity;
    const items = o.items.map((i) => {
      if (i.done || (left[i.key] ?? 0) < i.quantity) return i.done ? i : { ...i, added: true };
      left[i.key] -= i.quantity;
      return { ...i, done: true, added: false };
    });
    const waiting = items.some((i) => !i.done);
    return {
      ...o,
      status: waiting ? "new" : "ready",
      ready_at: waiting ? null : now,
      items: [...items.filter((i) => !i.done), ...items.filter((i) => i.done)],
    };
  });
}

/** The last list this tablet saw, so a restart with no internet still shows orders. */
export function cachedScreen(): MyScreen | null {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) || "null");
  } catch {
    return null;
  }
}

export function cacheScreen(data: MyScreen) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  } catch {
    // no room: next start loads from the server
  }
}

/** Signing out: the next person must not see these orders. Unsent taps stay. */
export function clearScreenCache() {
  try {
    localStorage.removeItem(CACHE_KEY);
  } catch {
    // nothing stored
  }
  if (typeof caches !== "undefined") void caches.delete(OFFLINE_CACHE).catch(() => undefined);
}

// ── Opening the page with no internet ───────────────────────────────────────

/** Same name as in public/sw.js. */
const OFFLINE_CACHE = "kitchen-page";

/**
 * Keep this page and its program files on the tablet. The service worker uses
 * them only when the internet is off (public/sw.js).
 */
export async function keepForOffline() {
  if (typeof caches === "undefined") return;
  try {
    const page = await fetch("/kitchen", { cache: "no-store" });
    if (!page.ok || page.redirected) return;
    const html = await page.clone().text();
    const files = new Set<string>(Array.from(html.matchAll(/\/_next\/static\/[^"'\\\s)<>]+/g), (m) => m[0]));
    for (const e of performance.getEntriesByType("resource")) {
      const url = new URL(e.name);
      if (url.origin === location.origin && url.pathname.startsWith("/_next/static/")) files.add(url.pathname + url.search);
    }
    const cache = await caches.open(OFFLINE_CACHE);
    const wanted = Array.from(files);
    await Promise.all(wanted.map(async (f) => ((await cache.match(f)) ? undefined : cache.add(f).catch(() => undefined))));
    await cache.put("/kitchen", page);
    // Files of older versions go.
    const keep = new Set([...wanted, "/kitchen"]);
    for (const req of await cache.keys()) {
      const url = new URL(req.url);
      if (!keep.has(url.pathname + url.search)) await cache.delete(req);
    }
  } catch {
    // no internet or no room: the last kept page stays
  }
}
