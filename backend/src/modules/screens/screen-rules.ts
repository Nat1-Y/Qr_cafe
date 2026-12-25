// Order tablets ("screens"): a business can get its orders on a tablet in the
// kitchen or bar instead of a printed ticket. The platform admin turns it on
// per business; the owner then makes tablet sections, like printer sections:
// a name, the menu sections it shows, and the kitchen/bar people who use it.
//
// Pure functions only (no database), so they are easy to test.
//
// Where things are kept (no new tables):
//   - businesses.meta.order_screen     "tablet" | "printer" (default printer)
//   - system_settings "order_screens"  this branch's tablet sections (JSON)
//   - orders.meta.screens[<tablet id>] what that tablet did with the order

import { sectionKey } from "../../common/permissions/cashier-sections";

/** Key on businesses.meta. */
export const MODE_KEY = "order_screen";
/** When tablets were turned on (businesses.meta): older orders stay on paper. */
export const MODE_SINCE_KEY = "order_screen_since";
/** Key in system_settings (per branch). */
export const SCREENS_KEY = "order_screens";

export type ScreenMode = "printer" | "tablet";

/** Staff jobs that can be put on a tablet. */
// "tablet" is the role; the old Kitchen and Barista accounts still count.
export const SCREEN_ROLES = ["tablet", "kitchen_staff", "kitchen", "barista"];

/** Is this a tablet person (they only ever see the order tablet)? */
export const isScreenRole = (role: unknown) => SCREEN_ROLES.includes(String(role ?? ""));

/** How long an order stays on a tablet, in seconds (0 = until Ready, as before). */
export const HIDE_AFTER_CHOICES = [0, 10, 30, 60, 120, 300];
const cleanHideAfter = (v: unknown) => {
  const n = Number(v);
  return HIDE_AFTER_CHOICES.includes(n) ? n : 0;
};

export const MAX_SCREENS = 20;
const MAX_NAME = 40;

export type Screen = {
  id: string;
  name: string;
  /** Menu section slugs this tablet shows. */
  sections: string[];
  /** Staff (user ids) who sign in to this tablet. */
  people: string[];
  /** Per section: orders from before this time stay off the tablet. */
  since?: Record<string, string>;
  /** Seconds a new order stays on the tablet, then it goes away. 0 = it stays. */
  hide_after?: number;
  /**
   * Every spelling of this tablet's sections (slug and name, like the Menu page
   * reads them), each pointing at the section the owner picked. Filled when
   * read from the database, never saved.
   */
  match?: Record<string, string>;
};

/** "Bar 2", "bar_2" and "bar-2" are one section (same as the Menu page, lib/menu-sections.ts). */
export const looseKey = (value: unknown): string =>
  String(value ?? "").trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/(^-|-$)/g, "");

/**
 * Each tablet with all spellings of its sections. Items may hold a section's
 * slug or its name ("bar2" or "Bar 2"); the Menu page counts both, so the
 * tablet does too.
 */
export function withSpellings(screens: Screen[], menuSections: Array<{ slug: string; name: string }>): Screen[] {
  return screens.map((s) => {
    const match: Record<string, string> = {};
    for (const picked of s.sections) {
      match[looseKey(picked)] = picked;
      for (const m of menuSections) {
        if (looseKey(m.slug) === looseKey(picked) || looseKey(m.name) === looseKey(picked)) {
          match[looseKey(m.slug)] ??= picked;
          match[looseKey(m.name)] ??= picked;
        }
      }
    }
    delete match[""];
    return { ...s, match };
  });
}

/** The tablet section an item's section is (by slug or name), or null when not on this tablet. */
export function sectionOn(screen: Pick<Screen, "sections" | "match">, section: string): string | null {
  const k = looseKey(section);
  if (screen.match) return screen.match[k] ?? null;
  return screen.sections.find((p) => looseKey(p) === k) ?? null;
}

export class ScreenInputError extends Error {}

export function modeOf(meta: unknown): ScreenMode {
  return (meta as Record<string, unknown> | null)?.[MODE_KEY] === "tablet" ? "tablet" : "printer";
}

export function parseMode(raw: unknown): ScreenMode {
  if (raw === "tablet" || raw === "printer") return raw;
  throw new ScreenInputError("Choose printer or tablet.");
}

const cleanId = (v: unknown) => {
  const s = String(v ?? "").trim();
  return /^[a-z0-9-]{1,40}$/i.test(s) ? s : "";
};

