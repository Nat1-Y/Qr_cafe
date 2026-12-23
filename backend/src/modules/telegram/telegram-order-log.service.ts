import { Injectable, Logger } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { DEFAULT_BUSINESS_TIMEZONE } from "../../common/time/branch-timezone";
import { TelegramSender } from "./telegram-sender.service";
import { TelegramLinksService, type LinkRow } from "./telegram-links.service";
import { placeOf, type BranchInfo } from "./telegram-reports.service";
import { orderLogText } from "./telegram-text";
import { dayLabel, localParts } from "./telegram-time";
import type { Lang, OrderLogEntry, OrderLogLine } from "./telegram-types";

// The owner's order record: every order, and every batch of items added to
// one, goes to the owner's own Telegram chat the moment it reaches the server
// (alert "order_log", owner only). The bot never deletes a message, so the
// record stays in Telegram after an order is cancelled, or deleted from the
// app (Settings › Data management, a till's "clear data").
//
// Sent once per chat: "olog:<order>:<chat>" is claimed in telegram_sent only
// after Telegram accepted the message, and "olog:<order>" once every chat has
// it. A send that failed is tried again on the next scheduler tick.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// The scheduler looks back this far for orders a live send missed.
const SWEEP_MS = 20 * 60_000;
// Failed sends kept for another try (memory bound) and how many tries each.
const RETRY_MAX = 500;
const RETRY_TRIES = 5;

const rowsOf = <T>(res: unknown): T[] => ((res as { rows?: T[] })?.rows ?? []) as T[];
const n = (v: unknown) => Number(v ?? 0) || 0;
const personName = (alias: string) =>
  sql.raw(
    `coalesce(nullif(trim(concat_ws(' ', ${alias}.first_name, ${alias}.last_name)), ''), ${alias}.name, ${alias}.username)`,
  );

interface OrderRow {
  id: string;
  business_id: string;
  branch_id: string;
  order_number: number | null;
  table_number: number | null;
  meta: unknown;
  total_amount: unknown;
  notes: string | null;
  source: string | null;
  status: string | null;
  payment_status: string | null;
  created_ms: unknown;
  waiter: string | null;
  branch_name: string;
  timezone: string | null;
}

type Recipient = { link: LinkRow; lang: Lang };
type Job = { kind: "order" | "addition"; id: string; branchId: string; tries: number };

@Injectable()
export class TelegramOrderLog {
  private readonly logger = new Logger(TelegramOrderLog.name);
  /** Orders made before this server started were never ours to send live. */
  private readonly startedAt = Date.now();
  private readonly inFlight = new Set<string>();
  private readonly retry = new Map<string, Job>();

  constructor(
    private readonly sender: TelegramSender,
    private readonly links: TelegramLinksService,
  ) {}

  /** A new order (from the waiter app, the web, a QR guest or a till's sync). */
  logOrder(orderId: string, branchId?: string): Promise<void> {
    return this.run({ kind: "order", id: orderId, branchId: branchId ?? "", tries: 0 });
  }

  /** Items added to an order (one order_item_additions row). */
  logAddition(additionId: string, branchId?: string): Promise<void> {
    return this.run({ kind: "addition", id: additionId, branchId: branchId ?? "", tries: 0 });
  }

