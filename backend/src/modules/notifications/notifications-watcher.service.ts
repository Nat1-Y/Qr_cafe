import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { and, eq, gte, inArray, isNull, like, ne, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  businesses,
  debtEntries,
  debtPeople,
  housekeepingDone,
  housekeepingJobs,
  paymentIntents,
  purchaseEvents,
  purchaseOrders,
  purchaseRequests,
  purchaseReturns,
  staff_penalties,
  suppliers,
  systemSettings,
  transferReceipts,
  users,
} from "../../db/tables";
import { runWithTenant } from "../../common/tenant/tenant-context";
import { formatETB, humanize } from "../../common/format/labels";
import { abilitiesFor } from "../procurement/procurement-roles";
import { docCode } from "../procurement/procurement-math";
import { ExpenseProfitService } from "../expenses/expense-profit.service";
import { TelegramSender } from "../telegram/telegram-sender.service";
import { TelegramLinksService } from "../telegram/telegram-links.service";
import { TelegramReportsService, type BranchInfo } from "../telegram/telegram-reports.service";
import { minutesOf, parseBranchSettings, type TelegramBranchSettings } from "../telegram/telegram-alerts";
import { addDays, dayLabel, dayRange, localParts, mondayOf, type LocalParts } from "../telegram/telegram-time";
import {
  buyingDecidedText,
  buyingLateText,
  buyingWaitingText,
  debtsText,
  housekeepingText,
  profitText,
  transferProblemText,
} from "../telegram/telegram-text";
import { NotificationsService, personName, type StaffMember } from "./notifications.service";

const DEFAULT_TICK_MS = 30_000;
// Events older than this are never alerted (after a long server stop, say).
const LOOKBACK_MS = 3 * 3600_000;
// A scheduled check is still done this long after its time (server was down).
const GRACE_MIN = 180;
// Goods ordered with no expected day count as late after this many days.
const ORDER_LATE_DAYS = 3;
// Same as the Debts page: owing this long is "late".
export const DEBT_LATE_DAYS = 30;
// A guest's transfer check failed this many times: tell the staff.
const TRANSFER_FAILED_TRIES = 2;
const TRANSFER_RECENT_MS = 30 * 60_000;

const DAY_MS = 86_400_000;
const money = (n: number) => formatETB(n);

type Doc = "request" | "order" | "return";
type Decision = "approved" | "sent_back" | "rejected";
const DECISIONS = new Set<string>(["approved", "sent_back", "rejected"]);

/** Who does which job, from their role. */
const can = {
  approve: (p: StaffMember) => abilitiesFor(p.role, p.isOwner).approve,
  buy: (p: StaffMember) => abilitiesFor(p.role, p.isOwner).buy,
  receive: (p: StaffMember) => abilitiesFor(p.role, p.isOwner).receive,
  manager: (p: StaffMember) => p.isOwner || p.role === "admin" || p.role === "fb_manager",
  cleaner: (p: StaffMember) => p.role === "housekeeping" || p.role === "supervisor",
  cashier: (p: StaffMember) => p.role === "cashier" || p.role === "cafe_cashier" || p.role === "admin",
};

function ids(people: StaffMember[], pick: (p: StaffMember) => boolean, except: Array<string | null | undefined> = []) {
  const skip = new Set(except.filter(Boolean));
  return people.filter((p) => pick(p) && !skip.has(p.id)).map((p) => p.id);
}

/**
 * The in-app alerts (and their Telegram twins) for parts of the system that
 * have no live event of their own: Buying, the cleaning list, guests' transfer
 * payments, daily profit, debts and staff fines. Every few seconds it reads
 * what changed; each alert has a key, so nobody gets the same one twice.
 *
 * NOTIFY_TICK_MS changes how often (0 switches it off — tests call runOnce).
 */
