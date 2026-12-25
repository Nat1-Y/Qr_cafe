import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { and, desc, eq, inArray, or, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  inventoryItems,
  inventoryStock,
  stockLocations,
  storeRequestItems,
  storeRequests,
  systemSettings,
  users,
} from "../../db/schema";
import {
  ITEM_REQUEST_FINAL_APPROVER_KEY,
  parseFinalApprover,
} from "../../common/store-requests/final-approver";
import { getTenant, requireBranchId, requireBusinessId, tenantInsert } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { normalizeRole } from "../../common/permissions/roles";
import { refuseIfPageOff, storeIdsFromMeta } from "../../common/permissions/storekeeper";
import { storekeeperPagesFromMeta } from "../../common/permissions/role-rules";
import { InventoryService } from "../inventory/inventory.service";
import { NotificationsService, personName } from "../notifications/notifications.service";
import { RolePermissionsService } from "../role-permissions/role-permissions.service";
import { FB_MANAGER_ROLE, purchaseSteps, setPurchaseMode, type PurchaseMode } from "./purchase-steps";
import { historyPaper, requestPaper, storePaper } from "./request-papers";
import { RequestPrinterService } from "./request-printer.service";

// Storekeeper requests (see store-requests.table.ts for the steps).
//
//   who                 may
//   storekeeper         ask for its own stores; approve item requests that
//                       take from its stores (and change the amounts);
//                       receive bought goods
//   owner               approve or send back anything; also do any step
//   purchaser           see approved purchase requests and mark them bought
//   F&B manager         when the business has "F&B manager checks purchases"
//                       on: measure what was bought, change the amounts,
//                       confirm or send it back to the purchaser. Then the
//                       owner gives the final OK and the items go in.
//                       (Only the F&B manager does that step, not the owner.)
//
// Workflow A (owner's switch in Settings → Purchase steps), for purchases:
//   owner               types a price for each item, then approves
//   purchaser           ticks each item as bought, then sends it to the owner
//   owner               checks what was spent and what money is still with the
//                       purchaser, then sends it to the F&B manager
//   F&B manager, owner  as above (measure, then the final OK)
// Only the owner and the purchaser see the money.
//
// No purchaser (owner's switch in Settings → Purchase steps), for purchases:
//   owner               approves, and the items go into the asking store at once

export type Kind = "item" | "purchase";
const KINDS = new Set<Kind>(["item", "purchase"]);

type Caller = {
  userId: string;
  role: string;
  /** The owner (or a business admin): gives the final OK. */
  boss: boolean;
  /** Stores of a storekeeper (empty for others). */
  stores: string[];
  keeper: boolean;
  purchaser: boolean;
  /** The food & drinks manager: checks bought goods (F&B steps). */
  fbm: boolean;
};

type LineIn = { inventory_item_id?: unknown; name?: unknown; unit?: unknown; quantity?: unknown };

const MAX_LINES = 60;
/** Highest price for one, in birr. */
const MAX_PRICE = 10_000_000;

/** Birr as a number, rounded to cents (numeric columns come back as text). */
const birr = (v: unknown) => Math.round(Number(v ?? 0) * 100) / 100;
/**
 * The bigger unit of an item counted in small ones (a bottle of 40 shots), so
 * people can ask in bottles and shots side by side. Null when there is none.
 */
function bigUnit(base: string | null, big: string | null, per: number | null) {
  const b = (big ?? "").trim();
  const n = Number(per ?? 1);
  return b && b !== (base || "piece") && Number.isInteger(n) && n > 1
    ? { big_unit: b, per_big: n }
    : { big_unit: null, per_big: null };
}

/** "1,250.50" for alerts. */
const money = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const LINK = {
  owner: "/dashboard/store/requests",
  item: "/dashboard/requests/items",
  purchase: "/dashboard/requests/purchase",
  purchaser: "/dashboard/purchases",
  check: "/dashboard/requests/check",
};

@Injectable()
export class StoreRequestsService {
  constructor(
    private readonly inventory: InventoryService,
    private readonly notifications: NotificationsService,
    private readonly printer: RequestPrinterService,
    private readonly rolePermissions: RolePermissionsService,
  ) {}

  // ── who is asking ─────────────────────────────────────────────────────

  private async caller(): Promise<Caller> {
    const t = getTenant();
    if (!t?.userId) throw new ForbiddenException("Please sign in first.");
    const role = normalizeRole(t.role);
    const boss = t.scope === "owner" || t.scope === "platform" || isAllAccessRole(role);
    let stores: string[] = [];
    if (role === "storekeeper") {
      const [u] = await db.select({ meta: users.meta }).from(users).where(eq(users.id, t.userId)).limit(1);
      stores = storeIdsFromMeta(u?.meta);
    }
    return {
      userId: t.userId,
      role,
      boss,
      stores,
      keeper: role === "storekeeper",
      purchaser: role === "purchaser",
      fbm: role === FB_MANAGER_ROLE,
    };
  }

  private canAsk(c: Caller) {
    return c.boss || c.keeper;
  }

  // ── reading ───────────────────────────────────────────────────────────

  /**
   * scope "mine": what I asked for · "todo": what waits for me ·
   * "all": everything I may see.
   */
  async list(scope: string, kind?: string) {
    const c = await this.caller();
    const branchId = requireBranchId();
    const where = [eq(storeRequests.branch_id, branchId)];
    if (kind && KINDS.has(kind as Kind)) where.push(eq(storeRequests.kind, kind));

    const mineOrMyStores = () =>
      c.stores.length
        ? or(
            eq(storeRequests.requested_by, c.userId),
            inArray(storeRequests.to_location_id, c.stores),
            inArray(storeRequests.from_location_id, c.stores),
          )!
        : eq(storeRequests.requested_by, c.userId);

    if (scope === "mine") {
      where.push(eq(storeRequests.requested_by, c.userId));
    } else if (scope === "todo") {
      const parts = [];
      if (c.boss) parts.push(inArray(storeRequests.status, ["waiting_owner", "buy_check", "final_check"]));
      if (c.fbm) parts.push(and(eq(storeRequests.kind, "purchase"), eq(storeRequests.status, "checking")));
      if (c.keeper && c.stores.length) {
        parts.push(
          and(eq(storeRequests.status, "waiting_store"), inArray(storeRequests.from_location_id, c.stores)),
          and(eq(storeRequests.status, "bought"), inArray(storeRequests.to_location_id, c.stores)),
        );
      }
      if (c.purchaser || c.boss) parts.push(and(eq(storeRequests.kind, "purchase"), eq(storeRequests.status, "approved")));
      if (!parts.length) return { requests: [] };
      where.push(or(...parts)!);
    } else {
      // all
      if (c.purchaser) {
        where.push(
          and(
            eq(storeRequests.kind, "purchase"),
            inArray(storeRequests.status, ["approved", "bought", "buy_check", "checking", "final_check", "received"]),
          )!,
        );
      } else if (c.fbm) {
        // What came to them to check, and what happened to it after.
        where.push(
          and(
            eq(storeRequests.kind, "purchase"),
            eq(storeRequests.fb_check, true),
            inArray(storeRequests.status, ["checking", "final_check", "received"]),
          )!,
        );
      } else if (!c.boss) {
        where.push(mineOrMyStores());
      }
    }

    const rows = await db
      .select()
      .from(storeRequests)
      .where(and(...where))
      .orderBy(desc(storeRequests.updated_at))
      .limit(300);
    return { requests: await this.dress(rows, c) };
  }