  /**
   * Once a minute (TelegramWatcher), per branch: what a live send missed —
   * a failed send, or an order that reached the server while Telegram was
   * slow — and the retries for this branch.
   */
  async sweep(branch: BranchInfo, now = new Date()): Promise<void> {
    if (!(await this.sender.wants("order_log", branch.businessId, branch.id))) {
      for (const [key, job] of this.retry) if (job.branchId === branch.id) this.retry.delete(key);
      return;
    }
    const since = new Date(Math.max(now.getTime() - SWEEP_MS, this.startedAt - 60_000)).toISOString();
    const missedOrders = rowsOf<{ id: string }>(
      await db.execute(sql`
        select o.id from orders o
         where o.branch_id = ${branch.id} and o.created_at >= ${since}
           and not exists (select 1 from telegram_sent s where s.key = 'olog:' || o.id::text)
         order by o.created_at asc limit 100`),
    );
    const missedAdditions = rowsOf<{ id: string }>(
      await db.execute(sql`
        select a.id from order_item_additions a
         where a.branch_id = ${branch.id} and a.added_at >= ${since}
           and not exists (select 1 from telegram_sent s where s.key = 'oadd:' || a.id::text)
         order by a.added_at asc limit 100`),
    );
    const retries = [...this.retry.values()].filter((j) => j.branchId === branch.id);
    for (const j of retries) this.retry.delete(this.keyOf(j));
    const seen = new Set<string>();
    for (const job of [
      ...retries,
      ...missedOrders.map((r) => ({ kind: "order" as const, id: r.id, branchId: branch.id, tries: 0 })),
      ...missedAdditions.map((r) => ({ kind: "addition" as const, id: r.id, branchId: branch.id, tries: 0 })),
    ]) {
      const key = this.keyOf(job);
      if (seen.has(key)) continue;
      seen.add(key);
      await this.run(job);
    }
  }

  // ── sending ──────────────────────────────────────────────────────────────

  private keyOf(job: Pick<Job, "kind" | "id">) {
    return `${job.kind === "order" ? "olog" : "oadd"}:${job.id}`;
  }

  /** One job at a time per order/addition; a failed one waits for the next tick. Never throws. */
  private async run(job: Job): Promise<void> {
    if (!UUID.test(job.id)) return;
    const key = this.keyOf(job);
    if (this.inFlight.has(key)) return;
    this.inFlight.add(key);
    try {
      const done = job.kind === "order" ? await this.sendOrder(job.id) : await this.sendAddition(job.id);
      if (done) {
        this.retry.delete(key);
      } else if (job.branchId && job.tries + 1 < RETRY_TRIES && this.retry.size < RETRY_MAX) {
        this.retry.set(key, { ...job, tries: job.tries + 1 });
      }
    } catch (err) {
      this.logger.warn(`Telegram order record ${key} failed: ${(err as Error)?.message}`);
      if (job.branchId && job.tries + 1 < RETRY_TRIES && this.retry.size < RETRY_MAX) {
        this.retry.set(key, { ...job, tries: job.tries + 1 });
      }
    } finally {
      this.inFlight.delete(key);
    }
  }

  /** True when there is nothing (more) to send for this order. */
  private async sendOrder(orderId: string): Promise<boolean> {
    const key = `olog:${orderId}`;
    if (!(await this.sender.ready())) return true;
    if (await this.links.wasClaimed(key)) return true;
    const row = await this.orderRow(orderId);
    if (!row) return true; // gone before we could read it
    const recipients = await this.recipientsFor(row, new Date(n(row.created_ms)));
    if (!recipients.length) return true;
    const lines = rowsOf<{ name: string; quantity: unknown; amount: unknown; note: string | null }>(
      await db.execute(sql`
        select coalesce(m.name, 'Item') as name, coalesce(oi.quantity, 1) as quantity,
               coalesce(oi.subtotal, coalesce(oi.quantity, 1) * coalesce(oi.unit_price, 0)) as amount, oi.note
          from order_items oi left join menu_items m on m.id = coalesce(oi.menu_item_id, oi.menu_id)
         where oi.order_id = ${orderId}
         order by oi.created_at asc, oi.id asc`),
    ).map((l) => ({ name: String(l.name), quantity: n(l.quantity) || 1, amount: n(l.amount), note: l.note }));
    return this.deliver(key, row, recipients, (lang) => orderLogText(lang, this.entry(lang, row, lines, n(row.created_ms)), false));
  }