@Injectable()
export class NotificationsWatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsWatcher.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastCleanup = 0;
  /** Events and fines already handled by this server (saves work; the keys still stop repeats). */
  private handled = new Set<string>();

  constructor(
    private readonly notes: NotificationsService,
    private readonly sender: TelegramSender,
    private readonly links: TelegramLinksService,
    private readonly reports: TelegramReportsService,
    private readonly profit: ExpenseProfitService,
  ) {}

  onApplicationBootstrap() {
    const raw = process.env.NOTIFY_TICK_MS;
    const every = raw === undefined || raw === "" ? DEFAULT_TICK_MS : Number(raw);
    if (!Number.isFinite(every) || every <= 0 || process.env.JEST_WORKER_ID) return;
    this.timer = setInterval(() => void this.runOnce(), Math.max(every, 5_000));
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One pass over every branch. Never overlaps itself; never throws. */
  async runOnce(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const biz = await db
        .select({ id: businesses.id })
        .from(businesses)
        .where(and(eq(businesses.is_active, true), isNull(businesses.deleted_at)));
      for (const b of biz) {
        for (const branch of await this.reports.businessBranches(b.id)) {
          try {
            await this.checkBranch(branch, now);
          } catch (err) {
            this.logger.warn(`Alerts for branch ${branch.id} failed: ${(err as Error)?.message}`);
          }
        }
      }
      if (now.getTime() - this.lastCleanup > 3600_000) {
        this.lastCleanup = now.getTime();
        await this.notes.cleanup();
      }
    } catch (err) {
      this.logger.warn(`Alert checks failed: ${(err as Error)?.message}`);
    } finally {
      this.running = false;
    }
  }

  async settings(branchId: string): Promise<TelegramBranchSettings> {
    const rows = await db
      .select({ key: systemSettings.key, value: systemSettings.value })
      .from(systemSettings)
      .where(and(eq(systemSettings.branch_id, branchId), like(systemSettings.key, "telegram_%")));
    return parseBranchSettings(rows);
  }

  private async checkBranch(branch: BranchInfo, now: Date) {
    const s = await this.settings(branch.id);
    const local = localParts(now, branch.timeZone);
    const since = new Date(now.getTime() - LOOKBACK_MS);
    const staff = await this.notes.staffOf(branch.businessId, branch.id);

    await this.buying(branch, staff, since);
    await this.lateGoods(branch, staff, local);
    await this.transfers(branch, staff, now);
    await this.fines(branch, since);
    if (atTime(local, s.housekeepingTime)) await this.housekeeping(branch, staff, local);
    if (atTime(local, s.reportTime)) await this.dailyProfit(branch, staff, s, local);
    if (atTime(local, s.openFrom)) await this.debts(branch, staff, s, local);
  }

  private base(branch: BranchInfo) {
    return { businessId: branch.businessId, branchId: branch.id };
  }

  // ── Buying ───────────────────────────────────────────────────────────────

  /** Each step someone took in Buying: tell the next person. */
  private async buying(branch: BranchInfo, staff: StaffMember[], since: Date) {
    const events = await db
      .select()
      .from(purchaseEvents)
      .where(
        and(
          eq(purchaseEvents.branch_id, branch.id),
          gte(purchaseEvents.at, since),
          inArray(purchaseEvents.doc_type, ["request", "order", "return"]),
          inArray(purchaseEvents.action, ["sent", "sent_again", "approved", "sent_back", "rejected", "ordered"]),
        ),
      )
      .orderBy(purchaseEvents.at);
    if (!events.length) return;
    const nameOf = new Map(staff.map((p) => [p.id, p.name]));
    for (const e of events) {
      if (this.handled.has(e.id)) continue;
      await this.buyingEvent(branch, staff, nameOf, e);
      this.remember(e.id);
    }
  }

  private async buyingEvent(
    branch: BranchInfo,
    staff: StaffMember[],
    nameOf: Map<string, string>,
    e: typeof purchaseEvents.$inferSelect,
  ) {
    {
      const doc = await this.docOf(e.doc_type as Doc, e.doc_id);
      if (!doc) return;
      const by = e.by_user ? nameOf.get(e.by_user) ?? (await this.userName(e.by_user)) : null;
      const key = `pe:${e.id}`;
      const what = { request: "Buying request", order: "Buy order", return: "Return" }[doc.type];

      if ((e.action === "sent" || e.action === "sent_again") && doc.status === "waiting") {
        const again = e.action === "sent_again";
        await this.notes.push(ids(staff, can.approve, [e.by_user]), {
          ...this.base(branch),
          kind: "buying",
          title: `${what} ${doc.code} waits for your OK`,
          body: `${by ?? "Someone"} ${again ? "fixed it and sent it again" : "sent it"}.${doc.detail ? ` ${doc.detail}.` : ""} Approve, send back or reject.`,
          link: doc.link,
          key,
        });
        await this.sender.broadcast("buying", { ...this.base(branch), key: `tg:${key}`, happenedAt: e.at }, (lang) => ({
          html: buyingWaitingText(lang, { branchName: branch.name, what: doc.type, code: doc.code, by, detail: doc.detail }),
        }));
        return;
      }

      if (DECISIONS.has(e.action)) {
        const decision = e.action as Decision;
        const autoApproved = decision === "approved" && e.note === "Approved when sent.";
        const owner = doc.ownerId;
        if (owner && owner !== e.by_user && !autoApproved) {
          const word = { approved: "was approved", sent_back: "was sent back to you", rejected: "was rejected" }[decision];
          const noteLabel = decision === "sent_back" ? "Fix this" : "Why";
          await this.notes.push([owner], {
            ...this.base(branch),
            kind: "buying",
            title: `Your ${what.toLowerCase()} ${doc.code} ${word}`,
            body: [by ? `By ${by}.` : "", e.note ? `${noteLabel}: ${e.note}` : ""].filter(Boolean).join(" ") || null,
            link: doc.link,
            key,
          });
          await this.sender.sendToUser("buying", { ...this.base(branch), userId: owner, key: `tg:${key}` }, (lang) => ({
            html: buyingDecidedText(lang, { code: doc.code, decision, by, note: e.note }),
          }));
        }
        // An approved request is ready to buy.
        if (decision === "approved" && doc.type === "request") {
          await this.notes.push(ids(staff, can.buy, [e.by_user, owner]), {
            ...this.base(branch),
            kind: "buying",
            title: `${doc.code} is approved. You can buy it now`,
            body: doc.detail ? `${doc.detail}.` : null,
            link: doc.link,
            key: `${key}:buy`,
          });
        }
        return;
      }

      if (e.action === "ordered" && doc.type === "order") {
        await this.notes.push(ids(staff, can.receive, [e.by_user]), {
          ...this.base(branch),
          kind: "buying",
          title: `Goods are coming: ${doc.code}`,
          body: `${doc.detail ?? "A buy order"} was ordered. Count the goods when they come.`,
          link: "/dashboard/buying/receive",
          key,
        });
      }
    }
  }

  private remember(id: string) {
    if (this.handled.size > 20_000) this.handled.clear();
    this.handled.add(id);
  }

  /** The document an event is about, with what the alert needs. */
  private async docOf(type: Doc, id: string) {
    if (type === "request") {
      const [r] = await db
        .select({ number: purchaseRequests.number, status: purchaseRequests.status, owner: purchaseRequests.requested_by, reason: purchaseRequests.reason })
        .from(purchaseRequests)
        .where(eq(purchaseRequests.id, id))
        .limit(1);
      if (!r) return null;
      return {
        type,
        code: docCode("request", r.number),
        status: r.status,
        ownerId: r.owner,
        detail: r.reason ? `“${r.reason.slice(0, 120)}”` : null,
        link: `/dashboard/buying/requests/${id}`,
      };
    }
    if (type === "order") {
      const [o] = await db
        .select({ number: purchaseOrders.number, status: purchaseOrders.status, owner: purchaseOrders.created_by, supplier: suppliers.name })
        .from(purchaseOrders)
        .leftJoin(suppliers, eq(suppliers.id, purchaseOrders.supplier_id))
        .where(eq(purchaseOrders.id, id))
        .limit(1);
      if (!o) return null;
      return {
        type,
        code: docCode("order", o.number),
        status: o.status,
        ownerId: o.owner,
        detail: o.supplier ? `From ${o.supplier}` : null,
        link: `/dashboard/buying/orders/${id}`,
      };
    }
    const [r] = await db
      .select({ number: purchaseReturns.number, status: purchaseReturns.status, owner: purchaseReturns.created_by, supplier: suppliers.name })
      .from(purchaseReturns)
      .leftJoin(suppliers, eq(suppliers.id, purchaseReturns.supplier_id))
      .where(eq(purchaseReturns.id, id))
      .limit(1);
    if (!r) return null;
    return {
      type,
      code: docCode("return", r.number),
      status: r.status,
      ownerId: r.owner,
      detail: r.supplier ? `To ${r.supplier}` : null,
      link: "/dashboard/buying/returns",
    };
  }

  private async userName(id: string): Promise<string | null> {
    const [u] = await db
      .select({ first_name: users.first_name, last_name: users.last_name, name: users.name, username: users.username })
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return u ? personName(u) : null;
  }

  /** Buy orders sent to a supplier whose goods have not come in time. */
  private async lateGoods(branch: BranchInfo, staff: StaffMember[], local: LocalParts) {
    const rows = await db
      .select({
        id: purchaseOrders.id,
        number: purchaseOrders.number,
        owner: purchaseOrders.created_by,
        expected: purchaseOrders.expected_date,
        ordered_at: purchaseOrders.ordered_at,
        supplier: suppliers.name,
      })
      .from(purchaseOrders)
      .leftJoin(suppliers, eq(suppliers.id, purchaseOrders.supplier_id))
      .where(and(eq(purchaseOrders.branch_id, branch.id), inArray(purchaseOrders.status, ["ordered", "partly_received"])));
    const late: Array<{ id: string; code: string; supplier: string; days: number; owner: string | null; due: string }> = [];
    for (const o of rows) {
      const due = o.expected
        ? String(o.expected).slice(0, 10)
        : o.ordered_at
          ? addDays(localParts(o.ordered_at, branch.timeZone).date, ORDER_LATE_DAYS)
          : null;
      if (!due || due >= local.date) continue;
      const days = Math.round((Date.parse(local.date) - Date.parse(due)) / DAY_MS);
      late.push({ id: o.id, code: docCode("order", o.number), supplier: o.supplier ?? "the supplier", days, owner: o.owner, due });
    }
    for (const o of late) {
      await this.notes.push([...ids(staff, can.buy), o.owner], {
        ...this.base(branch),
        kind: "buying",
        title: `Goods are late: ${o.code}`,
        body: `The goods from ${o.supplier} should have come ${o.days === 1 ? "1 day" : `${o.days} days`} ago. Call the supplier, or count the goods if they came.`,
        link: `/dashboard/buying/orders/${o.id}`,
        key: `polate:${o.id}:${o.due}`,
      });
    }
    // Telegram: one message a day with the late ones not reported yet.
    const fresh: typeof late = [];
    for (const o of late) if (!(await this.links.wasClaimed(`tg:polate:${o.id}:${o.due}`))) fresh.push(o);
    if (!fresh.length) return;
    const sent = await this.sender.broadcast("buying", { ...this.base(branch), key: `tg:polatebatch:${branch.id}:${local.date}` }, (lang) => ({
      html: buyingLateText(lang, branch.name, fresh),
    }));
    if (sent > 0) for (const o of fresh) await this.links.claim(`tg:polate:${o.id}:${o.due}`, branch.businessId, branch.id);
  }

  // ── Guests' transfer payments ────────────────────────────────────────────

  /** A guest tried to pay by transfer and the check kept failing. */
  private async transfers(branch: BranchInfo, staff: StaffMember[], now: Date) {
    const rows = await db
      .select({
        id: transferReceipts.id,
        method: transferReceipts.method,
        attempts: transferReceipts.attempts,
        amount_cents: paymentIntents.amount_cents,
        checkout: paymentIntents.checkout,
        intent_status: paymentIntents.status,
      })
      .from(transferReceipts)
      .innerJoin(paymentIntents, eq(paymentIntents.id, transferReceipts.intent_id))
      .where(
        and(
          eq(transferReceipts.branch_id, branch.id),
          ne(transferReceipts.status, "verified"),
          gte(transferReceipts.updated_at, new Date(now.getTime() - TRANSFER_RECENT_MS)),
          sql`jsonb_array_length(coalesce(${transferReceipts.attempts}, '[]'::jsonb)) >= ${TRANSFER_FAILED_TRIES}`,
        ),
      );
    for (const r of rows) {
      if (r.intent_status === "succeeded") continue;
      const tries = Array.isArray(r.attempts) ? r.attempts.length : 0;
      const last = Array.isArray(r.attempts) ? (r.attempts[r.attempts.length - 1] as { reason?: unknown } | undefined) : undefined;
      const reason = typeof last?.reason === "string" ? last.reason : null;
      const checkout = (r.checkout ?? {}) as { table_number?: unknown; waiter_id?: unknown };
      const table = typeof checkout.table_number === "number" ? checkout.table_number : null;
      const waiter = typeof checkout.waiter_id === "string" ? checkout.waiter_id : null;
      const amount = (r.amount_cents ?? 0) / 100;
      const how = ({ cbe: "CBE", telebirr: "telebirr", boa: "Bank of Abyssinia", awash: "Awash Bank", dashen: "Dashen Bank" } as Record<string, string>)[r.method ?? ""] ?? "transfer";
      const where = table != null ? `Table ${table}` : "A guest";
      await this.notes.push([...ids(staff, can.cashier), waiter], {
        ...this.base(branch),
        kind: "transfer",
        title: `${where} can't finish paying by ${how}`,
        body: `They tried ${tries} times to pay ${money(amount)}. We could not check it.${reason ? ` Why: ${reason}` : ""} Please go and help them.`,
        link: null,
        key: `xfer:${r.id}`,
        keepMinutes: 30,
      });
      await this.sender.broadcast("transfer_check", { ...this.base(branch), key: `tg:xfer:${r.id}` }, (lang) => ({
        html: transferProblemText(lang, {
          branchName: branch.name,
          place: table != null ? { table, noTable: false } : null,
          method: r.method,
          amount,
          reason,
          tries,
        }),
      }));
    }
  }

  // ── Staff fines ──────────────────────────────────────────────────────────

  /** Tell a staff member about a warning or fine written for them. */
  private async fines(branch: BranchInfo, since: Date) {
    const rows = await db
      .select()
      .from(staff_penalties)
      .where(and(eq(staff_penalties.branch_id, branch.id), isNull(staff_penalties.deleted_at), gte(staff_penalties.created_at, since)));
    for (const p of rows) {
      const amount = Number(p.amount ?? 0) + Number(p.amount_cents ?? 0) / 100;
      const what = humanize(p.severity);
      await this.notes.push([p.employee_id], {
        ...this.base(branch),
        kind: "fine",
        title: `You got a ${what.toLowerCase()}`,
        body: [p.reason, amount > 0 ? `Amount: ${money(amount)}.` : "", p.recorded_by_name ? `Written by ${p.recorded_by_name}.` : ""]
          .filter(Boolean)
          .join(" "),
        link: null,
        key: `fine:${p.id}`,
      });
    }
  }

  // ── Cleaning list ────────────────────────────────────────────────────────

  /** At the check time: jobs nobody marked as done today (and this week, on Sunday). */
  private async housekeeping(branch: BranchInfo, staff: StaffMember[], local: LocalParts) {
    const key = `hk:${branch.id}:${local.date}`;
    if (await this.links.wasClaimed(`n:${key}`)) return;
    const jobs = await db
      .select({ id: housekeepingJobs.id, name: housekeepingJobs.name, place: housekeepingJobs.place, how: housekeepingJobs.how_often })
      .from(housekeepingJobs)
      .where(and(eq(housekeepingJobs.branch_id, branch.id), isNull(housekeepingJobs.removed_at)))
      .orderBy(housekeepingJobs.sort_order);
    if (!jobs.length) return;
    const today = dayRange(local.date, local.date, branch.timeZone).from;
    const week = dayRange(mondayOf(local.date), mondayOf(local.date), branch.timeZone).from;
    const done = await db
      .select({ job: housekeepingDone.job_id, at: housekeepingDone.done_at })
      .from(housekeepingDone)
      .where(and(eq(housekeepingDone.branch_id, branch.id), gte(housekeepingDone.done_at, week)));
    const doneSince = (jobId: string, from: Date) => done.some((d) => d.job === jobId && d.at.getTime() >= from.getTime());
    const dayMissed = jobs.filter((j) => j.how !== "week" && !doneSince(j.id, today));
    const weekMissed = local.weekday === 7 ? jobs.filter((j) => j.how === "week" && !doneSince(j.id, week)) : [];
    await this.links.claim(`n:${key}`, branch.businessId, branch.id);
    if (!dayMissed.length && !weekMissed.length) return;

    const all = [...dayMissed, ...weekMissed];
    const count = all.length;
    await this.notes.push(ids(staff, (p) => can.manager(p) || can.cleaner(p)), {
      ...this.base(branch),
      kind: "housekeeping",
      title: count === 1 ? "1 cleaning job is not done" : `${count} cleaning jobs are not done`,
      body: all
        .slice(0, 8)
        .map((j) => j.name)
        .join(", ") + (count > 8 ? ` and ${count - 8} more` : "") + ". Tap Done when they are finished.",
      link: "/dashboard/housekeeping",
      key,
    });
    await this.sender.broadcast("housekeeping", { ...this.base(branch), key: `tg:${key}` }, (lang) => ({
      html: housekeepingText(lang, branch.name, dayMissed, weekMissed),
    }));
  }

  // ── Profit ───────────────────────────────────────────────────────────────

  /** At report time: today's profit for the owner. In the app only when it is low. */
  private async dailyProfit(branch: BranchInfo, staff: StaffMember[], s: TelegramBranchSettings, local: LocalParts) {
    // A report time before opening is the end of the day before.
    const day = minutesOf(s.reportTime) < minutesOf(s.openFrom) ? addDays(local.date, -1) : local.date;
    const key = `profit:${branch.id}:${day}`;
    if (await this.links.wasClaimed(`n:${key}`)) return;
    const result = await runWithTenant(
      { businessId: branch.businessId, branchId: branch.id, scope: "branch", role: "owner", userId: null, signedIn: false },
      () => this.profit.profit(day, day),
    );
    await this.links.claim(`n:${key}`, branch.businessId, branch.id);
    const d = result.days[0];
    if (!d || d.sales <= 0) return;
    const costs = d.percent_costs + d.written_expenses;
    const margin = d.sales > 0 ? (d.profit / d.sales) * 100 : 0;
    const low = d.profit < 0 || margin < s.profitMinMargin;
    if (low) {
      await this.notes.push(ids(staff, (p) => p.isOwner), {
        ...this.base(branch),
        kind: "profit",
        title: d.profit < 0 ? `Today is a loss: ${money(d.profit)}` : `Profit is low today: ${Math.round(margin)}%`,
        body: `Total sales ${money(d.sales)}, expenses ${money(costs)}, profit ${money(d.profit)}. Your target is ${s.profitMinMargin}%.`,
        link: "/dashboard/expenses/profit",
        key,
      });
    }
    await this.sender.broadcast("profit", { ...this.base(branch), key: `tg:${key}` }, (lang) => ({
      html: profitText(lang, {
        branchName: branch.name,
        when: dayLabel(lang, day, branch.timeZone),
        sales: d.sales,
        costs,
        profit: d.profit,
        margin,
        low,
        target: s.profitMinMargin,
      }),
      silent: !low,
    }));
  }

  // ── Debts ────────────────────────────────────────────────────────────────

  /** Once a day: people owing for 30 days or more, or more than the limit. Each is told once. */
  private async debts(branch: BranchInfo, staff: StaffMember[], s: TelegramBranchSettings, local: LocalParts) {
    const dayKey = `debts:${branch.id}:${local.date}`;
    if (await this.links.wasClaimed(`n:${dayKey}`)) return;
    await this.links.claim(`n:${dayKey}`, branch.businessId, branch.id);

    const people = await db
      .select({ id: debtPeople.id, name: debtPeople.name })
      .from(debtPeople)
      .where(eq(debtPeople.branch_id, branch.id));
    if (!people.length) return;
    const entries = await db
      .select({ id: debtEntries.id, person: debtEntries.person_id, kind: debtEntries.kind, amount: debtEntries.amount, at: debtEntries.entry_date })
      .from(debtEntries)
      .where(eq(debtEntries.branch_id, branch.id))
      .orderBy(debtEntries.entry_date, debtEntries.created_at);
    // Same rule as the Debts page: owes = took − paid; "owing since" = the
    // day they last went from owing nothing to owing.
    const acc = new Map<string, { owes: number; since: Date | null; lastDebt: string | null }>();
    for (const e of entries) {
      const a = acc.get(e.person) ?? { owes: 0, since: null, lastDebt: null };
      const before = a.owes;
      const amt = Number(e.amount) || 0;
      a.owes = Math.round((a.owes + (e.kind === "payment" ? -amt : amt)) * 100) / 100;
      if (before <= 0 && a.owes > 0) a.since = e.at;
      if (a.owes <= 0) a.since = null;
      if (e.kind !== "payment") a.lastDebt = e.id;
      acc.set(e.person, a);
    }
    const nowMs = Date.now();
    const fresh: Array<{ name: string; owes: number; days: number; late: boolean; over: boolean }> = [];
    for (const p of people) {
      const a = acc.get(p.id);
      if (!a || a.owes <= 0) continue;
      const days = a.since ? Math.floor((nowMs - a.since.getTime()) / DAY_MS) : 0;
      const late = days >= DEBT_LATE_DAYS;
      const over = s.debtMaxAmount > 0 && a.owes > s.debtMaxAmount;
      if (!late && !over) continue;
      // Told once per owing spell (late) and once per new debt line (over the limit).
      const keys = [late ? `n:debtlate:${p.id}:${a.since?.toISOString().slice(0, 10)}` : null, over ? `n:debtmax:${p.id}:${a.lastDebt}` : null].filter(
        (k): k is string => !!k,
      );
      let isNew = false;
      for (const k of keys) if (await this.links.claim(k, branch.businessId, branch.id)) isNew = true;
      if (isNew) fresh.push({ name: p.name, owes: a.owes, days, late, over });
    }
    if (!fresh.length) return;
    fresh.sort((a, b) => b.owes - a.owes);
    await this.notes.push(ids(staff, (p) => p.isOwner), {
      ...this.base(branch),
      kind: "debts",
      title: fresh.length === 1 ? `${fresh[0].name} owes ${money(fresh[0].owes)}` : `${fresh.length} people need to pay their debt`,
      body: fresh
        .slice(0, 6)
        .map((p) => `${p.name}: ${money(p.owes)}${p.late ? ` (owing for ${p.days} days)` : ""}${p.over ? " (above your limit)" : ""}`)
        .join(". ") + (fresh.length > 6 ? `. And ${fresh.length - 6} more.` : "."),
      link: "/dashboard/debts",
      key: dayKey,
    });
    await this.sender.broadcast("debts", { ...this.base(branch), key: `tg:${dayKey}` }, (lang) => ({
      html: debtsText(lang, branch.name, fresh, DEBT_LATE_DAYS),
    }));
  }
}

/** Is it now within the window after a branch-local "HH:MM"? */
function atTime(local: LocalParts, hhmm: string): boolean {
  const at = minutesOf(hhmm);
  return local.minute >= at && local.minute < at + GRACE_MIN;
}
