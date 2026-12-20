import { Injectable } from "@nestjs/common";
import { eq } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { users } from "../../db/tables/users.table";
import { normalizeRole } from "../../common/permissions/roles";
import { WebPushService, type PhoneAlert } from "./web-push.service";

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