  private async sendAddition(additionId: string): Promise<boolean> {
    const key = `oadd:${additionId}`;
    if (!(await this.sender.ready())) return true;
    if (await this.links.wasClaimed(key)) return true;
    const [add] = rowsOf<{ order_id: string; items: unknown; added_ms: unknown; by_name: string | null }>(
      await db.execute(sql`
        select a.order_id, a.items, (extract(epoch from a.added_at) * 1000)::float8 as added_ms, ${personName("u")} as by_name
          from order_item_additions a left join users u on u.id = a.added_by
         where a.id = ${additionId}`),
    );
    if (!add) return true;
    const row = await this.orderRow(add.order_id);
    if (!row) return true;
    const addedAt = n(add.added_ms);
    const recipients = await this.recipientsFor(row, new Date(addedAt));
    if (!recipients.length) return true;
    const items = Array.isArray(add.items) ? (add.items as Array<Record<string, unknown>>) : [];
    const lines: OrderLogLine[] = items.map((it) => {
      const quantity = n(it.quantity) || 1;
      return {
        name: String(it.menu_item_name ?? it.name ?? "Item"),
        quantity,
        amount: it.subtotal != null ? n(it.subtotal) : quantity * n(it.unit_price),
        note: typeof it.note === "string" && it.note ? it.note : null,
      };
    });
    if (!lines.length) return true;
    return this.deliver(key, row, recipients, (lang) =>
      orderLogText(lang, { ...this.entry(lang, row, lines, addedAt), addedBy: add.by_name, note: null }, true),
    );
  }

  /** The owner chats for this order's branch that have the record on. */
  private async recipientsFor(row: OrderRow, happenedAt: Date): Promise<Recipient[]> {
    if (!(await this.links.businessHasLinks(row.business_id))) return [];
    return this.links.recipients(row.business_id, row.branch_id, "order_log", happenedAt);
  }

  /** Send to each chat that doesn't have it yet. True when every chat has it (or is gone). */
  private async deliver(key: string, row: OrderRow, recipients: Recipient[], build: (lang: Lang) => string): Promise<boolean> {
    let all = true;
    for (const r of recipients) {
      const chatKey = `${key}:${r.link.chat_id}`;
      if (await this.links.wasClaimed(chatKey)) continue;
      const res = await this.sender.sendToChat(r.link.chat_id, { html: build(r.lang), silent: true }, r.link.id);
      if (res.ok) await this.links.claim(chatKey, row.business_id, row.branch_id);
      else if (!res.chatGone) all = false; // a gone chat is switched off; nothing to retry
    }
    if (all) await this.links.claim(key, row.business_id, row.branch_id);
    return all;
  }

  private async orderRow(orderId: string): Promise<OrderRow | null> {
    const [row] = rowsOf<OrderRow>(
      await db.execute(sql`
        select o.id, o.business_id, o.branch_id, o.order_number, o.table_number, o.meta, o.total_amount, o.notes,
               o.source, o.status, o.payment_status,
               (extract(epoch from o.created_at) * 1000)::float8 as created_ms,
               ${personName("w")} as waiter, b.name as branch_name, b.timezone
          from orders o
          join branches b on b.id = o.branch_id
          left join users w on w.id = coalesce(o.waiter_id, o.employee_id)
         where o.id = ${orderId}`),
    );
    return row ?? null;
  }

  private entry(lang: Lang, row: OrderRow, lines: OrderLogLine[], atMs: number): OrderLogEntry {
    const tz = row.timezone || DEFAULT_BUSINESS_TIMEZONE;
    const at = new Date(atMs || Date.now());
    const local = localParts(at, tz);
    const hh = String(Math.floor(local.minute / 60)).padStart(2, "0");
    const mm = String(local.minute % 60).padStart(2, "0");
    return {
      branchName: row.branch_name,
      orderNumber: row.order_number,
      place: placeOf(row.table_number, row.meta),
      waiterName: row.waiter,
      when: `${dayLabel(lang, local.date, tz)} · ${hh}:${mm}`,
      lines,
      total: n(row.total_amount),
      note: row.notes,
      fromQr: row.source === "qr",
      cancelled: String(row.status ?? "").toLowerCase() === "cancelled",
      paid: String(row.payment_status ?? "").toLowerCase() === "paid",
    };
  }
}
