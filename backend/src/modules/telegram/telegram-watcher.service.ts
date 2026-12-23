import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from "@nestjs/common";
import { createHash } from "crypto";
import { and, eq, like } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { systemSettings } from "../../db/tables/system-settings.table";
import { TelegramSender } from "./telegram-sender.service";
import { TelegramLinksService } from "./telegram-links.service";
import { TelegramReportsService, type BranchInfo } from "./telegram-reports.service";
import { TelegramOrderLog } from "./telegram-order-log.service";
import { isOpenAt, minutesOf, parseBranchSettings, type TelegramBranchSettings } from "./telegram-alerts";
import { addDays, dayLabel, dayRange, localParts, mondayOf, rangeLabel, weekdayName, type LocalParts } from "./telegram-time";
import {
  approvalText,
  bot,
  deviceBackText,
  deviceOfflineText,
  expenseText,
  lateOrdersText,
  lowStockText,
  manyVoidsText,
  salesText,
  voidText,
  weeklyText,
} from "./telegram-text";

const DEFAULT_TICK_MS = 60_000;
// Events older than this are never alerted (after a long server stop, say).
const LOOKBACK_MS = 6 * 3600_000;
// A scheduled report is still sent this long after its time (server was down).
const REPORT_GRACE_MIN = 180;
// A till silent longer than this is switched off, not "offline".
const TILL_FORGET_MS = 12 * 3600_000;
// A till counts as back once it reached the server this recently.
const TILL_BACK_MS = 5 * 60_000;

/**
 * Once a minute: the reports and the checks that can't be pushed live,
 * because the data reaches the server from the tills' sync (cancellations,
 * expenses) or is about time passing (late orders, a quiet till, the daily
 * report). Only businesses with a connected chat are visited. Every alert is
 * claimed in telegram_sent first, so nothing is sent twice.
 *
 * TELEGRAM_TICK_MS changes how often (0 switches it off — tests call runOnce).
 */
