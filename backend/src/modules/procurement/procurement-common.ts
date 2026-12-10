import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  inventoryItems,
  inventoryStock,
  purchaseEvents,
  stockLocations,
  stockMovements,
  systemSettings,
  users,
} from "../../db/tables";
import { getTenant, requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";
import { resolveBranchTimezone, todayInZone, zonedDayBoundaryToUtc } from "../../common/time/branch-timezone";
import { abilitiesFor, STEP_REFUSED, type Abilities, type Step } from "./procurement-roles";
import { round2, round3, type DocType } from "./procurement-math";

// Small shared pieces for the Buying services.

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type Client = typeof db | Tx;

// ── who is asking ─────────────────────────────────────────────────────────

export function whoAmI(): { userId: string | null; abilities: Abilities } {
  const t = getTenant();
  const ownerScope = t?.scope === "owner" || t?.scope === "platform";
  return { userId: t?.userId ?? null, abilities: abilitiesFor(t?.role, ownerScope) };
}

/** Stop here unless the person may do this step. */
export function need(step: Step) {
  const me = whoAmI();
  if (!me.abilities[step]) throw new ForbiddenException(STEP_REFUSED[step]);
  return me;
}

// ── numbers, events, names ────────────────────────────────────────────────

/** The next document number in this branch (1, 2, 3 …), safe when two people save at once. */
export async function nextNumber(tx: Tx, table: any, type: DocType) {
  const branchId = requireBranchId();
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`procurement:${type}:${branchId}`}))`);
  const [r] = await tx
    .select({ n: sql<number>`coalesce(max(${table.number}), 0)::int` })
    .from(table)
    .where(eq(table.branch_id, branchId));
  return Number(r?.n ?? 0) + 1;
}

/** Write one step into the history. */
export async function logEvent(
  client: Client,
  docType: DocType,
  docId: string,
  action: string,
  note?: string | null,
) {
  await client.insert(purchaseEvents).values({
    ...tenantInsert(),
    doc_type: docType,
    doc_id: docId,
    action,
    note: note ?? null,
    by_user: getTenant()?.userId ?? null,
  });
}

/** Names people know, for a list of user ids. */
export async function namesOf(ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((x): x is string => !!x))];
  const map = new Map<string, string>();
  if (!unique.length) return map;
  const rows = await db
    .select({ id: users.id, name: users.name, first: users.first_name, last: users.last_name, username: users.username })
    .from(users)
    .where(inArray(users.id, unique));
  for (const r of rows) {
    map.set(r.id, [r.first, r.last].filter(Boolean).join(" ").trim() || r.name || r.username || "Someone");
  }
  return map;
}

// ── cleaning what people typed ────────────────────────────────────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim().replace(/\s+/g, " ");
  return t ? t.slice(0, max) : null;
}

/** Longer text (notes, reasons): keep line breaks. */
export function cleanNote(value: unknown, max = 1000): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t ? t.slice(0, max) : null;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function cleanDay(value: unknown, what = "date"): string | null {
  if (value == null || value === "") return null;
  const s = String(value).slice(0, 10);
  if (!DAY_RE.test(s) || Number.isNaN(Date.parse(s + "T00:00:00Z"))) {
    throw new BadRequestException(`Pick the ${what} from the calendar.`);
  }
  return s;
}

export function cleanQty(value: unknown, what = "amount") {
  const n = round3(Number(value));
  if (!Number.isFinite(n) || n <= 0) throw new BadRequestException(`Enter an ${what} more than 0.`);
  if (n > 1_000_000) throw new BadRequestException(`This ${what} is too big. Check it again.`);
  return n;
}

export function cleanMoney(value: unknown, allowZero = true) {
  const n = round2(Number(value ?? 0));
  if (!Number.isFinite(n) || n < 0 || (!allowZero && n === 0)) {
    throw new BadRequestException(allowZero ? "Enter a price of 0 or more." : "Enter an amount more than 0.");
  }
  if (n > 100_000_000) throw new BadRequestException("This amount is too big. Check it again.");
  return n;
}

export async function todayHere() {
  return todayInZone(await resolveBranchTimezone(requireBranchId()));
}

/** From the start of `from` to the end of `to`, in the branch's own time. */
export async function dayRange(from: string, to: string) {
  const zone = await resolveBranchTimezone(requireBranchId());
  return { start: zonedDayBoundaryToUtc(from, zone, false), end: zonedDayBoundaryToUtc(to, zone, true) };
}

// ── store items and locations ─────────────────────────────────────────────

export async function itemsById(ids: string[]) {
  const unique = [...new Set(ids.filter(Boolean))];
  if (!unique.length) return new Map<string, typeof inventoryItems.$inferSelect>();
  const rows = await db
    .select()
    .from(inventoryItems)
    .where(and(eq(inventoryItems.branch_id, requireBranchId()), inArray(inventoryItems.id, unique)));
  return new Map(rows.map((r) => [r.id, r]));
}

/** A store location of this branch: the one asked for, or the main one. */
export async function pickLocation(client: Client, id?: string | null) {
  const branchId = requireBranchId();
  if (id) {
    if (!isUuid(id)) throw new BadRequestException("Pick a store location from the list.");
    const [loc] = await client
      .select()
      .from(stockLocations)
      .where(and(eq(stockLocations.id, id), eq(stockLocations.branch_id, branchId)))
      .limit(1);
    if (!loc || loc.deleted_at || !loc.is_active) throw new BadRequestException("Pick a store location from the list.");
    return loc;
  }
  const [main] = await client
    .select()
    .from(stockLocations)
    .where(and(eq(stockLocations.branch_id, branchId), eq(stockLocations.is_default, true)))
    .limit(1);
  if (main) return main;
  const [any] = await client
    .select()
    .from(stockLocations)
    .where(and(eq(stockLocations.branch_id, branchId), eq(stockLocations.is_active, true)))
    .limit(1);
  if (!any) throw new BadRequestException("Add a store location first (Store → Store locations).");
  return any;
}

/**
 * Add (+) or take away (−) store units in one location, inside the caller's
 * transaction, and write the line in Item history. Same rules as the Store:
 * stock can't go below 0.
 */
export async function moveStock(
  tx: Tx,
  p: { itemId: string; locationId: string; delta: number; type: string; note: string; meta?: Record<string, unknown> },
) {
  if (!p.delta) return;
  const branchId = requireBranchId();
  const [stock] = await tx
    .select()
    .from(inventoryStock)
    .where(
      and(
        eq(inventoryStock.branch_id, branchId),
        eq(inventoryStock.inventory_item_id, p.itemId),
        eq(inventoryStock.location_id, p.locationId),
      ),
    )
    .for("update")
    .limit(1);
  const before = stock?.quantity ?? 0;
  const after = before + p.delta;
  if (after < 0) {
    throw new BadRequestException(
      `Not enough in the store to send back (there is ${before}, you want to send ${Math.abs(p.delta)}).`,
    );
  }
  if (stock) {
    await tx.update(inventoryStock).set({ quantity: after }).where(eq(inventoryStock.id, stock.id));
  } else {
    await tx.insert(inventoryStock).values({
      ...tenantInsert(),
      inventory_item_id: p.itemId,
      location_id: p.locationId,
      quantity: after,
      min_quantity: 0,
    });
  }
  await tx.insert(stockMovements).values({
    ...tenantInsert(),
    inventory_item_id: p.itemId,
    movement_type: p.type,
    location_id: p.locationId,
    quantity_delta: p.delta,
    quantity_after: after,
    notes: p.note,
    created_by: getTenant()?.userId ?? null,
    meta: { source: "buying", ...(p.meta ?? {}) },
  });
}

// ── settings ──────────────────────────────────────────────────────────────

const SETTINGS_KEY = "procurement_settings";

export type BuyingSettings = {
  /** Buy orders up to this total go through without approval. 0 = all need approval. */
  approval_limit: number;
};

export async function readSettings(): Promise<BuyingSettings> {
  const [row] = await db
    .select()
    .from(systemSettings)
    .where(and(eq(systemSettings.branch_id, requireBranchId()), eq(systemSettings.key, SETTINGS_KEY)))
    .limit(1);
  let parsed: any = {};
  try {
    parsed = row ? JSON.parse(row.value) : {};
  } catch {
    parsed = {};
  }
  const limit = Number(parsed?.approval_limit);
  return { approval_limit: Number.isFinite(limit) && limit > 0 ? round2(limit) : 0 };
}

export async function writeSettings(s: BuyingSettings) {
  const value = JSON.stringify(s);
  await db
    .insert(systemSettings)
    .values({ ...tenantInsert(), key: SETTINGS_KEY, value })
    .onConflictDoUpdate({
      target: [systemSettings.branch_id, systemSettings.key],
      set: { value, updated_at: new Date() },
    });
}