/** Saved tablet sections, cleaned. A broken value reads as none. */
export function parseScreens(raw: string | null | undefined): Screen[] {
  if (!raw) return [];
  try {
    const list = (JSON.parse(raw) as { screens?: unknown })?.screens;
    if (!Array.isArray(list)) return [];
    return list.flatMap((s: any) => {
      const id = cleanId(s?.id);
      const name = String(s?.name ?? "").trim().slice(0, MAX_NAME);
      if (!id || !name) return [];
      return [
        {
          id,
          name,
          sections: uniq((Array.isArray(s?.sections) ? s.sections : []).map(sectionKey)),
          people: uniq((Array.isArray(s?.people) ? s.people : []).map((p: unknown) => String(p ?? "").trim())).filter(isUuid),
          ...(s?.since && typeof s.since === "object" ? { since: s.since as Record<string, string> } : {}),
          ...(cleanHideAfter(s?.hide_after) ? { hide_after: cleanHideAfter(s?.hide_after) } : {}),
        },
      ];
    });
  } catch {
    return [];
  }
}

export const serializeScreens = (screens: Screen[]) => JSON.stringify({ screens });

const uniq = (list: string[]) => Array.from(new Set(list.filter(Boolean)));
const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/**
 * The owner's new list. `newId` makes ids for new tablets. People must be in
 * `allowedPeople` (this branch's kitchen/bar staff). One person, one tablet.
 */
export function cleanScreens(raw: unknown, allowedPeople: Set<string>, newId: () => string): Screen[] {
  const list = (raw as { screens?: unknown } | null)?.screens;
  if (!Array.isArray(list)) throw new ScreenInputError("Send the list of tablets.");
  if (list.length > MAX_SCREENS) throw new ScreenInputError(`You can have up to ${MAX_SCREENS} tablets.`);
  const names = new Set<string>();
  const taken = new Set<string>();
  const ids = new Set<string>();
  return list.map((s: any) => {
    const name = String(s?.name ?? "").trim().replace(/\s+/g, " ");
    if (!name) throw new ScreenInputError("Give each tablet a name.");
    if (name.length > MAX_NAME) throw new ScreenInputError(`A tablet name can have up to ${MAX_NAME} letters.`);
    if (names.has(name.toLowerCase())) throw new ScreenInputError("Two tablets have the same name.");
    names.add(name.toLowerCase());

    const sections = uniq((Array.isArray(s?.sections) ? s.sections : []).map(sectionKey));
    if (sections.length === 0) throw new ScreenInputError("Choose at least one menu section for each tablet.");

    const people = uniq((Array.isArray(s?.people) ? s.people : []).map((p: unknown) => String(p ?? "").trim()));
    for (const p of people) {
      if (!allowedPeople.has(p)) throw new ScreenInputError("Only Tablet staff of this branch can use a tablet.");
      if (taken.has(p)) throw new ScreenInputError("A person can be on one tablet only.");
      taken.add(p);
    }

    let id = cleanId(s?.id);
    if (!id || ids.has(id)) id = newId();
    ids.add(id);
    const hide_after = cleanHideAfter(s?.hide_after);
    return { id, name, sections, people, ...(hide_after ? { hide_after } : {}) };
  });
}

/** A section moved from another tablet: orders this recent still come along. */
const MOVED_MS = 30 * 60_000;

/**
 * Remember when each section came to its tablet, so a new tablet does not ring
 * for food that was already made from paper.
 */
export function withSince(next: Screen[], old: Screen[], now: Date): Screen[] {
  const wasOnTablet = new Set(tabletSections(old));
  return next.map((s) => {
    const before = old.find((o) => o.id === s.id);
    const since: Record<string, string> = {};
    for (const section of s.sections) {
      const kept = before?.sections.includes(section) ? before.since?.[section] : undefined;
      since[section] = kept ?? new Date(now.getTime() - (wasOnTablet.has(section) ? MOVED_MS : 0)).toISOString();
    }
    return { ...s, since };
  });
}

// ── One order on one tablet ─────────────────────────────────────────────────
//
// Dishes are counted by dish + note, never by row: adding one more of the same
// dish makes the row's number bigger, and editing an order makes new rows.

export type ScreenStatus = "new" | "cooking" | "ready";

/** How many of each dish, by itemKey. */
export type Counts = Record<string, number>;

/** What a tablet did with an order (orders.meta.screens[<tablet id>]). */
export type ScreenMark = {
  status: "cooking" | "ready";
  /** When it was started (kept when it becomes ready). */
  started_at: string;
  ready_at?: string | null;
  /** Already made. */
  made?: Counts;
  /** What was on the order at Start: anything more was added later. */
  seen?: Counts;
  /** Made before the last Ready, so Undo goes back one step only. */
  before?: Counts;
  /** on_paper at the last tap (already counted in `made`). */
  paper?: Counts;
};

export type ScreenItem = {
  id: string;
  menu_item_id: string | null;
  name: string;
  quantity: number;
  note: string | null;
  section: string;
  created_at: string | null;
};

