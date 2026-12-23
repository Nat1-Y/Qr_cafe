import { Injectable, Logger } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { TelegramSender } from "./telegram-sender.service";
import { TelegramLinksService } from "./telegram-links.service";
import { TelegramOrderLog } from "./telegram-order-log.service";
import { kitchenSections } from "./telegram-alerts";
import { placeOf } from "./telegram-reports.service";
import { assistText, bot, kitchenTicketText, newQrOrderText } from "./telegram-text";
import type { OrderAlert, OrderLine } from "./telegram-types";

/** Same shape as order/assist.service.ts (kept here so this module doesn't import it). */
export interface AssistLike {
  id: string;
  type: "call_waiter" | "request_bill";
  table_number: number;
  waiter_name: string | null;
  order_numbers: number[];
}

type AnyOrder = Record<string, any>;

// A "call waiter" tap repeated within this window is the same request.
const ASSIST_WINDOW_MS = 3 * 60_000;

/**
 * Live alerts, called by the orders gateway the moment something happens:
 * a new QR order (staff group), what to make (kitchen groups), items added,
 * and "Call waiter" / "Ask for the bill". Runs in the background — an order
 * never waits for Telegram, and a Telegram problem never fails an order.
 */
@Injectable()
export class TelegramNotifier {
  private readonly logger = new Logger(TelegramNotifier.name);
  private readonly branchBusiness = new Map<string, string>();

  constructor(
    private readonly sender: TelegramSender,
    private readonly links: TelegramLinksService,
    private readonly orderLog: TelegramOrderLog,
  ) {}

  orderCreated(order: unknown) {
    this.fire("new order", () => this.handleCreated(order as AnyOrder));
  }

  orderUpdated(order: unknown) {
    this.fire("order update", () => this.handleUpdated(order as AnyOrder));
  }

  itemsAdded(payload: { order: unknown; addition: unknown }) {
    this.fire("items added", () => this.handleAdded(payload.order as AnyOrder, payload.addition as AnyOrder));
  }

  assist(branchId: string, request: AssistLike) {
    this.fire("assist", () => this.handleAssist(branchId, request));
  }

  /** New orders that reached the server in a till's sync: the owner's order record. */
  ordersArrived(branchId: string, orderIds: string[]) {
    if (!orderIds.length) return;
    this.fire("order record", async () => {
      for (const id of orderIds) await this.orderLog.logOrder(id, branchId);
    });
  }

  /** Background work; returns the promise so tests can wait for it. */
  private pending = new Set<Promise<unknown>>();
  private fire(what: string, fn: () => Promise<unknown>) {
    const p = fn()
      .catch((err) => this.logger.warn(`Telegram ${what} alert failed: ${(err as Error)?.message}`))
      .finally(() => this.pending.delete(p));
    this.pending.add(p);
  }

  /** Wait for every alert started so far (tests). */
  async settle() {
    while (this.pending.size) await Promise.all([...this.pending]);
  }

  // ── handlers ─────────────────────────────────────────────────────────────

  private async handleCreated(order: AnyOrder) {
    if (!order?.id || !order.business_id || !order.branch_id) return;
    if (!(await this.links.businessHasLinks(order.business_id))) return;

    if (order.source === "qr") {
      const alert = await this.orderAlert(order, order.items ?? []);
      await this.sender.broadcast(
        "new_qr_order",
        { businessId: order.business_id, branchId: order.branch_id, key: `qr:${order.id}` },
        (lang) => ({ html: newQrOrderText(lang, alert) }),
      );
    }
    if (!meta(order).awaiting_accept) await this.kitchenTicket(order, order.items ?? [], `kt:${order.id}`, false);
    // Last, so the alerts above never wait for it.
    await this.orderLog.logOrder(String(order.id), String(order.branch_id));
  }

  /** A QR order a cashier had to accept first goes to the kitchen once accepted. */
  private async handleUpdated(order: AnyOrder) {
    const m = meta(order);
    if (!m.accepted_at || m.awaiting_accept || order.status !== "pending") return;
    if (!order.business_id || !(await this.links.businessHasLinks(order.business_id))) return;
    const created = new Date(order.created_at ?? 0).getTime();
    if (Date.now() - created > 2 * 3600_000) return;
    await this.kitchenTicket(order, order.items ?? [], `kt:${order.id}`, false);
  }

