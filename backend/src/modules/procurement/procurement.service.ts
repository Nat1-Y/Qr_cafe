import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, desc, eq, inArray, ne, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  goodsReceiptItems,
  goodsReceipts,
  inventoryItems,
  purchaseEvents,
  purchaseInvoices,
  purchaseOrderItems,
  purchaseOrders,
  purchaseRequestItems,
  purchaseRequests,
  purchaseReturns,
  stockLocations,
  suppliers,
} from "../../db/tables";
import { getTenant, requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import {
  cleanDay,
  cleanMoney,
  cleanNote,
  cleanQty,
  cleanText,
  isUuid,
  itemsById,
  logEvent,
  moveStock,
  namesOf,
  need,
  nextNumber,
  pickLocation,
  readSettings,
  whoAmI,
  writeSettings,
  type Tx,
} from "./procurement-common";
import {
  afterDecision,
  canEditOrder,
  canEditRequest,
  canReceive,
  cleanDecision,
  docCode,
  grossPrice,
  num,
  orderNeedsApproval,
  round2,
  round3,
  statusAfterReceiving,
  toBaseUnits,
  totalsOf,
} from "./procurement-math";

// Buying, part 1: asking for items, approving, buy orders and goods coming in.
// Money (suppliers, bills, payments, returns, reports) is in
// ProcurementMoneyService.

const MAX_LINES = 100;

type LineIn = {
  inventory_item_id: string | null;
  name: string;
  quantity: number;
  unit: string | null;
  pieces_per_unit: number;
  note?: string | null;
  unit_price?: number;
};

const toNum = (v: unknown) => num(v);

@Injectable()
export class ProcurementService {
  // ── about me ──────────────────────────────────────────────────────────

  /** What this person may do, the rules, and how many things wait for them. */
  async me() {
    const { userId, abilities } = whoAmI();
    const branchId = requireBranchId();
    const settings = await readSettings();

    const count = async (table: any, where: any) => {
      const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(table).where(where);
      return Number(r?.n ?? 0);
    };

    const tasks = {
      my_open_requests: userId
        ? await count(
            purchaseRequests,
            and(
              eq(purchaseRequests.branch_id, branchId),
              eq(purchaseRequests.requested_by, userId),
              inArray(purchaseRequests.status, ["draft", "waiting", "sent_back"]),
            ),
          )
        : 0,
      my_sent_back: userId
        ? await count(
            purchaseRequests,
            and(
              eq(purchaseRequests.branch_id, branchId),
              eq(purchaseRequests.requested_by, userId),
              eq(purchaseRequests.status, "sent_back"),
            ),
          )
        : 0,
      to_approve: abilities.approve
        ? (await count(purchaseRequests, and(eq(purchaseRequests.branch_id, branchId), eq(purchaseRequests.status, "waiting")))) +
          (await count(purchaseOrders, and(eq(purchaseOrders.branch_id, branchId), eq(purchaseOrders.status, "waiting")))) +
          (await count(purchaseReturns, and(eq(purchaseReturns.branch_id, branchId), eq(purchaseReturns.status, "waiting"))))
        : 0,
      to_order: abilities.buy
        ? await count(purchaseRequests, and(eq(purchaseRequests.branch_id, branchId), eq(purchaseRequests.status, "approved")))
        : 0,
      orders_sent_back: abilities.buy
        ? await count(purchaseOrders, and(eq(purchaseOrders.branch_id, branchId), eq(purchaseOrders.status, "sent_back")))
        : 0,
      to_receive: abilities.receive
        ? await count(
            purchaseOrders,
            and(eq(purchaseOrders.branch_id, branchId), inArray(purchaseOrders.status, ["approved", "ordered", "partly_received"])),
          )
        : 0,
    };

    return { abilities, settings, tasks };
  }

  async getSettings() {
    return readSettings();
  }

  async saveSettings(body: any) {
    const t = getTenant();
    if (!(t?.scope === "owner" || t?.scope === "platform" || isAllAccessRole(t?.role))) {
      throw new ForbiddenException("Only the owner can change the buying rules.");
    }
    const raw = body?.approval_limit;
    const limit = raw === null || raw === "" || raw === undefined ? 0 : cleanMoney(raw);
    const s = { approval_limit: limit };
    await writeSettings(s);
    return s;
  }

  // ── pickers ───────────────────────────────────────────────────────────

  /** Store items with how much is left, the warning level and the last price paid. */
  async items() {
    const branchId = requireBranchId();
    const rows = await db
      .select({
        id: inventoryItems.id,
        name: inventoryItems.name,
        unit: inventoryItems.unit,
        base_unit: inventoryItems.base_unit,
        pieces_per_unit: inventoryItems.pieces_per_unit,
        min_quantity: inventoryItems.min_quantity,
        in_stock: sql<number>`coalesce((select sum(s.quantity) from inventory_stock s where s.inventory_item_id = inventory_items.id and s.branch_id = ${branchId}), 0)::float8`,
      })
      .from(inventoryItems)
      .where(eq(inventoryItems.branch_id, branchId))
      .orderBy(asc(inventoryItems.name));

    // Last price paid for each item (latest buy order that was approved or later).
    const last = await db.execute(sql`
      select distinct on (poi.inventory_item_id)
        poi.inventory_item_id as item_id, poi.unit_price::float8 as price, poi.unit as unit,
        po.supplier_id as supplier_id, s.name as supplier_name
      from purchase_order_items poi
      join purchase_orders po on po.id = poi.order_id
      join suppliers s on s.id = po.supplier_id
      where po.branch_id = ${branchId}
        and poi.inventory_item_id is not null
        and po.status not in ('draft', 'cancelled', 'rejected')
      order by poi.inventory_item_id, po.created_at desc
    `);
    const lastBy = new Map<string, any>();
    for (const r of (last as any).rows ?? last) lastBy.set(r.item_id, r);

    return rows.map((r) => {
      const l = lastBy.get(r.id);
      return {
        ...r,
        pieces_per_unit: Math.max(1, Number(r.pieces_per_unit || 1)),
        min_quantity: Number(r.min_quantity || 0),
        in_stock: Number(r.in_stock || 0),
        last_price: l ? Number(l.price) : null,
        last_price_unit: l?.unit ?? null,
        last_supplier: l ? { id: l.supplier_id, name: l.supplier_name } : null,
      };
    });
  }

  async locations() {
    return db
      .select({
        id: stockLocations.id,
        name: stockLocations.name,
        location_type: stockLocations.location_type,
        is_default: stockLocations.is_default,
      })
      .from(stockLocations)
      .where(and(eq(stockLocations.branch_id, requireBranchId()), eq(stockLocations.is_active, true)))
      .orderBy(desc(stockLocations.is_default), asc(stockLocations.display_order), asc(stockLocations.name));
  }

  /** Items below their warning level, with how much to ask for. */
  async lowStock() {
    const items = await this.items();
    return items
      .filter((i) => i.min_quantity > 0 && i.in_stock < i.min_quantity)
      .map((i) => {
        // Enough to reach twice the warning level, in the big unit when there is one.
        const needBase = Math.max(1, i.min_quantity * 2 - i.in_stock);
        const big = i.pieces_per_unit > 1 && i.unit && i.unit !== i.base_unit;
        return {
          inventory_item_id: i.id,
          name: i.name,
          quantity: big ? Math.max(1, Math.ceil(needBase / i.pieces_per_unit)) : needBase,
          unit: big ? i.unit : i.base_unit,
          pieces_per_unit: big ? i.pieces_per_unit : 1,
          in_stock: i.in_stock,
          min_quantity: i.min_quantity,
          base_unit: i.base_unit,
        };
      });
  }

  // ── lines ─────────────────────────────────────────────────────────────

  private async cleanLines(raw: unknown, withPrice: boolean): Promise<LineIn[]> {
    if (!Array.isArray(raw) || raw.length === 0) throw new BadRequestException("Add at least one item.");
    if (raw.length > MAX_LINES) throw new BadRequestException(`Too many items. Up to ${MAX_LINES} at a time.`);
    const known = await itemsById(raw.map((l: any) => String(l?.inventory_item_id ?? "")).filter(Boolean));
    return raw.map((l: any) => {
      const id = l?.inventory_item_id && isUuid(String(l.inventory_item_id)) ? String(l.inventory_item_id) : null;
      const item = id ? known.get(id) : undefined;
      if (id && !item) throw new BadRequestException("One of the items is no longer in the store. Remove it and try again.");
      const name = cleanText(l?.name, 200) ?? item?.name ?? null;
      if (!name) throw new BadRequestException("Every item needs a name.");
      const unit = cleanText(l?.unit, 50) ?? item?.base_unit ?? item?.unit ?? null;
      let pieces = Math.round(Number(l?.pieces_per_unit ?? 1));
      if (!Number.isFinite(pieces) || pieces < 1) pieces = 1;
      // Using the item's big unit: take its size from the store, not the screen.
      if (item && unit && unit === item.unit && unit !== item.base_unit) pieces = Math.max(1, Number(item.pieces_per_unit || 1));
      if (item && unit && unit === item.base_unit) pieces = 1;
      return {
        inventory_item_id: id,
        name,
        quantity: cleanQty(l?.quantity),
        unit,
        pieces_per_unit: pieces,
        note: cleanText(l?.note, 240),
        ...(withPrice ? { unit_price: cleanMoney(l?.unit_price) } : {}),
      };
    });
  }

  // ── requests ──────────────────────────────────────────────────────────

  private async findRequest(client: typeof db | Tx, id: string, lock = false) {
    if (!isUuid(id)) throw new NotFoundException("We couldn't find this request.");
    let q = client
      .select()
      .from(purchaseRequests)
      .where(and(eq(purchaseRequests.id, id), eq(purchaseRequests.branch_id, requireBranchId())))
      .limit(1);
    if (lock) q = (q as any).for("update");
    const [row] = await q;
    if (!row) throw new NotFoundException("We couldn't find this request.");
    return row;
  }

  /** Only the person who asked (or someone who sees all) may look at a request. */
  private assertCanSeeRequest(r: { requested_by: string | null }) {
    const me = whoAmI();
    if (!me.abilities.seeAll && r.requested_by !== me.userId) {
      throw new NotFoundException("We couldn't find this request.");
    }
  }

  async listRequests(q: { scope?: string; status?: string }) {
    const { userId, abilities } = whoAmI();
    const branchId = requireBranchId();
    const mine = q.scope === "mine" || !abilities.seeAll;
    const conds = [eq(purchaseRequests.branch_id, branchId)];
    if (mine) conds.push(eq(purchaseRequests.requested_by, userId ?? "00000000-0000-0000-0000-000000000000"));
    if (q.status && q.status !== "all") {
      const list = q.status.split(",").map((s) => s.trim()).filter(Boolean);
      conds.push(inArray(purchaseRequests.status, list));
    }
    const rows = await db
      .select()
      .from(purchaseRequests)
      .where(and(...conds))
      .orderBy(desc(purchaseRequests.updated_at))
      .limit(300);
    const ids = rows.map((r) => r.id);
    const lines = ids.length
      ? await db
          .select()
          .from(purchaseRequestItems)
          .where(inArray(purchaseRequestItems.request_id, ids))
          .orderBy(asc(purchaseRequestItems.sort_order))
      : [];
    const names = await namesOf(rows.flatMap((r) => [r.requested_by, r.decided_by]));
    const orderIds = rows.map((r) => r.order_id).filter((x): x is string => !!x);
    const orders = orderIds.length
      ? await db.select({ id: purchaseOrders.id, number: purchaseOrders.number }).from(purchaseOrders).where(inArray(purchaseOrders.id, orderIds))
      : [];
    const orderNo = new Map(orders.map((o) => [o.id, o.number]));
    return rows.map((r) => {
      const items = lines.filter((l) => l.request_id === r.id);
      return {
        ...this.requestOut(r, names),
        order_code: r.order_id && orderNo.has(r.order_id) ? docCode("order", orderNo.get(r.order_id)!) : null,
        item_count: items.length,
        items: items.map((l) => this.requestLineOut(l)),
      };
    });
  }

  private requestOut(r: typeof purchaseRequests.$inferSelect, names: Map<string, string>) {
    return {
      id: r.id,
      number: r.number,
      code: docCode("request", r.number),
      status: r.status,
      needed_by: r.needed_by,
      reason: r.reason,
      requested_by: r.requested_by,
      requested_by_name: r.requested_by ? names.get(r.requested_by) ?? null : null,
      decided_by_name: r.decided_by ? names.get(r.decided_by) ?? null : null,
      decided_at: r.decided_at,
      decision_note: r.decision_note,
      rounds: r.rounds,
      sent_at: r.sent_at,
      order_id: r.order_id,
      created_at: r.created_at,
      updated_at: r.updated_at,
    };
  }

  private requestLineOut(l: typeof purchaseRequestItems.$inferSelect) {
    return {
      id: l.id,
      inventory_item_id: l.inventory_item_id,
      name: l.name,
      quantity: toNum(l.quantity),
      unit: l.unit,
      pieces_per_unit: l.pieces_per_unit,
      note: l.note,
    };
  }

  async getRequest(id: string) {
    const r = await this.findRequest(db, id);
    this.assertCanSeeRequest(r);
    const lines = await db
      .select()
      .from(purchaseRequestItems)
      .where(eq(purchaseRequestItems.request_id, id))
      .orderBy(asc(purchaseRequestItems.sort_order));
    const events = await this.eventsOf(id);
    const names = await namesOf([r.requested_by, r.decided_by]);
    let order: { id: string; code: string; status: string } | null = null;
    if (r.order_id) {
      const [o] = await db.select().from(purchaseOrders).where(eq(purchaseOrders.id, r.order_id)).limit(1);
      if (o) order = { id: o.id, code: docCode("order", o.number), status: o.status };
    }
    return { request: { ...this.requestOut(r, names), items: lines.map((l) => this.requestLineOut(l)) }, order, events };
  }

  async eventsOf(docId: string) {
    const rows = await db
      .select()
      .from(purchaseEvents)
      .where(and(eq(purchaseEvents.doc_id, docId), eq(purchaseEvents.branch_id, requireBranchId())))
      .orderBy(asc(purchaseEvents.at));
    const names = await namesOf(rows.map((e) => e.by_user));
    return rows.map((e) => ({
      id: e.id,
      action: e.action,
      note: e.note,
      at: e.at,
      by: e.by_user ? names.get(e.by_user) ?? null : null,
    }));
  }

  private async writeRequestLines(tx: Tx, requestId: string, lines: LineIn[]) {
    await tx.delete(purchaseRequestItems).where(eq(purchaseRequestItems.request_id, requestId));
    await tx.insert(purchaseRequestItems).values(
      lines.map((l, i) => ({
        request_id: requestId,
        inventory_item_id: l.inventory_item_id,
        name: l.name,
        quantity: String(l.quantity),
        unit: l.unit,
        pieces_per_unit: l.pieces_per_unit,
        note: l.note ?? null,
        sort_order: i,
      })),
    );
  }

  /** Mark a request sent. Someone who can approve gets it approved at once. */
  private async sendRequestTx(tx: Tx, r: typeof purchaseRequests.$inferSelect) {
    const { userId, abilities } = whoAmI();
    const now = new Date();
    const again = r.status === "sent_back";
    if (abilities.approve) {
      await tx
        .update(purchaseRequests)
        .set({ status: "approved", sent_at: now, decided_by: userId, decided_at: now, decision_note: null, rounds: r.rounds + 1, updated_at: now })
        .where(eq(purchaseRequests.id, r.id));
      await logEvent(tx, "request", r.id, again ? "sent_again" : "sent");
      await logEvent(tx, "request", r.id, "approved", "Approved when sent.");
      return "approved";
    }
    await tx
      .update(purchaseRequests)
      .set({ status: "waiting", sent_at: now, rounds: r.rounds + 1, updated_at: now })
      .where(eq(purchaseRequests.id, r.id));
    await logEvent(tx, "request", r.id, again ? "sent_again" : "sent");
    return "waiting";
  }

  async createRequest(body: any) {
    const me = need("ask");
    const lines = await this.cleanLines(body?.items, false);
    const neededBy = cleanDay(body?.needed_by, "day you need it");
    const reason = cleanNote(body?.reason, 500);
    const send = body?.send !== false;
    const id = await db.transaction(async (tx) => {
      const number = await nextNumber(tx, purchaseRequests, "request");
      const [r] = await tx
        .insert(purchaseRequests)
        .values({ ...tenantInsert(), number, status: "draft", needed_by: neededBy, reason, requested_by: me.userId })
        .returning();
      await this.writeRequestLines(tx, r.id, lines);
      await logEvent(tx, "request", r.id, "created");
      if (send) await this.sendRequestTx(tx, r);
      return r.id;
    });
    return this.getRequest(id);
  }

  async updateRequest(id: string, body: any) {
    const me = need("ask");
    const lines = body?.items !== undefined ? await this.cleanLines(body.items, false) : null;
    await db.transaction(async (tx) => {
      const r = await this.findRequest(tx, id, true);
      if (r.requested_by !== me.userId && !me.abilities.approve) {
        throw new ForbiddenException("Only the person who asked can change this request.");
      }
      if (!canEditRequest(r.status)) {
        throw new ConflictException("This request can't be changed now. It was already sent or decided.");
      }
      const patch: Partial<typeof purchaseRequests.$inferInsert> = { updated_at: new Date() };
      if (body?.needed_by !== undefined) patch.needed_by = cleanDay(body.needed_by, "day you need it");
      if (body?.reason !== undefined) patch.reason = cleanNote(body.reason, 500);
      await tx.update(purchaseRequests).set(patch).where(eq(purchaseRequests.id, id));
      if (lines) await this.writeRequestLines(tx, id, lines);
      await logEvent(tx, "request", id, "edited", cleanNote(body?.change_note, 500));
      if (body?.send) await this.sendRequestTx(tx, { ...r, ...patch } as typeof r);
    });
    return this.getRequest(id);
  }

  async sendRequest(id: string) {
    const me = need("ask");
    await db.transaction(async (tx) => {
      const r = await this.findRequest(tx, id, true);
      if (r.requested_by !== me.userId && !me.abilities.approve) {
        throw new ForbiddenException("Only the person who asked can send this request.");
      }
      if (!canEditRequest(r.status)) throw new ConflictException("This request was already sent.");
      await this.sendRequestTx(tx, r);
    });
    return this.getRequest(id);
  }

  async decideRequest(id: string, body: any) {
    const me = need("approve");
    const decision = cleanDecision(body?.decision);
    if (!decision) throw new BadRequestException("Choose Approve, Send back or Reject.");
    const note = cleanNote(body?.note, 1000);
    if (decision !== "approve" && !note) {
      throw new BadRequestException(
        decision === "send_back" ? "Write what they should fix." : "Write why you are rejecting it.",
      );
    }
    await db.transaction(async (tx) => {
      const r = await this.findRequest(tx, id, true);
      if (r.status !== "waiting") throw new ConflictException("This request is not waiting for a decision any more.");
      // The approver may also change amounts before approving.
      if (decision === "approve" && body?.items !== undefined) {
        const lines = await this.cleanLines(body.items, false);
        await this.writeRequestLines(tx, id, lines);
      }
      const now = new Date();
      await tx
        .update(purchaseRequests)
        .set({ status: afterDecision(decision), decided_by: me.userId, decided_at: now, decision_note: note, updated_at: now })
        .where(eq(purchaseRequests.id, id));
      await logEvent(tx, "request", id, afterDecision(decision), note);
    });
    return this.getRequest(id);
  }

  async cancelRequest(id: string, body: any) {
    const me = need("ask");
    await db.transaction(async (tx) => {
      const r = await this.findRequest(tx, id, true);
      const mine = r.requested_by === me.userId;
      const open = ["draft", "waiting", "sent_back"].includes(r.status);
      const approvedByStaff = r.status === "approved" && (me.abilities.approve || me.abilities.buy);
      if (!((mine && open) || approvedByStaff || (open && me.abilities.approve))) {
        throw new ConflictException("This request can't be cancelled now.");
      }
      await tx
        .update(purchaseRequests)
        .set({ status: "cancelled", updated_at: new Date() })
        .where(eq(purchaseRequests.id, id));
      await logEvent(tx, "request", id, "cancelled", cleanNote(body?.note, 500));
    });
    return this.getRequest(id);
  }

  // ── buy orders ────────────────────────────────────────────────────────

  private async findOrder(client: typeof db | Tx, id: string, lock = false) {
    if (!isUuid(id)) throw new NotFoundException("We couldn't find this buy order.");
    let q = client
      .select()
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.id, id), eq(purchaseOrders.branch_id, requireBranchId())))
      .limit(1);
    if (lock) q = (q as any).for("update");
    const [row] = await q;
    if (!row) throw new NotFoundException("We couldn't find this buy order.");
    return row;
  }

  private assertCanSeeOrders() {
    const me = whoAmI();
    if (!me.abilities.seeAll) throw new ForbiddenException("You can't see buy orders. Ask your manager.");
    return me;
  }

  private orderOut(o: typeof purchaseOrders.$inferSelect, names: Map<string, string>, supplierName?: string | null) {
    return {
      id: o.id,
      number: o.number,
      code: docCode("order", o.number),
      status: o.status,
      supplier_id: o.supplier_id,
      supplier_name: supplierName ?? null,
      location_id: o.location_id,
      expected_date: o.expected_date,
      note: o.note,
      prices_include_vat: o.prices_include_vat,
      vat_percent: toNum(o.vat_percent),
      subtotal: toNum(o.subtotal),
      vat: toNum(o.vat),
      total: toNum(o.total),
      created_by_name: o.created_by ? names.get(o.created_by) ?? null : null,
      decided_by_name: o.decided_by ? names.get(o.decided_by) ?? null : null,
      decided_at: o.decided_at,
      decision_note: o.decision_note,
      rounds: o.rounds,
      sent_at: o.sent_at,
      ordered_at: o.ordered_at,
      created_at: o.created_at,
      updated_at: o.updated_at,
    };
  }

  private orderLineOut(l: typeof purchaseOrderItems.$inferSelect, vat: { prices_include_vat: boolean; vat_percent: number }) {
    const quantity = toNum(l.quantity);
    const price = toNum(l.unit_price);
    const received = toNum(l.received_qty);
    const rejected = toNum(l.rejected_qty);
    const returned = toNum(l.returned_qty);
    return {
      id: l.id,
      inventory_item_id: l.inventory_item_id,
      name: l.name,
      quantity,
      unit: l.unit,
      pieces_per_unit: l.pieces_per_unit,
      unit_price: price,
      line_total: round2(quantity * price),
      received_qty: received,
      rejected_qty: rejected,
      returned_qty: returned,
      still_to_come: Math.max(0, round3(quantity - received - rejected)),
      can_return: Math.max(0, round3(received - returned)),
      gross_price: round2(grossPrice(price, vat)),
    };
  }

  async listOrders(q: { status?: string; supplier_id?: string }) {
    this.assertCanSeeOrders();
    const conds = [eq(purchaseOrders.branch_id, requireBranchId())];
    if (q.status && q.status !== "all") conds.push(inArray(purchaseOrders.status, q.status.split(",").map((s) => s.trim())));
    if (isUuid(q.supplier_id)) conds.push(eq(purchaseOrders.supplier_id, q.supplier_id));
    const rows = await db
      .select({ o: purchaseOrders, supplier_name: suppliers.name })
      .from(purchaseOrders)
      .leftJoin(suppliers, eq(purchaseOrders.supplier_id, suppliers.id))
      .where(and(...conds))
      .orderBy(desc(purchaseOrders.updated_at))
      .limit(300);
    const ids = rows.map((r) => r.o.id);
    const lines = ids.length ? await db.select().from(purchaseOrderItems).where(inArray(purchaseOrderItems.order_id, ids)) : [];
    const billed = ids.length
      ? await db
          .select({ order_id: purchaseInvoices.order_id, total: sql<number>`sum(${purchaseInvoices.total})::float8` })
          .from(purchaseInvoices)
          .where(and(inArray(purchaseInvoices.order_id, ids), eq(purchaseInvoices.is_void, false)))
          .groupBy(purchaseInvoices.order_id)
      : [];
    const billedBy = new Map(billed.map((b) => [b.order_id, Number(b.total)]));
    const names = await namesOf(rows.flatMap((r) => [r.o.created_by, r.o.decided_by]));
    return rows.map(({ o, supplier_name }) => {
      const vat = { prices_include_vat: o.prices_include_vat, vat_percent: toNum(o.vat_percent) };
      const mine = lines.filter((l) => l.order_id === o.id).map((l) => this.orderLineOut(l, vat));
      const receivedValue = round2(mine.reduce((s, l) => s + l.received_qty * l.gross_price, 0));
      return {
        ...this.orderOut(o, names, supplier_name),
        item_count: mine.length,
        item_names: mine.slice(0, 4).map((l) => l.name),
        received_value: receivedValue,
        billed: billedBy.get(o.id) ?? 0,
      };
    });
  }

  async getOrder(id: string) {
    this.assertCanSeeOrders();
    const o = await this.findOrder(db, id);
    const vat = { prices_include_vat: o.prices_include_vat, vat_percent: toNum(o.vat_percent) };
    const [supplier] = await db.select().from(suppliers).where(eq(suppliers.id, o.supplier_id)).limit(1);
    const lines = await db
      .select()
      .from(purchaseOrderItems)
      .where(eq(purchaseOrderItems.order_id, id))
      .orderBy(asc(purchaseOrderItems.sort_order));
    const items = lines.map((l) => this.orderLineOut(l, vat));

    const receipts = await db
      .select({ r: goodsReceipts, location_name: stockLocations.name })
      .from(goodsReceipts)
      .leftJoin(stockLocations, eq(goodsReceipts.location_id, stockLocations.id))
      .where(eq(goodsReceipts.order_id, id))
      .orderBy(asc(goodsReceipts.received_at));
    const receiptLines = receipts.length
      ? await db.select().from(goodsReceiptItems).where(inArray(goodsReceiptItems.receipt_id, receipts.map((r) => r.r.id)))
      : [];
    const invoices = await db
      .select()
      .from(purchaseInvoices)
      .where(eq(purchaseInvoices.order_id, id))
      .orderBy(asc(purchaseInvoices.created_at));
    const returns = await db
      .select()
      .from(purchaseReturns)
      .where(eq(purchaseReturns.order_id, id))
      .orderBy(asc(purchaseReturns.created_at));
    const requests = await db
      .select({ id: purchaseRequests.id, number: purchaseRequests.number, requested_by: purchaseRequests.requested_by })
      .from(purchaseRequests)
      .where(eq(purchaseRequests.order_id, id));
    const [location] = o.location_id
      ? await db.select({ id: stockLocations.id, name: stockLocations.name }).from(stockLocations).where(eq(stockLocations.id, o.location_id)).limit(1)
      : [];

    const names = await namesOf([
      o.created_by,
      o.decided_by,
      ...receipts.map((r) => r.r.received_by),
      ...requests.map((r) => r.requested_by),
      ...returns.map((r) => r.created_by),
    ]);
    const receivedValue = round2(items.reduce((s, l) => s + l.received_qty * l.gross_price, 0));
    const billed = round2(invoices.filter((i) => !i.is_void).reduce((s, i) => s + toNum(i.total), 0));
    const lineName = new Map(items.map((l) => [l.id, l]));

    return {
      order: { ...this.orderOut(o, names, supplier?.name), location_name: location?.name ?? null },
      supplier: supplier
        ? { id: supplier.id, name: supplier.name, phone: supplier.phone, address: supplier.address, tin: supplier.tin, credit_days: supplier.credit_days }
        : null,
      items,
      requests: requests.map((r) => ({
        id: r.id,
        code: docCode("request", r.number),
        requested_by_name: r.requested_by ? names.get(r.requested_by) ?? null : null,
      })),
      receipts: receipts.map(({ r, location_name }) => ({
        id: r.id,
        code: docCode("receipt", r.number),
        received_at: r.received_at,
        received_by_name: r.received_by ? names.get(r.received_by) ?? null : null,
        location_name,
        note: r.note,
        lines: receiptLines
          .filter((x) => x.receipt_id === r.id)
          .map((x) => ({
            name: lineName.get(x.order_item_id)?.name ?? "",
            unit: lineName.get(x.order_item_id)?.unit ?? null,
            accepted_qty: toNum(x.accepted_qty),
            rejected_qty: toNum(x.rejected_qty),
            reason: x.reason,
          })),
      })),
      invoices: invoices.map((i) => ({
        id: i.id,
        code: docCode("invoice", i.number),
        supplier_invoice_no: i.supplier_invoice_no,
        invoice_date: i.invoice_date,
        due_date: i.due_date,
        total: toNum(i.total),
        expected_total: i.expected_total == null ? null : toNum(i.expected_total),
        is_void: i.is_void,
      })),
      returns: returns.map((r) => ({
        id: r.id,
        code: docCode("return", r.number),
        status: r.status,
        total: toNum(r.total),
        reason: r.reason,
        created_by_name: r.created_by ? names.get(r.created_by) ?? null : null,
        created_at: r.created_at,
      })),
      money: { received_value: receivedValue, billed, not_billed: round2(Math.max(0, receivedValue - billed)) },
      events: await this.eventsOf(id),
    };
  }

  private async writeOrderLines(tx: Tx, orderId: string, lines: LineIn[]) {
    await tx.delete(purchaseOrderItems).where(eq(purchaseOrderItems.order_id, orderId));
    await tx.insert(purchaseOrderItems).values(
      lines.map((l, i) => ({
        order_id: orderId,
        inventory_item_id: l.inventory_item_id,
        name: l.name,
        quantity: String(l.quantity),
        unit: l.unit,
        pieces_per_unit: l.pieces_per_unit,
        unit_price: String(l.unit_price ?? 0),
        sort_order: i,
      })),
    );
  }

  private vatOf(body: any, fallback?: { prices_include_vat: boolean; vat_percent: number }) {
    const vat_percent =
      body?.vat_percent !== undefined ? Math.min(100, Math.max(0, round2(Number(body.vat_percent) || 0))) : fallback?.vat_percent ?? 15;
    const prices_include_vat =
      body?.prices_include_vat !== undefined ? body.prices_include_vat !== false : fallback?.prices_include_vat ?? true;
    return { vat_percent, prices_include_vat };
  }

  private async activeSupplier(client: typeof db | Tx, id: unknown) {
    if (!id || !isUuid(String(id))) throw new BadRequestException("Choose a supplier.");
    const [s] = await client
      .select()
      .from(suppliers)
      .where(and(eq(suppliers.id, String(id)), eq(suppliers.branch_id, requireBranchId())))
      .limit(1);
    if (!s) throw new BadRequestException("Choose a supplier from the list.");
    if (!s.is_active) throw new BadRequestException("This supplier is turned off. Turn them on first, or choose another.");
    return s;
  }

  /** Send for approval (or approve at once when small enough, or the sender can approve). */
  private async submitOrderTx(tx: Tx, o: typeof purchaseOrders.$inferSelect) {
    const { userId, abilities } = whoAmI();
    const settings = await readSettings();
    const now = new Date();
    const again = o.status === "sent_back";
    const total = toNum(o.total);
    if (!orderNeedsApproval(total, settings.approval_limit, abilities.approve)) {
      await tx
        .update(purchaseOrders)
        .set({ status: "approved", sent_at: now, decided_by: userId, decided_at: now, decision_note: null, rounds: o.rounds + 1, updated_at: now })
        .where(eq(purchaseOrders.id, o.id));
      await logEvent(tx, "order", o.id, again ? "sent_again" : "sent");
      await logEvent(
        tx,
        "order",
        o.id,
        "approved",
        abilities.approve ? "Approved when sent." : `Approved by itself: the total is within the limit of ${settings.approval_limit} ETB.`,
      );
      return;
    }
    await tx
      .update(purchaseOrders)
      .set({ status: "waiting", sent_at: now, rounds: o.rounds + 1, updated_at: now })
      .where(eq(purchaseOrders.id, o.id));
    await logEvent(tx, "order", o.id, again ? "sent_again" : "sent");
  }

  async createOrder(body: any) {
    const me = need("buy");
    const lines = await this.cleanLines(body?.items, true);
    const vat = this.vatOf(body);
    const sums = totalsOf(lines.reduce((s, l) => s + l.quantity * (l.unit_price ?? 0), 0), vat);
    const requestIds: string[] = Array.isArray(body?.request_ids) ? body.request_ids.map(String).filter(isUuid).slice(0, 50) : [];
    const id = await db.transaction(async (tx) => {
      const supplier = await this.activeSupplier(tx, body?.supplier_id);
      const location = body?.location_id ? await pickLocation(tx, String(body.location_id)) : null;
      const number = await nextNumber(tx, purchaseOrders, "order");
      const [o] = await tx
        .insert(purchaseOrders)
        .values({
          ...tenantInsert(),
          number,
          supplier_id: supplier.id,
          status: "draft",
          location_id: location?.id ?? null,
          expected_date: cleanDay(body?.expected_date, "day it should come"),
          note: cleanNote(body?.note, 1000),
          prices_include_vat: vat.prices_include_vat,
          vat_percent: String(vat.vat_percent),
          subtotal: String(sums.subtotal),
          vat: String(sums.vat),
          total: String(sums.total),
          created_by: me.userId,
        })
        .returning();
      await this.writeOrderLines(tx, o.id, lines);
      await logEvent(tx, "order", o.id, "created", `Supplier: ${supplier.name}`);

      // Requests this order covers: they become "ordered".
      if (requestIds.length) {
        const reqs = await tx
          .select()
          .from(purchaseRequests)
          .where(and(eq(purchaseRequests.branch_id, requireBranchId()), inArray(purchaseRequests.id, requestIds)))
          .for("update");
        for (const r of reqs) {
          if (r.status !== "approved") {
            throw new ConflictException(`${docCode("request", r.number)} is not approved, so it can't be ordered.`);
          }
          await tx
            .update(purchaseRequests)
            .set({ status: "ordered", order_id: o.id, updated_at: new Date() })
            .where(eq(purchaseRequests.id, r.id));
          await logEvent(tx, "request", r.id, "ordered", `Buy order ${docCode("order", number)} from ${supplier.name}`);
        }
      }
      if (body?.submit !== false) await this.submitOrderTx(tx, o);
      return o.id;
    });
    return this.getOrder(id);
  }

  async updateOrder(id: string, body: any) {
    need("buy");
    const lines = body?.items !== undefined ? await this.cleanLines(body.items, true) : null;
    await db.transaction(async (tx) => {
      const o = await this.findOrder(tx, id, true);
      if (!canEditOrder(o.status)) throw new ConflictException("This buy order can't be changed now.");
      const vat = this.vatOf(body, { prices_include_vat: o.prices_include_vat, vat_percent: toNum(o.vat_percent) });
      const patch: Partial<typeof purchaseOrders.$inferInsert> = {
        updated_at: new Date(),
        prices_include_vat: vat.prices_include_vat,
        vat_percent: String(vat.vat_percent),
      };
      if (body?.supplier_id !== undefined) patch.supplier_id = (await this.activeSupplier(tx, body.supplier_id)).id;
      if (body?.location_id !== undefined) patch.location_id = body.location_id ? (await pickLocation(tx, String(body.location_id))).id : null;
      if (body?.expected_date !== undefined) patch.expected_date = cleanDay(body.expected_date, "day it should come");
      if (body?.note !== undefined) patch.note = cleanNote(body.note, 1000);
      if (lines) await this.writeOrderLines(tx, id, lines);
      const current = lines ?? (await tx.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.order_id, id))).map((l) => ({
        quantity: toNum(l.quantity),
        unit_price: toNum(l.unit_price),
      }));
      const sums = totalsOf(current.reduce((s, l) => s + l.quantity * (l.unit_price ?? 0), 0), vat);
      patch.subtotal = String(sums.subtotal);
      patch.vat = String(sums.vat);
      patch.total = String(sums.total);
      await tx.update(purchaseOrders).set(patch).where(eq(purchaseOrders.id, id));
      await logEvent(tx, "order", id, "edited", cleanNote(body?.change_note, 500));
      if (body?.submit) await this.submitOrderTx(tx, { ...o, ...patch } as typeof o);
    });
    return this.getOrder(id);
  }

  async submitOrder(id: string) {
    need("buy");
    await db.transaction(async (tx) => {
      const o = await this.findOrder(tx, id, true);
      if (!canEditOrder(o.status)) throw new ConflictException("This buy order was already sent.");
      await this.submitOrderTx(tx, o);
    });
    return this.getOrder(id);
  }

  async decideOrder(id: string, body: any) {
    const me = need("approve");
    const decision = cleanDecision(body?.decision);
    if (!decision) throw new BadRequestException("Choose Approve, Send back or Reject.");
    const note = cleanNote(body?.note, 1000);
    if (decision !== "approve" && !note) {
      throw new BadRequestException(decision === "send_back" ? "Write what they should fix." : "Write why you are rejecting it.");
    }
    await db.transaction(async (tx) => {
      const o = await this.findOrder(tx, id, true);
      if (o.status !== "waiting") throw new ConflictException("This buy order is not waiting for a decision any more.");
      const now = new Date();
      await tx
        .update(purchaseOrders)
        .set({ status: afterDecision(decision), decided_by: me.userId, decided_at: now, decision_note: note, updated_at: now })
        .where(eq(purchaseOrders.id, id));
      await logEvent(tx, "order", id, afterDecision(decision), note);
      // A rejected order lets its requests be ordered again later.
      if (decision === "reject") await this.freeRequests(tx, id, "The buy order was rejected.");
    });
    return this.getOrder(id);
  }

  /** Requests on a cancelled / rejected order go back to "approved". */
  private async freeRequests(tx: Tx, orderId: string, why: string) {
    const reqs = await tx.select().from(purchaseRequests).where(eq(purchaseRequests.order_id, orderId));
    for (const r of reqs) {
      await tx
        .update(purchaseRequests)
        .set({ status: "approved", order_id: null, updated_at: new Date() })
        .where(eq(purchaseRequests.id, r.id));
      await logEvent(tx, "request", r.id, "back_to_approved", why);
    }
  }

  /** The order was given to the supplier (phone, Telegram, paper…). */
  async markOrdered(id: string, body: any) {
    need("buy");
    await db.transaction(async (tx) => {
      const o = await this.findOrder(tx, id, true);
      if (o.status !== "approved") throw new ConflictException("Only an approved buy order can be sent to the supplier.");
      const now = new Date();
      await tx.update(purchaseOrders).set({ status: "ordered", ordered_at: now, updated_at: now }).where(eq(purchaseOrders.id, id));
      await logEvent(tx, "order", id, "ordered", cleanNote(body?.note, 500));
    });
    return this.getOrder(id);
  }

  async cancelOrder(id: string, body: any) {
    need("buy");
    await db.transaction(async (tx) => {
      const o = await this.findOrder(tx, id, true);
      if (!["draft", "waiting", "sent_back", "approved", "ordered"].includes(o.status)) {
        throw new ConflictException("Goods already came for this order, so it can't be cancelled. Close it instead.");
      }
      await tx.update(purchaseOrders).set({ status: "cancelled", updated_at: new Date() }).where(eq(purchaseOrders.id, id));
      await logEvent(tx, "order", id, "cancelled", cleanNote(body?.note, 500));
      await this.freeRequests(tx, id, "The buy order was cancelled.");
    });
    return this.getOrder(id);
  }

  /** No more goods will come for this order. */
  async closeOrder(id: string, body: any) {
    const me = whoAmI();
    if (!me.abilities.buy && !me.abilities.receive) need("buy");
    await db.transaction(async (tx) => {
      const o = await this.findOrder(tx, id, true);
      if (o.status !== "partly_received") throw new ConflictException("Only an order where part of the goods came can be closed.");
      await tx.update(purchaseOrders).set({ status: "closed", updated_at: new Date() }).where(eq(purchaseOrders.id, id));
      await logEvent(tx, "order", id, "closed", cleanNote(body?.note, 500) ?? "The rest will not come.");
    });
    return this.getOrder(id);
  }

  // ── goods coming in ───────────────────────────────────────────────────

  async receive(id: string, body: any) {
    const me = need("receive");
    const raw: any[] = Array.isArray(body?.lines) ? body.lines : [];
    if (!raw.length) throw new BadRequestException("Count at least one item.");
    const note = cleanNote(body?.note, 1000);
    await db.transaction(async (tx) => {
      const o = await this.findOrder(tx, id, true);
      if (!canReceive(o.status)) {
        throw new ConflictException(
          o.status === "waiting" || o.status === "draft" || o.status === "sent_back"
            ? "This buy order is not approved yet."
            : "Goods for this order can't be received now.",
        );
      }
      const location = await pickLocation(tx, body?.location_id ? String(body.location_id) : o.location_id);
      const lines = await tx.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.order_id, id)).for("update");
      const byId = new Map(lines.map((l) => [l.id, l]));

      const counted: { line: (typeof lines)[number]; accepted: number; rejected: number; reason: string | null }[] = [];
      for (const r of raw) {
        const line = byId.get(String(r?.order_item_id ?? ""));
        if (!line) throw new BadRequestException("One of the items is not on this buy order.");
        const accepted = round3(Math.max(0, Number(r?.accepted ?? 0)) || 0);
        const rejected = round3(Math.max(0, Number(r?.rejected ?? 0)) || 0);
        if (!accepted && !rejected) continue;
        const left = round3(toNum(line.quantity) - toNum(line.received_qty) - toNum(line.rejected_qty));
        if (round3(accepted + rejected) > left + 0.0005) {
          throw new BadRequestException(`${line.name}: that is more than is still to come (${left} ${line.unit ?? ""}).`.trim());
        }
        const reason = cleanText(r?.reason, 240);
        if (rejected > 0 && !reason) throw new BadRequestException(`${line.name}: write why you didn't take some of it.`);
        counted.push({ line, accepted, rejected, reason });
      }
      if (!counted.length) throw new BadRequestException("Enter how much came in for at least one item.");

      const number = await nextNumber(tx, goodsReceipts, "receipt");
      const [receipt] = await tx
        .insert(goodsReceipts)
        .values({ ...tenantInsert(), number, order_id: id, location_id: location.id, note, received_by: me.userId })
        .returning();
      const code = docCode("receipt", number);
      for (const c of counted) {
        await tx.insert(goodsReceiptItems).values({
          receipt_id: receipt.id,
          order_item_id: c.line.id,
          accepted_qty: String(c.accepted),
          rejected_qty: String(c.rejected),
          reason: c.reason,
        });
        await tx
          .update(purchaseOrderItems)
          .set({
            received_qty: String(round3(toNum(c.line.received_qty) + c.accepted)),
            rejected_qty: String(round3(toNum(c.line.rejected_qty) + c.rejected)),
          })
          .where(eq(purchaseOrderItems.id, c.line.id));
        if (c.line.inventory_item_id && c.accepted > 0) {
          await moveStock(tx, {
            itemId: c.line.inventory_item_id,
            locationId: location.id,
            delta: toBaseUnits(c.accepted, c.line.pieces_per_unit),
            type: "purchase",
            note: `Goods in ${code} (buy order ${docCode("order", o.number)})`,
            meta: { order_id: id, receipt_id: receipt.id },
          });
        }
      }

      const after = await tx.select().from(purchaseOrderItems).where(eq(purchaseOrderItems.order_id, id));
      const status = statusAfterReceiving(
        after.map((l) => ({ quantity: toNum(l.quantity), received: toNum(l.received_qty), rejected: toNum(l.rejected_qty) })),
      );
      await tx
        .update(purchaseOrders)
        .set({ status, ordered_at: o.ordered_at ?? new Date(), updated_at: new Date() })
        .where(eq(purchaseOrders.id, id));
      const summary = counted
        .map((c) => `${c.line.name}: ${c.accepted} took${c.rejected ? `, ${c.rejected} not taken` : ""}`)
        .join("; ");
      await logEvent(tx, "order", id, "received", `${code} into ${location.name}. ${summary}${note ? `. ${note}` : ""}`);
      await logEvent(tx, "receipt", receipt.id, "created", summary);
    });
    return this.getOrder(id);
  }

  /** Orders waiting for goods, for the Goods in screen. */
  async toReceive() {
    need("receive");
    return this.listOrdersForReceiving();
  }

  private async listOrdersForReceiving() {
    const rows = await db
      .select({ o: purchaseOrders, supplier_name: suppliers.name })
      .from(purchaseOrders)
      .leftJoin(suppliers, eq(purchaseOrders.supplier_id, suppliers.id))
      .where(
        and(
          eq(purchaseOrders.branch_id, requireBranchId()),
          inArray(purchaseOrders.status, ["approved", "ordered", "partly_received"]),
        ),
      )
      .orderBy(asc(purchaseOrders.expected_date), asc(purchaseOrders.created_at));
    const ids = rows.map((r) => r.o.id);
    const lines = ids.length
      ? await db.select().from(purchaseOrderItems).where(inArray(purchaseOrderItems.order_id, ids)).orderBy(asc(purchaseOrderItems.sort_order))
      : [];
    const names = new Map<string, string>();
    return rows.map(({ o, supplier_name }) => {
      const vat = { prices_include_vat: o.prices_include_vat, vat_percent: toNum(o.vat_percent) };
      return {
        ...this.orderOut(o, names, supplier_name),
        items: lines.filter((l) => l.order_id === o.id).map((l) => this.orderLineOut(l, vat)),
      };
    });
  }

  // ── waiting for approval (all kinds together) ─────────────────────────

  async approvals() {
    need("approve");
    const branchId = requireBranchId();
    const reqs = await this.listRequests({ scope: "all", status: "waiting" });
    const orders = await this.listOrders({ status: "waiting" });
    const returns = await db
      .select({ r: purchaseReturns, supplier_name: suppliers.name, order_number: purchaseOrders.number })
      .from(purchaseReturns)
      .leftJoin(suppliers, eq(purchaseReturns.supplier_id, suppliers.id))
      .leftJoin(purchaseOrders, eq(purchaseReturns.order_id, purchaseOrders.id))
      .where(and(eq(purchaseReturns.branch_id, branchId), eq(purchaseReturns.status, "waiting")))
      .orderBy(asc(purchaseReturns.created_at));
    const names = await namesOf(returns.map((r) => r.r.created_by));
    return {
      requests: reqs,
      orders,
      returns: returns.map(({ r, supplier_name, order_number }) => ({
        id: r.id,
        code: docCode("return", r.number),
        status: r.status,
        supplier_name,
        order_code: order_number ? docCode("order", order_number) : null,
        order_id: r.order_id,
        total: toNum(r.total),
        reason: r.reason,
        rounds: r.rounds,
        created_by_name: r.created_by ? names.get(r.created_by) ?? null : null,
        created_at: r.created_at,
      })),
    };
  }

  // Used by the money side to keep lists light.
  async supplierOrderCounts() {
    const rows = await db
      .select({ supplier_id: purchaseOrders.supplier_id, n: sql<number>`count(*)::int` })
      .from(purchaseOrders)
      .where(and(eq(purchaseOrders.branch_id, requireBranchId()), ne(purchaseOrders.status, "cancelled")))
      .groupBy(purchaseOrders.supplier_id);
    return new Map(rows.map((r) => [r.supplier_id, Number(r.n)]));
  }
}