export type ScreenOrderRow = {
  id: string;
  order_number: number | null;
  table_number: number | null;
  type: string | null;
  source: string | null;
  notes: string | null;
  status: string;
  meta: Record<string, unknown> | null;
  created_at: string | null;
  waiter_name: string | null;
  items: ScreenItem[];
  /** What was added after the order was sent, oldest first (not what a till printed on paper). */
  additions?: ScreenAddition[];
};

export type ScreenAddition = {
  at: string | null;
  items: Array<{ menu_item_id?: unknown; note?: unknown; quantity?: unknown }>;
};

export type ScreenLine = ScreenItem & {
  /** Dish + note. */
  key: string;
  /** Came after the cook started or finished. */
  added: boolean;
  /** Already made. */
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
  items: ScreenLine[];
};

export function itemKey(it: { menu_item_id?: unknown; note?: unknown }): string {
  return `${it.menu_item_id ?? ""}|${String(it.note ?? "").trim()}`;
}

/** A counts object from anywhere (database, tablet, till), cleaned. */
export function cleanCounts(raw: unknown): Counts {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Counts = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 500)) {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) out[k] = n;
  }
  return out;
}

export function countItems(items: Array<{ menu_item_id?: unknown; note?: unknown; quantity?: unknown }>): Counts {
  const out: Counts = {};
  for (const it of items) out[itemKey(it)] = (out[itemKey(it)] ?? 0) + (Number(it.quantity) || 0);
  return cleanCounts(out);
}

/** a + b. */
export function addCounts(a: Counts, b: Counts): Counts {
  const out = { ...a };
  for (const [k, n] of Object.entries(b)) out[k] = (out[k] ?? 0) + n;
  return out;
}

const countLines = (lines: ScreenLine[]): Counts => {
  const out: Counts = {};
  for (const l of lines) out[l.key] = (out[l.key] ?? 0) + l.quantity;
  return out;
};

/** Some of one dish that came at one time. at = null: with the order itself. */
type Part = { at: string | null; left: number };

/**
 * Each dish split by when it came, oldest first. More of a dish already on the
 * order only makes its row's number bigger, so the row's own time is too old.
 */
function partsByTime(items: ScreenItem[], additions: ScreenAddition[]): Record<string, Part[]> {
  const out: Record<string, Part[]> = {};
  for (const [key, total] of Object.entries(countItems(items))) {
    let left = total;
    const parts: Part[] = [];
    // Newest first: if the order was edited down, the oldest parts give way.
    for (const a of [...additions].reverse()) {
      const n = Math.min(left, countItems(a.items)[key] ?? 0);
      if (n <= 0 || !a.at) continue;
      parts.unshift({ at: a.at, left: n });
      left -= n;
    }
    if (left > 0) parts.unshift({ at: null, left });
    out[key] = parts;
  }
  return out;
}

export function markOf(meta: unknown, screenId: string): ScreenMark | null {
  const m = (meta as { screens?: Record<string, unknown> } | null)?.screens?.[screenId] as ScreenMark | undefined;
  if (!m || (m.status !== "cooking" && m.status !== "ready")) return null;
  return m;
}

/** Orders the till printed on paper because there was no internet (orders.meta.on_paper). */
export const onPaper = (meta: unknown): Counts => cleanCounts((meta as Record<string, unknown> | null)?.on_paper);

/** A QR order a cashier still has to accept: the kitchen does not see it yet. */
export const isHeld = (meta: unknown) => (meta as Record<string, unknown> | null)?.awaiting_accept === true;

/**
 * The order as one tablet sees it: only its sections' items, and where the
 * order stands. Items added after "Ready" bring the order back as new; items
 * added while cooking are marked "added". null = nothing here for this tablet.
 */