@Injectable()
export class TelegramWatcher implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(TelegramWatcher.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private lastCleanup = 0;

  constructor(
    private readonly sender: TelegramSender,
    private readonly links: TelegramLinksService,
    private readonly reports: TelegramReportsService,
    private readonly orderLog: TelegramOrderLog,
  ) {}

  onApplicationBootstrap() {
    const raw = process.env.TELEGRAM_TICK_MS;
    const every = raw === undefined || raw === "" ? DEFAULT_TICK_MS : Number(raw);
    if (!Number.isFinite(every) || every <= 0 || process.env.JEST_WORKER_ID) return;
    this.timer = setInterval(() => void this.runOnce(), Math.max(every, 10_000));
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** One pass over every business with Telegram. Never overlaps itself; never throws. */
  async runOnce(now = new Date()): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      if (!(await this.sender.ready())) return;
      for (const businessId of await this.links.activeBusinessIds()) {
        for (const branch of await this.reports.businessBranches(businessId)) {
          try {
            await this.checkBranch(branch, now);
          } catch (err) {
            this.logger.warn(`Telegram checks for branch ${branch.id} failed: ${(err as Error)?.message}`);
          }
        }
      }
      if (now.getTime() - this.lastCleanup > 3600_000) {
        this.lastCleanup = now.getTime();
        await this.links.cleanup();
      }
    } catch (err) {
      this.logger.warn(`Telegram checks failed: ${(err as Error)?.message}`);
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
    const open = isOpenAt(s, local.minute);
    const since = new Date(now.getTime() - LOOKBACK_MS);

    await this.dailyReport(branch, s, local);
    await this.weeklyReport(branch, s, local);
    await this.cancellations(branch, s, local, since, now);
    await this.expenses(branch, s, since);
    await this.approvals(branch, now);
    // Kept apart: a problem here must never stop the checks below.
    await this.orderLog.sweep(branch, now).catch((err) =>
      this.logger.warn(`Telegram order record for branch ${branch.id} failed: ${(err as Error)?.message}`),
    );
    if (open) {
      await this.lowStock(branch, local);
      await this.tills(branch, s, now);
      await this.lateOrders(branch, s, now);
    }
  }

  private scope(branch: BranchInfo, extra: { key: string; happenedAt?: Date }) {
    return { businessId: branch.businessId, branchId: branch.id, ...extra };
  }

  // ── reports ──────────────────────────────────────────────────────────────

  private async dailyReport(branch: BranchInfo, s: TelegramBranchSettings, local: LocalParts) {
    const at = minutesOf(s.reportTime);
    if (local.minute < at || local.minute >= at + REPORT_GRACE_MIN) return;
    // A report time before opening (01:00 for a café open until late) is the
    // end of the day before.
    const day = at < minutesOf(s.openFrom) ? addDays(local.date, -1) : local.date;
    const key = `daily:${branch.id}:${day}`;
    if (await this.links.wasClaimed(key)) return;
    if (!(await this.sender.wants("daily_report", branch.businessId, branch.id))) return;
    const { from, to } = dayRange(day, day, branch.timeZone);
    const data = await this.reports.sales(branch, from, to);
    await this.sender.broadcast("daily_report", this.scope(branch, { key }), (lang) => ({
      html: salesText(lang, { title: bot(lang).daily, when: dayLabel(lang, day, branch.timeZone) }, data),
      silent: true,
    }));
  }

  /** Monday, from opening time: last week (Mon–Sun) against the week before. */
  private async weeklyReport(branch: BranchInfo, s: TelegramBranchSettings, local: LocalParts) {
    if (local.weekday !== 1) return;
    const at = minutesOf(s.openFrom);
    if (local.minute < at || local.minute >= at + REPORT_GRACE_MIN) return;
    const monday = mondayOf(local.date);
    const key = `weekly:${branch.id}:${monday}`;
    if (await this.links.wasClaimed(key)) return;
    if (!(await this.sender.wants("weekly_report", branch.businessId, branch.id))) return;
    const lastMon = addDays(monday, -7);
    const lastSun = addDays(monday, -1);
    const week = dayRange(lastMon, lastSun, branch.timeZone);
    const before = dayRange(addDays(monday, -14), addDays(monday, -8), branch.timeZone);
    const [thisWeek, lastWeek, days, waiter, expenses] = await Promise.all([
      this.reports.totals(branch.id, week.from, week.to),
      this.reports.totals(branch.id, before.from, before.to),
      this.reports.dailyAmounts(branch, week.from, week.to),
      this.reports.bestWaiter(branch.id, week.from, week.to),
      this.reports.expensesTotal(branch.id, week.from, week.to),
    ]);
    const best = days[0] && days[0].amount > 0 ? days[0] : null;
    await this.sender.broadcast("weekly_report", this.scope(branch, { key }), (lang) => ({
      html: weeklyText(lang, {
        branchName: branch.name,
        when: rangeLabel(lang, lastMon, lastSun, branch.timeZone),
        thisWeek,
        lastWeek,
        bestDay: best ? { label: weekdayName(lang, best.date, branch.timeZone), amount: best.amount } : null,
        bestWaiter: waiter,
        expenses,
      }),
      silent: true,
    }));
  }

  // ── money ────────────────────────────────────────────────────────────────

  private async cancellations(branch: BranchInfo, s: TelegramBranchSettings, local: LocalParts, since: Date, now: Date) {
    for (const v of await this.reports.cancelledSince(branch.id, since)) {
      if (v.amount < s.voidMinAmount) continue;
      await this.sender.broadcast("voids", this.scope(branch, { key: `void:${v.id}`, happenedAt: v.at }), (lang) => ({
        html: voidText(lang, { ...v, branchName: branch.name }),
      }));
    }
    if (s.voidManyCount > 0) {
      const { from } = dayRange(local.date, local.date, branch.timeZone);
      for (const p of await this.reports.manyCancels(branch.id, from, now, s.voidManyCount)) {
        await this.sender.broadcast(
          "voids",
          this.scope(branch, { key: `manyvoid:${branch.id}:${local.date}:${p.byId}` }),
          (lang) => ({ html: manyVoidsText(lang, branch.name, p.by, p.count, p.amount) }),
        );
      }
    }
  }

  private async expenses(branch: BranchInfo, s: TelegramBranchSettings, since: Date) {
    for (const e of await this.reports.expensesSince(branch.id, since, s.expenseMinAmount)) {
      await this.sender.broadcast("expenses", this.scope(branch, { key: `exp:${e.id}`, happenedAt: e.at }), (lang) => ({
        html: expenseText(lang, { ...e, branchName: branch.name }),
      }));
    }
  }

  // ── stock, tills, approvals, late orders ─────────────────────────────────

  /** Items that went low today and were not reported yet, in one message. */
  private async lowStock(branch: BranchInfo, local: LocalParts) {
    if (!(await this.sender.wants("low_stock", branch.businessId, branch.id))) return;
    const low = await this.reports.lowStock(branch.id);
    const fresh: typeof low = [];
    for (const it of low) if (!(await this.links.wasClaimed(`low:${it.id}:${local.date}`))) fresh.push(it);
    if (!fresh.length) return;
    const ids = fresh.map((i) => i.id).sort().join(",");
    const key = `lowbatch:${branch.id}:${local.date}:${createHash("sha1").update(ids).digest("hex").slice(0, 16)}`;
    const sent = await this.sender.broadcast("low_stock", this.scope(branch, { key }), (lang) => ({
      html: lowStockText(lang, branch.name, fresh),
    }));
    if (sent > 0) for (const it of fresh) await this.links.claim(`low:${it.id}:${local.date}`, branch.businessId, branch.id);
  }

  private async tills(branch: BranchInfo, s: TelegramBranchSettings, now: Date) {
    if (!(await this.sender.wants("devices", branch.businessId, branch.id))) return;
    for (const d of await this.reports.tills(branch.id)) {
      if (!d.last_seen_at) continue;
      const seen = new Date(d.last_seen_at);
      const quietMs = now.getTime() - seen.getTime();
      const name = d.name || "Till";
      if (quietMs >= s.deviceOfflineMinutes * 60_000 && quietMs < TILL_FORGET_MS) {
        const mins = Math.round(quietMs / 60_000);
        await this.sender.broadcast(
          "devices",
          this.scope(branch, { key: `devoff:${d.id}:${seen.toISOString()}`, happenedAt: now }),
          (lang) => ({ html: deviceOfflineText(lang, branch.name, name, mins) }),
        );
      } else if (quietMs < TILL_BACK_MS) {
        // Back after an alert we sent (an older "seen" time than now)?
        const last = await this.links.latestClaim(`devoff:${d.id}:`);
        const offSince = last ? last.slice(`devoff:${d.id}:`.length) : null;
        if (!offSince || new Date(offSince).getTime() >= seen.getTime()) continue;
        await this.sender.broadcast("devices", this.scope(branch, { key: `devback:${d.id}:${offSince}` }), (lang) => ({
          html: deviceBackText(lang, branch.name, name),
        }));
      }
    }
  }

  private async approvals(branch: BranchInfo, now: Date) {
    for (const r of await this.reports.pendingCleanups(branch.id, new Date(now.getTime() - 24 * 3600_000))) {
      await this.sender.broadcast("approvals", this.scope(branch, { key: `cleanup:${r.id}` }), (lang) => ({
        html: approvalText(lang, branch.name, r.device_name || "Till", r.reason),
        buttons: [
          [
            { text: bot(lang).approve, callback_data: `cl:a:${r.id}` },
            { text: bot(lang).reject, callback_data: `cl:r:${r.id}` },
          ],
        ],
      }));
    }
  }

  private async lateOrders(branch: BranchInfo, s: TelegramBranchSettings, now: Date) {
    if (!(await this.sender.wants("late_orders", branch.businessId, branch.id))) return;
    const late = await this.reports.lateOrders(branch.id, s.lateOrderMinutes, new Date(now.getTime() - LOOKBACK_MS));
    const fresh: typeof late = [];
    for (const o of late) if (!(await this.links.wasClaimed(`late:${o.id}`))) fresh.push(o);
    if (!fresh.length) return;
    const key = `latebatch:${branch.id}:${createHash("sha1").update(fresh.map((o) => o.id).join(",")).digest("hex").slice(0, 16)}`;
    const sent = await this.sender.broadcast("late_orders", this.scope(branch, { key }), (lang) => ({
      html: lateOrdersText(lang, branch.name, fresh),
    }));
    if (sent > 0) for (const o of fresh) await this.links.claim(`late:${o.id}`, branch.businessId, branch.id);
  }
}