  async get(id: string) {
    const c = await this.caller();
    const row = await this.find(id);
    const [dressed] = await this.dress([row], c);
    return dressed;
  }

  /**
   * What the request forms pick from: every store of the branch with its
   * items, and which stores are "mine" (where items may go). A storekeeper
   * gets amounts only for their own stores; for the others quantity is null.
   */
  async catalog() {
    const c = await this.caller();
    if (!this.canAsk(c)) throw new ForbiddenException("Only a storekeeper or the owner can ask.");
    const branchId = requireBranchId();
    const stores = await db
      .select({ id: stockLocations.id, name: stockLocations.name, is_default: stockLocations.is_default })
      .from(stockLocations)
      .where(and(eq(stockLocations.branch_id, branchId), eq(stockLocations.is_active, true)))
      .orderBy(stockLocations.display_order, stockLocations.name);
    const rows = await db
      .select({
        location_id: inventoryStock.location_id,
        id: inventoryItems.id,
        name: inventoryItems.name,
        unit: inventoryItems.base_unit,
        big_unit: inventoryItems.unit,
        per_big: inventoryItems.pieces_per_unit,
        quantity: inventoryStock.quantity,
      })
      .from(inventoryStock)
      .innerJoin(inventoryItems, eq(inventoryStock.inventory_item_id, inventoryItems.id))
      .where(eq(inventoryStock.branch_id, branchId))
      .orderBy(inventoryItems.name);
    const mine = c.boss ? stores.map((s) => s.id) : c.stores.filter((id) => stores.some((s) => s.id === id));
    return {
      my_store_ids: mine,
      stores: stores.map((s) => ({
        ...s,
        items: rows
          .filter((r) => r.location_id === s.id)
          .map((r) => ({
            id: r.id,
            name: r.name,
            unit: r.unit || "piece",
            ...bigUnit(r.unit, r.big_unit, r.per_big),
            quantity: mine.includes(s.id) ? r.quantity : null,
          })),
      })),
    };
  }

  /** Numbers for the menu badges. */
  async summary() {
    const { requests } = await this.list("todo");
    const c = await this.caller();
    const { fbCheck, workflowA, direct } = await purchaseSteps(requireBusinessId());
    const [back] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(storeRequests)
      .where(
        and(
          eq(storeRequests.branch_id, requireBranchId()),
          eq(storeRequests.requested_by, c.userId),
          eq(storeRequests.status, "sent_back"),
        ),
      );
    return {
      todo: requests.length,
      to_approve: requests.filter((r) => ["waiting_owner", "waiting_store", "buy_check", "final_check"].includes(r.status)).length,
      to_check: requests.filter((r) => r.status === "checking").length,
      to_buy: requests.filter((r) => r.status === "approved").length,
      to_receive: requests.filter((r) => r.status === "bought").length,
      sent_back: Number(back?.n ?? 0),
      /** "F&B manager checks purchases" is on for this business. */
      fb_check: fbCheck || workflowA,
      /** Workflow A (prices and one-by-one buying) is on. */
      workflow_a: workflowA,
      /** No purchaser: the owner's OK puts the items in the store. */
      direct,
    };
  }

  // ── the owner's switch ────────────────────────────────────────────────

  /** Settings → Purchase steps: which way purchases go, and who is there to do the steps. */
  async steps() {
    const c = await this.caller();
    if (!c.boss) throw new ForbiddenException("Only the owner can change this.");
    const businessId = requireBusinessId();
    const { workflowA, direct, mode } = await purchaseSteps(businessId);
    const staff = await this.notifications.staffOf(businessId, requireBranchId());
    return {
      mode,
      workflow_a: workflowA,
      direct,
      has_fb_manager: staff.some((s) => s.role === FB_MANAGER_ROLE),
      has_purchaser: staff.some((s) => s.role === "purchaser"),
    };
  }

  /** Body { mode: "normal" | "workflow_a" | "direct" }. The old { workflow_a: boolean } still works. */
  async setSteps(body: { mode?: unknown; workflow_a?: unknown }) {
    const c = await this.caller();
    if (!c.boss) throw new ForbiddenException("Only the owner can change this.");
    let mode: PurchaseMode;
    if (body?.mode === "normal" || body?.mode === "workflow_a" || body?.mode === "direct") mode = body.mode;
    else if (typeof body?.workflow_a === "boolean") mode = body.workflow_a ? "workflow_a" : "normal";
    else throw new BadRequestException("Pick how purchase requests go.");
    await setPurchaseMode(requireBusinessId(), mode);
    return this.steps();
  }

  private async find(id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundException("We couldn't find that request.");
    const [row] = await db
      .select()
      .from(storeRequests)
      .where(and(eq(storeRequests.id, id), eq(storeRequests.branch_id, requireBranchId())))
      .limit(1);
    if (!row) throw new NotFoundException("We couldn't find that request.");
    return row;
  }