export function screenView(row: ScreenOrderRow, screen: Pick<Screen, "id" | "sections" | "since" | "match">): ScreenOrder | null {
  if (row.status === "cancelled" || isHeld(row.meta)) return null;
  const created = Date.parse(row.created_at ?? "");
  const mine = row.items.filter((it) => {
    const section = sectionKey(it.section) || "other";
    const picked = sectionOn(screen, section);
    if (!picked) return false;
    const since = Date.parse(screen.since?.[picked] ?? "");
    return !(created < since); // no date: show it
  });
  if (mine.length === 0) return null;

  const mark = markOf(row.meta, screen.id);
  const paper = onPaper(row.meta);
  const made = { ...cleanCounts(mark?.made) };
  // Paper printed since the last tap; what was printed before it is in `made`.
  for (const [k, n] of Object.entries(paper)) made[k] = (made[k] ?? 0) + Math.max(0, n - (mark?.paper?.[k] ?? 0));
  // Seen but not made yet: what the cook had at Start.
  const seen = { ...cleanCounts(mark?.seen) };
  for (const k of Object.keys(seen)) seen[k] = Math.max(0, seen[k] - (made[k] ?? 0));
  const cooking = mark?.status === "cooking";
  const later = !!mark || Object.keys(paper).length > 0;

  const parts = partsByTime(mine, row.additions ?? []);
  const lines: ScreenLine[] = [];
  const addLines = (it: ScreenItem, part: Part, quantity: number, n: number) => {
    const key = itemKey(it);
    const created_at = part.at ?? it.created_at;
    const id = n > 0 ? `${it.id}:${n}` : it.id;
    let left = quantity;
    const take = (from: Counts) => {
      const n = Math.min(left, from[key] ?? 0);
      if (n > 0) from[key] -= n;
      left -= n;
      return n;
    };
    const done = take(made);
    const base = cooking ? take(seen) : 0;
    const added = later || part.at !== null;
    if (done > 0) lines.push({ ...it, id: `${id}:done`, created_at, key, quantity: done, done: true, added: false });
    if (base > 0) lines.push({ ...it, id, created_at, key, quantity: base, done: false, added: false });
    if (left > 0) lines.push({ ...it, id: added ? `${id}:added` : id, created_at, key, quantity: left, done: false, added });
  };
  for (const it of mine) {
    let left = it.quantity;
    let n = 0;
    for (const part of parts[itemKey(it)] ?? []) {
      const take = Math.min(left, part.left);
      if (take <= 0) continue;
      part.left -= take;
      left -= take;
      addLines(it, part, take, n++);
    }
  }
  const waiting = lines.some((l) => !l.done);
  // Everything was made from paper: nothing for the tablet to do.
  if (!mark && !waiting) return null;
  const status: ScreenStatus = !waiting ? "ready" : cooking ? "cooking" : "new";
  const meta = row.meta ?? {};
  return {
    id: row.id,
    order_number: row.order_number,
    table_number: row.table_number,
    no_table: meta.no_table === true,
    // Same rule as orderPlaceLabel (shared/format/labels.ts).
    takeaway: !row.table_number && meta.no_table !== true,
    qr: row.source === "qr",
    waiter_name: row.waiter_name,
    notes: row.notes?.trim() || null,
    created_at: row.created_at,
    status,
    started_at: mark?.started_at ?? null,
    ready_at: status === "ready" ? (mark?.ready_at ?? mark?.started_at ?? null) : null,
    // Not yet made first, then the ones already sent.
    items: [...lines.filter((l) => !l.done), ...lines.filter((l) => l.done)],
  };
}

/**
 * The new mark after a tap. `saw` = what was on the card when it was tapped:
 * anything that came in after that is never counted as made or started.
 * null = back to new.
 */
export function nextMark(
  old: ScreenMark | null,
  to: ScreenStatus,
  view: ScreenOrder,
  now: Date,
  saw?: Counts,
): ScreenMark | null {
  const all = countLines(view.items);
  const onCard: Counts = {};
  for (const [k, n] of Object.entries(all)) {
    const c = saw ? Math.min(n, saw[k] ?? 0) : n;
    if (c > 0) onCard[k] = c;
  }
  const made = countLines(view.items.filter((l) => l.done));
  const kept = (m: Counts): ScreenMark | null =>
    Object.keys(m).length > 0
      ? { status: "ready", started_at: old?.started_at ?? now.toISOString(), ready_at: old?.ready_at ?? null, made: m }
      : null;

  if (to === "new") {
    if (old?.status === "cooking") return kept(made);
    if (view.status === "ready") return kept(cleanCounts(old?.before));
    return old; // already back as new: nothing to undo
  }
  if (to === "cooking") {
    if (old?.status === "cooking" || view.status === "ready") return old;
    return { status: "cooking", started_at: now.toISOString(), ready_at: old?.ready_at ?? null, made, seen: onCard };
  }
  const next: Counts = { ...made };
  for (const [k, n] of Object.entries(onCard)) next[k] = Math.max(next[k] ?? 0, n);
  return {
    status: "ready",
    started_at: old?.started_at ?? now.toISOString(),
    ready_at: now.toISOString(),
    made: next,
    // A second tap on Ready with nothing new keeps the step to go back to.
    before: view.status === "ready" ? cleanCounts(old?.before) : made,
  };
}

export function parseStatus(raw: unknown): ScreenStatus {
  if (raw === "new" || raw === "cooking" || raw === "ready") return raw;
  throw new ScreenInputError("Choose start, ready or undo.");
}

/** Every section on some tablet of the branch (the till prints none of these). */
export function tabletSections(screens: Screen[]): string[] {
  // Slugs and names: the till matches what its items hold.
  return uniq(screens.flatMap((s) => [...s.sections, ...Object.keys(s.match ?? {})]));
}

/** The tablets that show at least one of these sections. */
export function screensFor(screens: Screen[], sections: string[]): Screen[] {
  return screens.filter((s) => sections.some((x) => !!sectionOn(s, sectionKey(x) || "other")));
}
