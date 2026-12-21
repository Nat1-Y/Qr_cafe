import { Injectable } from "@nestjs/common";
import { eq, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { users } from "../../db/tables/users.table";
import { normalizeRole } from "../../common/permissions/roles";
import { WebPushService, type PhoneAlert } from "./web-push.service";
import { activeScreens } from "../screens/screen-store";
import { isHeld, screensFor } from "../screens/screen-rules";

/** Same shape as order/assist.service.ts (kept here so this module doesn't import it). */
export interface AssistPush {
  type: "call_waiter" | "request_bill";
  table_number: number;
  waiter_id: string | null;
}

// A guest tapping "Call waiter" again within this time rings the phones once.
const REPEAT_MS = 60_000;
const ORDER_REPEAT_MS = 60 * 60_000;

/**
 * New QR orders and "Call waiter" / "Ask for the bill" on staff phones: the
 * cashiers of the branch and the table's own waiter, the same people whose
 * screens ring (web/components/staff/QrStaffAlerts.tsx). These are not kept
 * in the bell.
 */
@Injectable()
export class StaffPushService {
  private readonly recent = new Map<string, number>();

  constructor(private readonly phones: WebPushService) {}

  orderCreated(branchId: string, raw: unknown): void {
    const order = raw as { id?: string; source?: string; order_number?: number | null; table_number?: number | null; waiter_id?: string | null } | null;
    if (!order?.id || order.source !== "qr") return;
    const tag = `qr:${order.id}`;
    if (this.repeated(tag, ORDER_REPEAT_MS)) return;
    this.toFloor(branchId, order.waiter_id, {
      kind: "qr_order",
      title: order.order_number != null ? `New QR order #${order.order_number}` : "New QR order",
      body: order.table_number != null ? `Table ${order.table_number}` : null,
      tag,
      keepMinutes: 60,
    });
  }

  assist(branchId: string, req: AssistPush): void {
    const tag = `assist:${branchId}:${req.table_number}:${req.type}`;
    if (this.repeated(tag, REPEAT_MS)) return;
    this.toFloor(branchId, req.waiter_id, {
      kind: "assist",
      title: `Table ${req.table_number} ${req.type === "request_bill" ? "is asking for the bill" : "is calling a waiter"}`,
      tag,
      keepMinutes: 10,
    });
  }

  /**
   * Order tablets: the kitchen/bar people of each tablet that has something
   * to make in this order. Their tablet rings on its own when it is open;
   * this reaches them when the app is closed or the tablet was off.
   */
  toScreens(branchId: string, raw: unknown, addition?: unknown): void {
    const orderId = (raw as { id?: string } | null)?.id;
    if (!orderId) return;
    // Added items: only the tablets that have to make them.
    const added = addition !== undefined;
    const dishes = ((addition as { items?: Array<{ menu_item_id?: string | null }> } | null)?.items ?? [])
      .map((i) => String(i?.menu_item_id ?? ""))
      .filter(Boolean);
    this.phones.run(async () => {
      const res = await db.execute(sql`
        select o.business_id, o.order_number, o.table_number, o.meta,
               array(
                 select coalesce(nullif(btrim(oi.main_category), ''), nullif(btrim(mi.main_category), ''), mi.category, 'other')
                 from order_items oi left join menu_items mi on mi.id = oi.menu_item_id
                 where oi.order_id = o.id
                 ${dishes.length > 0 ? sql`and oi.menu_item_id::text in (${sql.join(dishes.map((d) => sql`${d}`), sql`, `)})` : sql``}
               ) as sections
        from orders o where o.id = ${orderId} and o.branch_id = ${branchId}`);
      const o = ((res as { rows?: any[] }).rows ?? [])[0];
      if (!o || isHeld(o.meta)) return; // a held QR order rings once it is accepted
      const screens = screensFor(await activeScreens(o.business_id, branchId), o.sections ?? []);
      for (const screen of screens) {
        const title =
          o.order_number != null
            ? added
              ? `More items for order #${o.order_number}`
              : `New order #${o.order_number}`
            : added
              ? "More items for an order"
              : "New order";
        const body =
          o.table_number != null
            ? `Table ${o.table_number} · ${screen.name}`
            : o.meta?.no_table === true
              ? `No table · ${screen.name}`
              : `Takeaway · ${screen.name}`;
        this.phones.send(screen.people, { kind: "screen_order", title, body, tag: `screen:${orderId}:${screen.id}`, keepMinutes: 60 });
      }
    });
  }

  /** A kitchen/bar tablet tapped "Ready": the order's waiter, or the cashiers. */
  orderReady(branchId: string, waiterId: string | null, alert: PhoneAlert): void {
    if (waiterId) this.phones.send([waiterId], alert);
    else this.toFloor(branchId, null, alert);
  }

  private toFloor(branchId: string, waiterId: string | null | undefined, alert: PhoneAlert) {
    this.phones.run(async () => {
      const staff = await db
        .select({ id: users.id, role: users.role })
        .from(users)
        .where(eq(users.branch_id, branchId));
      const ids = staff
        .filter((u) => u.id === waiterId || ["cashier", "cafe_cashier"].includes(normalizeRole(u.role)))
        .map((u) => u.id);
      this.phones.send(ids, alert);
    });
  }

  private repeated(key: string, withinMs: number): boolean {
    const now = Date.now();
    for (const [k, until] of this.recent) if (until <= now) this.recent.delete(k);
    if (this.recent.has(key)) return true;
    this.recent.set(key, now + withinMs);
    return false;
  }
}