  /** Names, items and "what can I do here" for each request. */
  private async dress(rows: (typeof storeRequests.$inferSelect)[], c: Caller) {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const lines = await db
      .select()
      .from(storeRequestItems)
      .where(inArray(storeRequestItems.request_id, ids))
      .orderBy(storeRequestItems.sort_order);
    const placeIds = [...new Set(rows.flatMap((r) => [r.from_location_id, r.to_location_id]).filter(Boolean))] as string[];
    const places = placeIds.length
      ? await db.select({ id: stockLocations.id, name: stockLocations.name }).from(stockLocations).where(inArray(stockLocations.id, placeIds))
      : [];
    const userIds = [
      ...new Set(
        rows
          .flatMap((r) => [
            r.requested_by,
            r.store_ok_by,
            r.owner_ok_by,
            r.bought_by,
            r.buy_ok_by,
            r.checked_by,
            r.received_by,
            r.sent_back_by,
          ])
          .filter(Boolean),
      ),
    ] as string[];
    const people = userIds.length
      ? await db
          .select({ id: users.id, first_name: users.first_name, last_name: users.last_name, name: users.name, username: users.username })
          .from(users)
          .where(inArray(users.id, userIds))
      : [];
    // Bottles of shots: the size of the bigger unit, to show "2 bottles + 5 shots".
    const lineItemIds = [...new Set(lines.map((l) => l.inventory_item_id).filter(Boolean))] as string[];
    const sizes = lineItemIds.length
      ? await db
          .select({ id: inventoryItems.id, base_unit: inventoryItems.base_unit, unit: inventoryItems.unit, per: inventoryItems.pieces_per_unit })
          .from(inventoryItems)
          .where(inArray(inventoryItems.id, lineItemIds))
      : [];
    const bigOf = (itemId: string | null, unit: string) => {
      const it = itemId ? sizes.find((x) => x.id === itemId) : null;
      return it && (it.base_unit || "piece") === unit ? bigUnit(unit, it.unit, it.per) : { big_unit: null, per_big: null };
    };
    const placeName = (id: string | null) => (id ? (places.find((p) => p.id === id)?.name ?? null) : null);
    const who = (id: string | null) => {
      const p = id ? people.find((x) => x.id === id) : null;
      return p ? personName(p) : null;
    };
    const at = (d: Date | null) => (d ? d.toISOString() : null);

    // What the giving store has now, only for the people who decide: the one
    // who asks must not see another store's amounts.
    const deciding = rows.filter((r) => r.kind === "item" && r.from_location_id && this.actions(r, c).approve);
    const stock = deciding.length
      ? await this.stockAt(
          deciding.map((r) => r.from_location_id!),
          lines.filter((l) => deciding.some((r) => r.id === l.request_id)).map((l) => l.inventory_item_id!),
        )
      : null;
    const inStore = (r: (typeof rows)[number], itemId: string | null) =>
      stock && itemId && deciding.includes(r) ? (stock.get(`${r.from_location_id}:${itemId}`) ?? 0) : null;

    // Workflow A money: only the owner and the purchaser see it.
    const seesMoney = c.boss || c.purchaser;
    const moneyOf = (r: (typeof rows)[number]) => {
      if (!r.flow_a || !seesMoney) return null;
      const mine = lines.filter((l) => l.request_id === r.id);
      if (!mine.some((l) => l.line_total != null)) return null;
      const total = birr(mine.reduce((s, l) => s + birr(l.line_total), 0));
      const spent = birr(mine.filter((l) => l.bought === true).reduce((s, l) => s + birr(l.line_total), 0));
      return { total, spent, left: birr(total - spent) };
    };

    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      kind: r.kind as Kind,
      status: r.status,
      from: r.from_location_id ? { id: r.from_location_id, name: placeName(r.from_location_id) } : null,
      to: r.to_location_id ? { id: r.to_location_id, name: placeName(r.to_location_id) } : null,
      note: r.note,
      back_note: r.back_note,
      rounds: r.rounds,
      requested_by: r.requested_by,
      requested_by_name: who(r.requested_by),
      store_ok_by_name: who(r.store_ok_by),
      store_ok_at: at(r.store_ok_at),
      owner_ok_by_name: who(r.owner_ok_by),
      owner_ok_at: at(r.owner_ok_at),
      bought_by_name: who(r.bought_by),
      bought_at: at(r.bought_at),
      bought_note: r.bought_note,
      fb_check: r.fb_check,
      checked_by_name: who(r.checked_by),
      checked_at: at(r.checked_at),
      /** Workflow A (fixed when it was sent). */
      flow_a: r.flow_a,
      /** No purchaser: the owner's OK puts the items in the store (fixed when it was sent). */
      direct: r.direct,
      buy_ok_by_name: who(r.buy_ok_by),
      buy_ok_at: at(r.buy_ok_at),
      /** Workflow A birr: given (total), spent, still with the purchaser (left). Null for people who don't see money. */
      money: moneyOf(r),
      received_by_name: who(r.received_by),
      received_at: at(r.received_at),
      sent_back_by_name: who(r.sent_back_by),
      created_at: at(r.created_at),
      updated_at: at(r.updated_at),
      items: lines
        .filter((l) => l.request_id === r.id)
        .map((l) => ({
          id: l.id,
          inventory_item_id: l.inventory_item_id,
          name: l.name,
          unit: l.unit,
          ...bigOf(l.inventory_item_id, l.unit),
          quantity: l.quantity,
          asked_quantity: l.asked_quantity,
          in_store: inStore(r, l.inventory_item_id),
          unit_price: seesMoney && l.unit_price != null ? birr(l.unit_price) : null,
          line_total: seesMoney && l.line_total != null ? birr(l.line_total) : null,
          bought: l.bought,
        })),
      can: this.actions(r, c),
    }));
  }

  /** Amounts now, by "store id:item id". */
  private async stockAt(locationIds: string[], itemIds: string[]) {
    const ids = itemIds.filter(Boolean);
    const rows = ids.length
      ? await db
          .select({
            loc: inventoryStock.location_id,
            item: inventoryStock.inventory_item_id,
            qty: inventoryStock.quantity,
          })
          .from(inventoryStock)
          .where(
            and(
              eq(inventoryStock.branch_id, requireBranchId()),
              inArray(inventoryStock.location_id, locationIds),
              inArray(inventoryStock.inventory_item_id, ids),
            ),
          )
      : [];
    return new Map(rows.map((s) => [`${s.loc}:${s.item}`, s.qty]));
  }

  private actions(r: typeof storeRequests.$inferSelect, c: Caller) {
    const mine = r.requested_by === c.userId;
    const keeperOfFrom = !!r.from_location_id && c.stores.includes(r.from_location_id);
    const keeperOfTo = !!r.to_location_id && c.stores.includes(r.to_location_id);
    // F&B steps: only the F&B manager checks, then only the owner gives the final OK.
    const fbStep = r.kind === "purchase" && r.status === "checking" && c.fbm;
    const finalStep = r.kind === "purchase" && r.status === "final_check" && c.boss;
    // Workflow A: the owner checks what the purchaser bought.
    const buyStep = r.kind === "purchase" && r.status === "buy_check" && c.boss;
    const decide =
      (r.status === "waiting_owner" && c.boss) ||
      (r.status === "waiting_store" && (keeperOfFrom || c.boss)) ||
      fbStep ||
      buyStep ||
      finalStep;
    const buying = r.kind === "purchase" && r.status === "approved" && (c.purchaser || c.boss);
    return {
      approve: decide,
      /** Workflow A: the owner types a price for each item before approving. */
      set_prices: r.flow_a && r.kind === "purchase" && r.status === "waiting_owner" && c.boss,
      /** Workflow A: the purchaser ticks items one by one. */
      tick: r.flow_a && buying,
      change_amounts: (decide && r.status === "waiting_store") || fbStep,
      send_back: decide,
      edit: r.status === "sent_back" && mine,
      // Workflow A: once the owner gave money to buy, only the owner can cancel.
      cancel:
        ["waiting_store", "waiting_owner", "sent_back", "approved"].includes(r.status) &&
        (c.boss || (mine && !(r.flow_a && r.status === "approved"))),
      bought: buying,
      receive: r.kind === "purchase" && r.status === "bought" && (keeperOfTo || c.boss),
    };
  }

  // ── asking ────────────────────────────────────────────────────────────

  /** Check the request body and turn it into clean lines. */
  private async clean(
    c: Caller,
    body: { kind?: unknown; from_location_id?: unknown; to_location_id?: unknown; note?: unknown; items?: unknown },
  ) {
    const branchId = requireBranchId();
    const kind = String(body?.kind ?? "") as Kind;
    if (!KINDS.has(kind)) throw new BadRequestException("Pick Item request or Purchase request.");
    const to = String(body?.to_location_id ?? "");
    const from = kind === "item" ? String(body?.from_location_id ?? "") : null;
    if (!to) throw new BadRequestException("Pick your store.");
    if (kind === "item" && !from) throw new BadRequestException("Pick the store to take items from.");
    if (from && from === to) throw new BadRequestException("Pick a different store to take items from.");

    const placeIds = [to, ...(from ? [from] : [])];
    const found = await db
      .select({ id: stockLocations.id })
      .from(stockLocations)
      .where(and(eq(stockLocations.branch_id, branchId), inArray(stockLocations.id, placeIds)));
    if (found.length !== placeIds.length) throw new NotFoundException("We couldn't find that store.");
    if (!c.boss && !c.stores.includes(to)) throw new ForbiddenException("You can only ask for your own store.");

    const raw = Array.isArray(body?.items) ? (body.items as LineIn[]) : [];
    if (!raw.length) throw new BadRequestException("Pick at least one item.");
    if (raw.length > MAX_LINES) throw new BadRequestException(`You can ask for up to ${MAX_LINES} items at once.`);

    const itemIds = raw.map((l) => String(l?.inventory_item_id ?? "")).filter(Boolean);
    const known = itemIds.length
      ? await db
          .select({ id: inventoryItems.id, name: inventoryItems.name, base_unit: inventoryItems.base_unit, unit: inventoryItems.unit })
          .from(inventoryItems)
          .where(and(eq(inventoryItems.branch_id, branchId), inArray(inventoryItems.id, itemIds)))
      : [];
    // "That store has only 5" would tell a storekeeper what another store has,
    // so their request goes through and the people who OK it see the amounts.
    const maySee = !!from && (c.boss || c.stores.includes(from));
    const stock = maySee ? await this.stockAt([from!], itemIds) : null;

    const seen = new Set<string>();
    const lines = raw.map((l, i) => {
      const qty = Number(l?.quantity);
      if (!Number.isInteger(qty) || qty <= 0) throw new BadRequestException("Each item needs how many, as a whole number.");
      const id = String(l?.inventory_item_id ?? "");
      if (id) {
        const item = known.find((k) => k.id === id);
        if (!item) throw new NotFoundException("We couldn't find one of the items.");
        if (seen.has(id)) throw new BadRequestException(`"${item.name}" is in the list twice.`);
        seen.add(id);
        if (stock) {
          const has = stock.get(`${from}:${id}`) ?? 0;
          if (has < qty) throw new BadRequestException(`That store has only ${has} ${item.base_unit || item.unit} of ${item.name}.`);
        }
        return { inventory_item_id: id, name: item.name, unit: item.base_unit || item.unit || "piece", quantity: qty, sort_order: i };
      }
      if (kind === "item") throw new BadRequestException("Pick items from the store's list.");
      const name = String(l?.name ?? "").replace(/\s+/g, " ").trim();
      const unit = String(l?.unit ?? "").trim().toLowerCase();
      if (!name) throw new BadRequestException("Enter the name of the new item.");
      if (name.length > 200) throw new BadRequestException("The name is too long.");
      if (!unit) throw new BadRequestException(`Pick a unit for ${name}.`);
      return { inventory_item_id: null, name, unit: unit.slice(0, 50), quantity: qty, sort_order: i };
    });

    const note = String(body?.note ?? "").trim().slice(0, 1000) || null;
    return { kind, from, to, note, lines };
  }

  /** Item requests first go to the keeper of the store they take from, if it has one. */
  private async firstStep(kind: Kind, from: string | null, requester: string) {
    if (kind === "purchase" || !from) return "waiting_owner";
    const keepers = await this.keepersOf(from);
    return keepers.some((id) => id !== requester) ? "waiting_store" : "waiting_owner";
  }

  async create(body: Parameters<StoreRequestsService["clean"]>[1]) {
    const c = await this.caller();
    if (!this.canAsk(c)) throw new ForbiddenException("Only a storekeeper or a manager can ask. Ask your manager.");
    const v = await this.clean(c, body);
    if (c.keeper) await refuseIfPageOff(v.kind === "purchase" ? "purchase" : "items");
    const status = await this.firstStep(v.kind, v.from, c.userId);
    const branchId = requireBranchId();
    const steps = v.kind === "purchase" ? await purchaseSteps(requireBusinessId()) : null;
    // Workflow A always has the F&B step. No purchaser has neither.
    const direct = !!steps?.direct;
    const flowA = !!steps?.workflowA;
    const fbCheck = !!steps && (steps.fbCheck || flowA);

    const row = await db.transaction(async (tx) => {
      // One number after another per branch (lock so two at once don't clash).
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"store_requests:" + branchId}))`);
      const [{ n }] = await tx
        .select({ n: sql<number>`coalesce(max(${storeRequests.number}), 0)::int` })
        .from(storeRequests)
        .where(eq(storeRequests.branch_id, branchId));
      const [created] = await tx
        .insert(storeRequests)
        .values({
          ...tenantInsert(),
          number: Number(n) + 1,
          kind: v.kind,
          status,
          from_location_id: v.from,
          to_location_id: v.to,
          note: v.note,
          requested_by: c.userId,
          fb_check: fbCheck,
          flow_a: flowA,
          direct,
        })
        .returning();
      await tx.insert(storeRequestItems).values(v.lines.map((l) => ({ ...l, request_id: created.id })));
      return created;
    });
    await this.tell(row, "sent");
    return this.printNew(row.id);
  }

  /** Fix a request that was sent back, and send it again. */
  async resend(id: string, body: Parameters<StoreRequestsService["clean"]>[1]) {
    const c = await this.caller();
    const row = await this.find(id);
    if (!this.actions(row, c).edit) throw new ForbiddenException("You can only fix a request that was sent back to you.");
    const v = await this.clean(c, { ...body, kind: row.kind });
    const status = await this.firstStep(v.kind, v.from, row.requested_by ?? c.userId);
    const steps = row.kind === "purchase" ? await purchaseSteps(requireBusinessId()) : null;
    const direct = !!steps?.direct;
    const flowA = !!steps?.workflowA;
    const fbCheck = !!steps && (steps.fbCheck || flowA);
    const [updated] = await db.transaction(async (tx) => {
      await tx.delete(storeRequestItems).where(eq(storeRequestItems.request_id, id));
      await tx.insert(storeRequestItems).values(v.lines.map((l) => ({ ...l, request_id: id })));
      return tx
        .update(storeRequests)
        .set({
          status,
          from_location_id: v.from,
          to_location_id: v.to,
          note: v.note,
          rounds: row.rounds + 1,
          store_ok_by: null,
          store_ok_at: null,
          fb_check: fbCheck,
          flow_a: flowA,
          direct,
          updated_at: new Date(),
        })
        .where(and(eq(storeRequests.id, id), eq(storeRequests.status, "sent_back")))
        .returning();
    });
    if (!updated) throw new BadRequestException("This request changed. Please look again.");
    await this.tell(updated, "sent");
    return this.printNew(id);
  }

  // ── printing ──────────────────────────────────────────────────────────

  /** A request was just sent: it comes out on the printer the owner picked
   * (an item request: the printer of the store that gives the items). */
  private async printNew(id: string) {
    const r = await this.get(id);
    await this.printer.sendQuietly(r.kind, () => requestPaper(r, true), r.from?.id);
    return r;
  }

  /**
   * Someone tapped Print. Body { request_ids: [...] } (one = its own paper,
   * more = the history list) or { store_id }. When the owner picked no
   * printer, the paper comes back for the normal print window.
   */
  async print(body: { request_ids?: unknown; store_id?: unknown; list?: unknown }) {
    if (body?.store_id) {
      const paper = await this.storeList(String(body.store_id));
      const sent = await this.printer.send("lists", paper);
      return { ...sent, paper: sent.sent ? null : paper };
    }
    const ids = Array.isArray(body?.request_ids) ? body.request_ids.map(String) : [];
    if (!ids.length) throw new BadRequestException("There is nothing to print.");
    // Only what this person sees in their own lists.
    const { requests } = await this.list("all");
    const rows = ids.map((id) => requests.find((r) => r.id === id)).filter((r) => !!r);
    if (!rows.length) throw new NotFoundException("We couldn't find that request.");
    const one = rows.length === 1 && body.list !== true;
    const paper = one ? requestPaper(rows[0]) : historyPaper(rows);
    const sent = await this.printer.send(one ? rows[0].kind : "lists", paper, rows[0].from?.id);
    return { ...sent, paper: sent.sent ? null : paper };
  }

  /** What is in one store now, for people who may see that store. */
  private async storeList(storeId: string) {
    const c = await this.caller();
    if (c.keeper) {
      await refuseIfPageOff("stores");
      if (!c.stores.includes(storeId)) throw new ForbiddenException("This is not your store.");
    } else if (!c.boss) {
      const may = await this.rolePermissions.getEffective(c.role);
      if (may.inventory?.read !== true) throw new ForbiddenException("Your role can't do this. Ask your manager.");
      const places = await this.rolePermissions.getAllowedLocations("inventory");
      if (places !== null && !places.includes(storeId)) throw new ForbiddenException("Your role can't do this. Ask your manager.");
    }
    const branchId = requireBranchId();
    const [store] = /^[0-9a-f-]{36}$/i.test(storeId)
      ? await db
          .select({ name: stockLocations.name })
          .from(stockLocations)
          .where(and(eq(stockLocations.id, storeId), eq(stockLocations.branch_id, branchId)))
      : [];
    if (!store) throw new NotFoundException("We couldn't find that store.");
    const items = await db
      .select({
        name: inventoryItems.name,
        base_unit: inventoryItems.base_unit,
        unit: inventoryItems.unit,
        per: inventoryItems.pieces_per_unit,
        quantity: inventoryStock.quantity,
      })
      .from(inventoryStock)
      .innerJoin(inventoryItems, eq(inventoryStock.inventory_item_id, inventoryItems.id))
      .where(and(eq(inventoryStock.branch_id, branchId), eq(inventoryStock.location_id, storeId)))
      .orderBy(inventoryItems.name);
    if (!items.length) throw new BadRequestException("There is nothing to print.");
    return storePaper(
      store.name,
      items.map((i) => ({
        name: i.name,
        quantity: i.quantity,
        unit: i.base_unit || "piece",
        ...bigUnit(i.base_unit, i.unit, i.per),
      })),
    );
  }

  // ── deciding ──────────────────────────────────────────────────────────

  /** The amounts the giving store's keeper typed, by line id. 0 = not this item. */
  private newAmounts(lines: (typeof storeRequestItems.$inferSelect)[], items: unknown) {
    const amounts = new Map(lines.map((l) => [l.id, l.quantity]));
    if (items == null) return amounts;
    if (!Array.isArray(items)) throw new BadRequestException("Each item needs how many, as a whole number.");
    for (const i of items as { id?: unknown; quantity?: unknown }[]) {
      const lineId = String(i?.id ?? "");
      if (!amounts.has(lineId)) throw new BadRequestException("This request changed. Please look again.");
      const qty = i?.quantity;
      if (typeof qty !== "number" || !Number.isInteger(qty) || qty < 0) {
        throw new BadRequestException("Each item needs how many, as a whole number.");
      }
      amounts.set(lineId, qty);
    }
    if (![...amounts.values()].some((q) => q > 0)) {
      throw new BadRequestException("Give at least one item, or send the request back.");
    }
    return amounts;
  }

  /**
   * The giving store's keeper says OK (and may change the amounts), then the
   * owner gives the last OK and the items move at once. If the owner set the
   * final approver to the store, that store's OK finishes the request.
   */
  async approve(id: string, items?: unknown, prices?: unknown) {
    const c = await this.caller();
    const row = await this.find(id);
    if (!this.actions(row, c).approve) throw new ForbiddenException("This is not yours to approve.");

    // No purchaser: the owner's OK puts the items in the store.
    if (row.direct && row.kind === "purchase" && row.status === "waiting_owner") {
      if (items != null) throw new BadRequestException("This request changed. Please look again.");
      return this.directOk(row, c);
    }

    // Workflow A steps.
    if (row.flow_a && row.kind === "purchase" && row.status === "waiting_owner") return this.priceOk(row, c, prices);
    if (row.status === "buy_check") {
      if (items != null) throw new BadRequestException("This request changed. Please look again.");
      return this.buyOk(row, c);
    }

    if (row.status === "checking") return this.fbChecked(row, c, items);
    if (row.status === "final_check") {
      if (items != null) throw new BadRequestException("This request changed. Please look again.");
      return this.finalOk(row, c);
    }

    if (row.status === "waiting_store") {
      const lines = await db.select().from(storeRequestItems).where(eq(storeRequestItems.request_id, id));
      const amounts = this.newAmounts(lines, items);
      const stock = await this.stockAt([row.from_location_id!], lines.map((l) => l.inventory_item_id!));
      for (const l of lines) {
        const has = stock.get(`${row.from_location_id}:${l.inventory_item_id}`) ?? 0;
        if (has < amounts.get(l.id)!) throw new BadRequestException(`That store has only ${has} ${l.unit} of ${l.name}.`);
      }
      const changed = lines.filter((l) => amounts.get(l.id) !== l.quantity);
      const storeFinishes = row.kind === "item" && (await this.finalApprover()) === "store";

      // The owner can let the reviewing store finish an item request.
      if (storeFinishes) {
        if (changed.length > 0) {
          await db.transaction(async (tx) => {
            const [claimed] = await tx
              .select({ id: storeRequests.id })
              .from(storeRequests)
              .where(and(eq(storeRequests.id, id), eq(storeRequests.status, "waiting_store"), eq(storeRequests.rounds, row.rounds)))
              .limit(1);
            if (!claimed) throw new BadRequestException("This request changed. Please look again.");
            for (const l of changed) {
              await tx
                .update(storeRequestItems)
                .set({ quantity: amounts.get(l.id)!, asked_quantity: l.quantity })
                .where(eq(storeRequestItems.id, l.id));
            }
          });
        }
        return this.finishItemRequest(id, row, c.userId, "waiting_store");
      }

      const u = await db.transaction(async (tx) => {
        const [claimed] = await tx
          .update(storeRequests)
          .set({ status: "waiting_owner", store_ok_by: c.userId, store_ok_at: new Date(), back_note: null, updated_at: new Date() })
          // Same round: not fixed and sent again since we read the items.
          .where(and(eq(storeRequests.id, id), eq(storeRequests.status, "waiting_store"), eq(storeRequests.rounds, row.rounds)))
          .returning();
        if (!claimed) throw new BadRequestException("This request changed. Please look again.");
        for (const l of changed) {
          await tx
            .update(storeRequestItems)
            .set({ quantity: amounts.get(l.id)!, asked_quantity: l.quantity })
            .where(eq(storeRequestItems.id, l.id));
        }
        return claimed;
      });
      await this.tell(u, "store_ok", changed.length > 0);
      return this.get(id);
    }

    // Amounts are only changed at the store's step. Someone else finished that
    // step while this screen was open: look again before the last OK.
    if (items != null) throw new BadRequestException("This request changed. Please look again.");

    // waiting_owner — claim it first, so a double tap can't move stock twice.
    if (row.kind === "item") return this.finishItemRequest(id, row, c.userId, "waiting_owner");

    const [u] = await db
      .update(storeRequests)
      .set({ status: "approved", owner_ok_by: c.userId, owner_ok_at: new Date(), back_note: null, updated_at: new Date() })
      .where(and(eq(storeRequests.id, id), eq(storeRequests.status, "waiting_owner")))
      .returning();
    if (!u) throw new BadRequestException("This request changed. Please look again.");
    await this.tell(u, "approved");
    return this.get(id);
  }

  /** This business's choice. Missing or unknown values keep the owner as the final approver. */
  private async finalApprover() {
    const rows = await db
      .select({ branch_id: systemSettings.branch_id, value: systemSettings.value })
      .from(systemSettings)
      .where(and(eq(systemSettings.business_id, requireBusinessId()), eq(systemSettings.key, ITEM_REQUEST_FINAL_APPROVER_KEY)));
    const here = rows.find((r) => r.branch_id === requireBranchId()) ?? rows[0];
    return parseFinalApprover(here?.value);
  }

  /** Move the items and mark the item request done. A failed move puts the request back. */
  private async finishItemRequest(
    id: string,
    row: typeof storeRequests.$inferSelect,
    userId: string,
    fromStatus: "waiting_store" | "waiting_owner",
  ) {
    const now = new Date();
    const [u] = await db
      .update(storeRequests)
      .set({
        status: "done",
        back_note: null,
        updated_at: now,
        ...(fromStatus === "waiting_store"
          ? { store_ok_by: userId, store_ok_at: now }
          : { owner_ok_by: userId, owner_ok_at: now }),
      })
      .where(and(eq(storeRequests.id, id), eq(storeRequests.status, fromStatus)))
      .returning();
    if (!u) throw new BadRequestException("This request changed. Please look again.");

    let changed = false;
    try {
      const lines = await db.select().from(storeRequestItems).where(eq(storeRequestItems.request_id, id));
      changed = lines.some((l) => l.asked_quantity !== null);
      const transfer = await this.inventory.createTransfer(
        {
          from_location_id: row.from_location_id,
          to_location_id: row.to_location_id,
          status: "received",
          notes: `Item request #${row.number}`,
          user_id: userId,
          items: lines
            .filter((l) => l.quantity > 0)
            .map((l) => ({ inventory_item_id: l.inventory_item_id, quantity: l.quantity })),
        },
        { skipLocationCheck: true },
      );
      await db.update(storeRequests).set({ transfer_id: transfer.id }).where(eq(storeRequests.id, id));
    } catch (e) {
      await db
        .update(storeRequests)
        .set({
          status: fromStatus,
          ...(fromStatus === "waiting_store"
            ? { store_ok_by: null, store_ok_at: null }
            : { owner_ok_by: null, owner_ok_at: null }),
        })
        .where(eq(storeRequests.id, id));
      throw e;
    }
    await this.tell(u, "moved", changed);
    return this.get(id);
  }

  async sendBack(id: string, note: unknown) {
    const c = await this.caller();
    const text = String(note ?? "").trim();
    if (!text) throw new BadRequestException("Write what to change.");
    const row = await this.find(id);
    if (!this.actions(row, c).send_back) throw new ForbiddenException("This is not yours to send back.");
    // F&B steps: the F&B manager sends it back to the purchaser (to buy
    // again), the owner sends it back to the F&B manager (to check again).
    // Workflow A: the owner sends the buying back to the purchaser.
    const status =
      row.status === "checking" || row.status === "buy_check"
        ? "approved"
        : row.status === "final_check"
          ? "checking"
          : "sent_back";
    const [u] = await db
      .update(storeRequests)
      .set({ status, back_note: text.slice(0, 1000), sent_back_by: c.userId, updated_at: new Date() })
      .where(and(eq(storeRequests.id, id), eq(storeRequests.status, row.status)))
      .returning();
    if (!u) throw new BadRequestException("This request changed. Please look again.");
    await this.tell(u, status === "sent_back" ? "sent_back" : status === "approved" ? "back_to_buyer" : "back_to_fb");
    return this.get(id);
  }

  async cancel(id: string) {
    const c = await this.caller();
    const row = await this.find(id);
    if (!this.actions(row, c).cancel) throw new ForbiddenException("You can't cancel this request.");
    const [u] = await db
      .update(storeRequests)
      .set({ status: "cancelled", updated_at: new Date() })
      .where(and(eq(storeRequests.id, id), eq(storeRequests.status, row.status)))
      .returning();
    if (!u) throw new BadRequestException("This request changed. Please look again.");
    // Someone else cancelled it: tell the one who asked.
    if (u.requested_by && u.requested_by !== c.userId) await this.tell(u, "cancelled");
    return this.get(id);
  }

  // ── buying and receiving ──────────────────────────────────────────────

  async bought(id: string, note: unknown) {
    const c = await this.caller();
    const row = await this.find(id);
    if (!this.actions(row, c).bought) throw new ForbiddenException("Only the purchaser can mark this as bought.");
    if (row.flow_a) {
      const lines = await db.select().from(storeRequestItems).where(eq(storeRequestItems.request_id, id));
      if (!lines.some((l) => l.bought === true)) {
        throw new BadRequestException("Tick the items you bought first.");
      }
    }
    const [u] = await db
      .update(storeRequests)
      .set({
        // Workflow A: the owner checks the buying first. With the F&B steps the
        // F&B manager checks it; else the storekeeper receives it.
        status: row.flow_a ? "buy_check" : row.fb_check ? "checking" : "bought",
        back_note: null,
        bought_by: c.userId,
        bought_at: new Date(),
        bought_note: String(note ?? "").trim().slice(0, 1000) || null,
        updated_at: new Date(),
      })
      .where(and(eq(storeRequests.id, id), eq(storeRequests.status, "approved")))
      .returning();
    if (!u) throw new BadRequestException("This request changed. Please look again.");
    await this.tell(u, "bought");
    return this.get(id);
  }

  /** The storekeeper got the goods: they go into the store. */
  async receive(id: string) {
    const c = await this.caller();
    const row = await this.find(id);
    if (!this.actions(row, c).receive) throw new ForbiddenException("Only this store's storekeeper can receive it.");
    const [u] = await db
      .update(storeRequests)
      .set({ status: "received", received_by: c.userId, received_at: new Date(), updated_at: new Date() })
      .where(and(eq(storeRequests.id, id), eq(storeRequests.status, "bought")))
      .returning();
    if (!u) throw new BadRequestException("This request changed. Please look again.");
    await this.putInStore(row, "bought");
    await this.tell(u, "received");
    return this.get(id);
  }

  // ── Workflow A ────────────────────────────────────────────────────────

  /**
   * The owner typed a price for one of each item. The system works out price ×
   * how many for each line and the total, then the purchaser gets the list.
   */
  private async priceOk(row: typeof storeRequests.$inferSelect, c: Caller, prices: unknown) {
    const id = row.id;
    const lines = await db.select().from(storeRequestItems).where(eq(storeRequestItems.request_id, id));
    if (!Array.isArray(prices)) throw new BadRequestException("Type a price for each item.");
    const typed = new Map<string, number>();
    for (const p of prices as { id?: unknown; unit_price?: unknown }[]) {
      const lineId = String(p?.id ?? "");
      if (!lines.some((l) => l.id === lineId)) throw new BadRequestException("This request changed. Please look again.");
      const n = Number(p?.unit_price);
      if (!Number.isFinite(n) || n <= 0) throw new BadRequestException("Type a price for each item.");
      if (n > MAX_PRICE) throw new BadRequestException("A price is too big. Please check it.");
      typed.set(lineId, birr(n));
    }
    const missing = lines.find((l) => !typed.has(l.id));
    if (missing) throw new BadRequestException(`Type a price for ${missing.name}.`);

    const u = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(storeRequests)
        .set({ status: "approved", owner_ok_by: c.userId, owner_ok_at: new Date(), back_note: null, updated_at: new Date() })
        // Same round: not fixed and sent again since we read the items.
        .where(and(eq(storeRequests.id, id), eq(storeRequests.status, "waiting_owner"), eq(storeRequests.rounds, row.rounds)))
        .returning();
      if (!claimed) throw new BadRequestException("This request changed. Please look again.");
      for (const l of lines) {
        const price = typed.get(l.id)!;
        await tx
          .update(storeRequestItems)
          .set({ unit_price: price.toFixed(2), line_total: birr(price * l.quantity).toFixed(2), bought: null })
          .where(eq(storeRequestItems.id, l.id));
      }
      return claimed;
    });
    await this.tell(u, "approved");
    return this.get(id);
  }

  /** The purchaser ticks (or unticks) one item as bought. Saved at once. */
  async tick(id: string, lineId: unknown, bought: unknown) {
    const c = await this.caller();
    const row = await this.find(id);
    if (!this.actions(row, c).tick) throw new ForbiddenException("Only the purchaser can tick items.");
    if (typeof bought !== "boolean") throw new BadRequestException("Tick the item or take the tick off.");
    await db.transaction(async (tx) => {
      // Lock the request: the tick only counts while it is still being bought.
      const [still] = await tx
        .select({ status: storeRequests.status })
        .from(storeRequests)
        .where(eq(storeRequests.id, id))
        .for("update");
      if (still?.status !== "approved") throw new BadRequestException("This request changed. Please look again.");
      const [line] = await tx
        .update(storeRequestItems)
        .set({ bought })
        .where(and(eq(storeRequestItems.id, String(lineId ?? "")), eq(storeRequestItems.request_id, id)))
        .returning({ id: storeRequestItems.id });
      if (!line) throw new BadRequestException("This request changed. Please look again.");
      await tx.update(storeRequests).set({ updated_at: new Date() }).where(eq(storeRequests.id, id));
    });
    return this.get(id);
  }

  /** The owner looked at what was bought and spent: on to the F&B manager. */
  private async buyOk(row: typeof storeRequests.$inferSelect, c: Caller) {
    const [u] = await db
      .update(storeRequests)
      .set({ status: "checking", buy_ok_by: c.userId, buy_ok_at: new Date(), back_note: null, updated_at: new Date() })
      .where(and(eq(storeRequests.id, row.id), eq(storeRequests.status, "buy_check")))
      .returning();
    if (!u) throw new BadRequestException("This request changed. Please look again.");
    await this.tell(u, "buy_ok");
    return this.get(row.id);
  }

  // ── No purchaser ──────────────────────────────────────────────────────

  /** The owner approved: the items go into the asking store at once. */
  private async directOk(row: typeof storeRequests.$inferSelect, c: Caller) {
    const now = new Date();
    const [u] = await db
      .update(storeRequests)
      .set({
        status: "received",
        owner_ok_by: c.userId,
        owner_ok_at: now,
        received_by: c.userId,
        received_at: now,
        back_note: null,
        updated_at: now,
      })
      // Same round: not fixed and sent again since the owner looked at it.
      .where(and(eq(storeRequests.id, row.id), eq(storeRequests.status, "waiting_owner"), eq(storeRequests.rounds, row.rounds)))
      .returning();
    if (!u) throw new BadRequestException("This request changed. Please look again.");
    try {
      await this.putInStore(row, "waiting_owner");
    } catch (e) {
      // Nothing went in: it waits for the owner again.
      await db
        .update(storeRequests)
        .set({ owner_ok_by: null, owner_ok_at: null })
        .where(and(eq(storeRequests.id, row.id), eq(storeRequests.status, "waiting_owner")));
      throw e;
    }
    await this.tell(u, "stored");
    return this.get(row.id);
  }

  // ── F&B steps ─────────────────────────────────────────────────────────

  /** The F&B manager measured the goods (and may have changed the amounts): on to the owner. */
  private async fbChecked(row: typeof storeRequests.$inferSelect, c: Caller, items: unknown) {
    const id = row.id;
    // Workflow A: only what the purchaser bought is measured.
    const lines = (await db.select().from(storeRequestItems).where(eq(storeRequestItems.request_id, id))).filter(
      (l) => l.bought !== false,
    );
    const amounts = this.newAmounts(lines, items);
    const changed = lines.filter((l) => amounts.get(l.id) !== l.quantity);
    const u = await db.transaction(async (tx) => {
      const [claimed] = await tx
        .update(storeRequests)
        .set({ status: "final_check", checked_by: c.userId, checked_at: new Date(), back_note: null, updated_at: new Date() })
        .where(and(eq(storeRequests.id, id), eq(storeRequests.status, "checking")))
        .returning();
      if (!claimed) throw new BadRequestException("This request changed. Please look again.");
      for (const l of changed) {
        // Keep what was first asked for, to show next to what came.
        const asked = l.asked_quantity ?? l.quantity;
        const qty = amounts.get(l.id)!;
        await tx
          .update(storeRequestItems)
          .set({ quantity: qty, asked_quantity: qty === asked ? null : asked })
          .where(eq(storeRequestItems.id, l.id));
      }
      return claimed;
    });
    await this.tell(u, "checked", changed.length > 0);
    return this.get(id);
  }

  /** The owner's final OK: the items go into the store at once. */
  private async finalOk(row: typeof storeRequests.$inferSelect, c: Caller) {
    const [u] = await db
      .update(storeRequests)
      .set({ status: "received", received_by: c.userId, received_at: new Date(), updated_at: new Date() })
      .where(and(eq(storeRequests.id, row.id), eq(storeRequests.status, "final_check")))
      .returning();
    if (!u) throw new BadRequestException("This request changed. Please look again.");
    await this.putInStore(row, "final_check");
    await this.tell(u, "stored");
    return this.get(row.id);
  }

  /**
   * Add the bought lines to the request's store. When nothing could be added,
   * the request goes back to `before` so it can be tried again.
   */
  private async putInStore(row: typeof storeRequests.$inferSelect, before: "bought" | "final_check" | "waiting_owner") {
    const id = row.id;
    // Lines measured at 0, or not bought (Workflow A), add nothing.
    const lines = (await db.select().from(storeRequestItems).where(eq(storeRequestItems.request_id, id))).filter(
      (l) => l.quantity > 0 && l.bought !== false,
    );
    const done: string[] = [];
    try {
      for (const l of lines) {
        const { item } = await this.inventory.addToStore(
          {
            location_id: row.to_location_id,
            name: l.name,
            unit: l.unit,
            quantity: l.quantity,
            ...(l.inventory_item_id ? { item_id: l.inventory_item_id } : {}),
          },
          { movementType: "purchase", source: "purchase_request" },
        );
        done.push(l.id);
        if (!l.inventory_item_id && item?.id) {
          await db.update(storeRequestItems).set({ inventory_item_id: item.id }).where(eq(storeRequestItems.id, l.id));
        }
      }
    } catch (e) {
      // Nothing half-done is hidden: lines already added stay, the rest waits.
      if (!done.length) {
        await db
          .update(storeRequests)
          .set({ status: before, received_by: null, received_at: null })
          .where(eq(storeRequests.id, id));
      }
      throw e;
    }
  }

  /** Workflow A birr of one request, for the alerts. */
  private async moneyOf(id: string) {
    const lines = await db.select().from(storeRequestItems).where(eq(storeRequestItems.request_id, id));
    const total = birr(lines.reduce((s, l) => s + birr(l.line_total), 0));
    const spent = birr(lines.filter((l) => l.bought === true).reduce((s, l) => s + birr(l.line_total), 0));
    return { total, spent, left: birr(total - spent) };
  }

  // ── telling people ────────────────────────────────────────────────────

  /** Active storekeepers who have this store. */
  private async keepersOf(locationId: string): Promise<string[]> {
    const rows = await db
      .select({ id: users.id, meta: users.meta, is_active: users.is_active })
      .from(users)
      .where(and(eq(users.branch_id, requireBranchId()), eq(users.role, "storekeeper")));
    // Only keepers who have the Item request page are asked (the others never see it).
    return rows
      .filter(
        (u) =>
          u.is_active !== false &&
          storeIdsFromMeta(u.meta).includes(locationId) &&
          storekeeperPagesFromMeta(u.meta).includes("items"),
      )
      .map((u) => u.id);
  }

  private async tell(
    r: typeof storeRequests.$inferSelect,
    event:
      | "sent"
      | "store_ok"
      | "approved"
      | "moved"
      | "sent_back"
      | "bought"
      | "received"
      // F&B steps
      | "checked"
      | "stored"
      | "back_to_buyer"
      | "back_to_fb"
      // Workflow A
      | "buy_ok"
      | "cancelled",
    /** The giving store changed some amounts. */
    changed = false,
  ) {
    try {
      const businessId = requireBusinessId();
      const branchId = requireBranchId();
      const staff = await this.notifications.staffOf(businessId, branchId);
      const bosses = staff.filter((s) => s.isOwner).map((s) => s.id);
      const purchasers = staff.filter((s) => s.role === "purchaser").map((s) => s.id);
      const fbManagers = staff.filter((s) => s.role === FB_MANAGER_ROLE).map((s) => s.id);
      const [place] = r.to_location_id
        ? await db.select({ name: stockLocations.name }).from(stockLocations).where(eq(stockLocations.id, r.to_location_id))
        : [];
      const [fromPlace] = r.from_location_id
        ? await db.select({ name: stockLocations.name }).from(stockLocations).where(eq(stockLocations.id, r.from_location_id))
        : [];
      const store = place?.name ?? "the store";
      const what = r.kind === "item" ? "Item request" : "Purchase request";
      const kind = r.kind === "item" ? "transfer" : "buying";
      const changedText = changed ? `${fromPlace?.name ?? "The other store"} changed some amounts.` : undefined;
      const mineLink = r.kind === "item" ? LINK.item : LINK.purchase;
      // Each step changes updated_at, so a step done again (sent back, bought
      // again) gets a new alert; a double tap on the same step does not.
      const key = `store-request:${r.id}:${event}:${r.rounds}:${r.updated_at.getTime()}`;
      const base = { businessId, branchId, kind, key } as const;
      const send = (to: (string | null)[], title: string, link: string, body?: string) =>
        this.notifications.push(to, { ...base, kind, title, body: body ?? null, link });

      switch (event) {
        case "sent":
          if (r.status === "waiting_store" && r.from_location_id) {
            await send(await this.keepersOf(r.from_location_id), `${what} #${r.number}: ${store} asks for items from ${fromPlace?.name ?? "your store"}`, LINK.item);
          } else {
            await send(bosses, `${what} #${r.number} from ${store} needs your OK`, LINK.owner);
          }
          break;
        case "store_ok":
          await send(bosses, `${what} #${r.number} from ${store} needs your OK`, LINK.owner, changedText);
          // The one who asked sees it move on.
          await send([r.requested_by], `${fromPlace?.name ?? "The other store"} said OK to request #${r.number}. Now the owner.`, mineLink, changedText);
          break;
        case "approved":
          await send([r.requested_by], `${what} #${r.number} was approved`, mineLink);
          if (r.flow_a) {
            const m = await this.moneyOf(r.id);
            await send(
              purchasers,
              `The owner approved request #${r.number}. Buy the items for ${money(m.total)} birr.`,
              LINK.purchaser,
              `For ${store}`,
            );
            break;
          }
          await send(purchasers, `New to buy: request #${r.number} for ${store}`, LINK.purchaser);
          break;
        case "moved": {
          await send([r.requested_by], `Item request #${r.number} is done. The items are in ${store}.`, mineLink, changedText);
          // The giving store's keepers: the items left their store.
          const givers = r.from_location_id ? (await this.keepersOf(r.from_location_id)).filter((id) => id !== r.requested_by) : [];
          await send(givers, `Item request #${r.number} is done. The items went from ${fromPlace?.name ?? "your store"} to ${store}.`, LINK.item);
          break;
        }
        case "cancelled":
          await send([r.requested_by], `${what} #${r.number} was cancelled`, mineLink);
          break;
        case "sent_back":
          await send([r.requested_by], `${what} #${r.number} was sent back to you`, mineLink, r.back_note ?? undefined);
          break;
        case "bought": {
          if (r.status === "buy_check") {
            const m = await this.moneyOf(r.id);
            await send(
              bosses,
              `Bought: request #${r.number}. Spent ${money(m.spent)} of ${money(m.total)} birr. Please check it.`,
              LINK.owner,
              m.left > 0 ? `${money(m.left)} birr is still with the purchaser.` : undefined,
            );
            break;
          }
          if (r.status === "checking") {
            await send(fbManagers, `Bought: request #${r.number} for ${store}. Please check it.`, LINK.check, r.bought_note ?? undefined);
            break;
          }
          const keepers = r.to_location_id ? await this.keepersOf(r.to_location_id) : [];
          await send([...keepers, r.requested_by], `Bought: request #${r.number} for ${store}. Please receive it.`, LINK.purchase, r.bought_note ?? undefined);
          break;
        }
        case "received":
          await send(bosses, `Received: request #${r.number} is in ${store}`, LINK.owner);
          break;
        case "checked":
          await send(
            bosses,
            `F&B checked request #${r.number} for ${store}. Please give the final OK.`,
            LINK.owner,
            changed ? "F&B changed some amounts." : undefined,
          );
          break;
        case "stored": {
          const keepers = r.to_location_id ? await this.keepersOf(r.to_location_id) : [];
          await send([...new Set([...keepers, r.requested_by])], `Request #${r.number} is done. The items are in ${store}.`, LINK.purchase);
          break;
        }
        case "back_to_buyer":
          await send(
            [...new Set([...purchasers, r.bought_by])],
            `Request #${r.number} was sent back to you. Please fix it and buy again.`,
            LINK.purchaser,
            r.back_note ?? undefined,
          );
          break;
        case "buy_ok":
          await send(fbManagers, `Bought: request #${r.number} for ${store}. Please check it.`, LINK.check, r.bought_note ?? undefined);
          break;
        case "back_to_fb":
          await send(
            [...new Set([...fbManagers, r.checked_by])],
            `Request #${r.number} was sent back to you. Please check it again.`,
            LINK.check,
            r.back_note ?? undefined,
          );
          break;
      }
    } catch {
      // An alert that fails must never undo the work itself.
    }
  }
}

