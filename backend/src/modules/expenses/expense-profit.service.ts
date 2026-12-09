import { BadRequestException, ForbiddenException, Injectable } from "@nestjs/common";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { systemSettings } from "../../db/tables/system-settings.table";
import { getTenant, requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import {
  resolveBranchTimezone,
  todayInZone,
  zonedDayBoundaryToUtc,
} from "../../common/time/branch-timezone";
import {
  DAY_RE,
  DEFAULT_RULES,
  PERCENTS_SETTING_KEY,
  PercentInputError,
  cleanRules,
  dayProfit,
  daysBetween,
  parseStore,
  rulesForDay,
  sumDays,
  totalPercent,
  withNewRules,
  type PercentStore,
} from "./expense-percents";

// Profit = paid sales of the day − cost percents of those sales − expenses
// written down that day. "Paid sales" follows the same rule as Telegram
// reports and Money in: orders paid and not cancelled, by the day they were
// placed (branch's local day).

/** Longest report we build at once. */
const MAX_DAYS = 400;

const rowsOf = <T>(res: unknown): T[] => ((res as { rows?: T[] })?.rows ?? []) as T[];
const n = (v: unknown) => Number(v ?? 0) || 0;

@Injectable()
export class ExpenseProfitService {
  /** Profit and its percents are for the owner (and business admins) only. */
  private assertOwner() {
    if (!isAllAccessRole(getTenant()?.role)) {
      throw new ForbiddenException("Only the owner can see profit.");
    }
  }

  private async readStore(branchId: string): Promise<{ store: PercentStore; saved: boolean }> {
    const [row] = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(and(eq(systemSettings.branch_id, branchId), eq(systemSettings.key, PERCENTS_SETTING_KEY)))
      .limit(1);
    return { store: parseStore(row?.value), saved: !!row };
  }

  /** The list that counts today, and when it started. */
  async getPercents() {
    this.assertOwner();
    const branchId = requireBranchId();
    const tz = await resolveBranchTimezone(branchId);
    const today = todayInZone(tz);
    const { store, saved } = await this.readStore(branchId);
    const rules = rulesForDay(store, today);
    const current = [...store.versions].reverse().find((v) => v.from <= today);
    return {
      rules,
      total_percent: totalPercent(rules),
      since: saved ? (current?.from ?? null) : null,
      is_starting_list: !saved,
      starting_list: DEFAULT_RULES,
      today,
    };
  }

  async savePercents(input: unknown) {
    this.assertOwner();
    let rules;
    try {
      rules = cleanRules(input);
    } catch (e) {
      if (e instanceof PercentInputError) throw new BadRequestException(e.message);
      throw e;
    }
    const branchId = requireBranchId();
    const tz = await resolveBranchTimezone(branchId);
    const today = todayInZone(tz);
    const { store } = await this.readStore(branchId);
    const value = JSON.stringify(withNewRules(store, today, rules));

    await db
      .insert(systemSettings)
      .values({ ...tenantInsert(), key: PERCENTS_SETTING_KEY, value })
      .onConflictDoUpdate({
        target: [systemSettings.branch_id, systemSettings.key],
        set: { value, updated_at: new Date() },
      });

    return this.getPercents();
  }

  /** Profit for each local day from `from` to `to` (YYYY-MM-DD, both included), and the totals. */
  async profit(fromRaw?: string, toRaw?: string) {
    this.assertOwner();
    const branchId = requireBranchId();
    const tz = await resolveBranchTimezone(branchId);
    const today = todayInZone(tz);

    let from = fromRaw && DAY_RE.test(fromRaw) ? fromRaw : today;
    let to = toRaw && DAY_RE.test(toRaw) ? toRaw : from;
    if (to < from) [from, to] = [to, from];
    const days = daysBetween(from, to);
    if (days.length > MAX_DAYS) {
      throw new BadRequestException(`Pick ${MAX_DAYS} days or fewer.`);
    }

    // Raw SQL: times go in as UTC text (see telegram-reports.service.ts).
    const start = zonedDayBoundaryToUtc(from, tz, false).toISOString();
    const end = zonedDayBoundaryToUtc(to, tz, true).toISOString();
    const localDay = (col: string) =>
      sql.raw(`to_char((${col} at time zone 'UTC') at time zone '${tz.replace(/'/g, "")}', 'YYYY-MM-DD')`);

    const salesRows = rowsOf<{ day: string; sales: unknown; orders: unknown; unpaid: unknown }>(
      await db.execute(sql`
        select ${localDay("o.created_at")} as day,
               coalesce(sum(o.total_amount) filter (where o.payment_status = 'paid'), 0) as sales,
               count(*) filter (where o.payment_status = 'paid') as orders,
               coalesce(sum(o.total_amount) filter (where coalesce(o.payment_status, '') <> 'paid'), 0) as unpaid
          from orders o
         where o.branch_id = ${branchId}
           and o.created_at >= ${start} and o.created_at <= ${end}
           and o.status <> 'cancelled'
         group by 1`),
    );

    const expenseRows = rowsOf<{ day: string; total: unknown }>(
      await db.execute(sql`
        select ${localDay("e.expense_date")} as day,
               coalesce(sum(e.amount + coalesce(e.amount_cents, 0) / 100.0), 0) as total
          from expenses e
         where e.branch_id = ${branchId} and e.deleted_at is null
           and e.expense_date >= ${start} and e.expense_date <= ${end}
         group by 1`),
    );

    const sales = new Map(salesRows.map((r) => [r.day, r]));
    const written = new Map(expenseRows.map((r) => [r.day, n(r.total)]));
    const { store } = await this.readStore(branchId);

    const list = days.map((day) => {
      const s = sales.get(day);
      return dayProfit(day, n(s?.sales), n(s?.orders), n(s?.unpaid), written.get(day) ?? 0, rulesForDay(store, day));
    });

    return { from, to, today, days: list, totals: sumDays(list) };
  }
}