  private async handleAdded(order: AnyOrder, addition: AnyOrder) {
    if (!order?.business_id || !addition?.id) return;
    if (!(await this.links.businessHasLinks(order.business_id))) return;
    const items = Array.isArray(addition.items) ? addition.items : [];
    await this.kitchenTicket(order, items, `ka:${addition.id}`, true);
    await this.orderLog.logAddition(String(addition.id), order.branch_id ? String(order.branch_id) : undefined);
  }

  private async handleAssist(branchId: string, req: AssistLike) {
    const businessId = await this.businessOf(branchId);
    if (!businessId || !(await this.links.businessHasLinks(businessId))) return;
    const bucket = Math.floor(Date.now() / ASSIST_WINDOW_MS);
    await this.sender.broadcast(
      "assist",
      { businessId, branchId, key: `assist:${branchId}:${req.table_number}:${req.type}:${bucket}` },
      (lang) => ({
        html: assistText(lang, {
          type: req.type,
          place: { table: req.table_number, noTable: false },
          waiterName: req.waiter_name,
          orderNumbers: req.order_numbers ?? [],
        }),
        buttons: [[{ text: bot(lang).imGoing, callback_data: `as:${req.id}` }]],
      }),
    );
  }

  // ── helpers ──────────────────────────────────────────────────────────────

  /** Send each kitchen group the lines for its sections (all, if it picked none). */
  private async kitchenTicket(order: AnyOrder, items: AnyOrder[], key: string, added: boolean) {
    const lines = items.map((it) => ({
      name: String(it.name ?? it.menu_item_name ?? "Item"),
      quantity: Number(it.quantity) || 1,
      note: (it.note ?? it.notes ?? null) as string | null,
      section: String(it.main_category ?? "").toLowerCase(),
    }));
    if (!lines.length) return;
    const base = await this.orderAlert(order, []);
    await this.sender.broadcast(
      "kitchen_tickets",
      { businessId: order.business_id, branchId: order.branch_id, key },
      (lang, link) => {
        const sections = kitchenSections(link.alerts as Record<string, unknown>).map((s) => s.toLowerCase());
        const mine = sections.length ? lines.filter((l) => sections.includes(l.section)) : lines;
        if (!mine.length) return null;
        return { html: kitchenTicketText(lang, { ...base, lines: mine, note: added ? null : base.note }, added) };
      },
    );
  }

  private async orderAlert(order: AnyOrder, items: AnyOrder[]): Promise<OrderAlert> {
    const lines: OrderLine[] = items.map((it) => ({
      name: String(it.name ?? it.menu_item_name ?? "Item"),
      quantity: Number(it.quantity) || 1,
      note: (it.note ?? null) as string | null,
    }));
    return {
      orderNumber: order.order_number ?? null,
      place: placeOf(order.table_number, order.meta),
      total: Number(order.total_amount) || 0,
      lines,
      waiterName: (order.waiter_name ?? order.employee_name ?? null) as string | null,
      paidOnline: await this.paidWith(order),
      note: (order.notes ?? null) as string | null,
    };
  }

  /** How a QR guest paid: the checkout marks the order (its payment is saved just after). */
  private async paidWith(order: AnyOrder): Promise<string | null> {
    if (order.source !== "qr") return null;
    const m = meta(order);
    if (m.paid_online === true) return String(m.payment_provider ?? "online");
    if (order.payment_status !== "paid") return null;
    const orderId = String(order.id);
    const res = await db.execute(sql`
      select coalesce(nullif(payment_method, ''), method) as method from payments
       where order_id = ${orderId} and coalesce(status, '') <> 'cancelled'
       order by created_at asc limit 1`);
    const row = (res as unknown as { rows?: Array<{ method: string | null }> }).rows?.[0];
    return row?.method ?? "online";
  }

  private async businessOf(branchId: string): Promise<string | null> {
    const cached = this.branchBusiness.get(branchId);
    if (cached) return cached;
    const res = await db.execute(sql`select business_id from branches where id = ${branchId}`);
    const id = (res as unknown as { rows?: Array<{ business_id: string }> }).rows?.[0]?.business_id ?? null;
    if (id) this.branchBusiness.set(branchId, id);
    return id;
  }
}

function meta(order: AnyOrder): Record<string, unknown> {
  const m = order?.meta;
  if (typeof m === "string") {
    try {
      return JSON.parse(m) ?? {};
    } catch {
      return {};
    }
  }
  return (m ?? {}) as Record<string, unknown>;
}
