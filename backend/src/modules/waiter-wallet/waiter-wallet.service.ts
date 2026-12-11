import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { randomUUID } from "crypto";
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
  PAYOUTS_KEY,
  REWARDS_KEY,
  WalletInputError,
  cleanPayout,
  cleanRewards,
  paidByWaiter,
  parsePayouts,
  parseRewards,
  rewardPeriods,
  rewardsForDay,
  round2,
  serializePayouts,
  withNewRewards,
  type Payout,
  type RewardStore,
} from "./waiter-wallet-rules";

// What counts as "sold": the order is paid (the cashier confirmed it) and not
// cancelled — the same rule as Profit and Money in. The money goes to the
// order's waiter (or the person who took the order when no waiter is set),
// by the local day the order was placed.

/** Staff roles that always get a wallet card, even before they earn. */
const WAITER_ROLES = ["cafe_waiter", "waiter"];
/** Longest list of days we add up at once on a detail page. */
const MAX_DAYS = 400;

const rowsOf = <T>(res: unknown): T[] => ((res as { rows?: T[] })?.rows ?? []) as T[];
const n = (v: unknown) => Number(v ?? 0) || 0;

type Range = { from: string; to: string };

@Injectable()
export class WaiterWalletService {
  private assertOwner() {
    if (!isAllAccessRole(getTenant()?.role)) {
      throw new ForbiddenException("Only the owner can see waiter wallets.");
    }
  }

  private me(): string {
    const t = getTenant();
    if (!t?.signedIn || !t.userId) throw new UnauthorizedException("Please sign in to see your wallet.");
    return t.userId;
  }

  private async readKey(branchId: string, key: string): Promise<string | null> {
    const [row] = await db
      .select({ value: systemSettings.value })
      .from(systemSettings)
      .where(and(eq(systemSettings.branch_id, branchId), eq(systemSettings.key, key)))
      .limit(1);
    return row?.value ?? null;
  }

  private async readRewards(branchId: string): Promise<RewardStore> {
    return parseRewards(await this.readKey(branchId, REWARDS_KEY));
  }

  private async readPayouts(branchId: string): Promise<Payout[]> {
    return parsePayouts(await this.readKey(branchId, PAYOUTS_KEY));
  }

  /** A from/to pair of local days (default: today), checked. */
  private range(today: string, fromRaw?: string, toRaw?: string): Range {
    let from = fromRaw && DAY_RE.test(fromRaw) ? fromRaw : today;
    let to = toRaw && DAY_RE.test(toRaw) ? toRaw : from;
    if (to < from) [from, to] = [to, from];
    const span = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
    if (span > MAX_DAYS) throw new BadRequestException(`Pick ${MAX_DAYS} days or fewer.`);
    return { from, to };
  }

  /**
   * Money earned from paid orders, grouped by waiter (and by item when
   * `byItem`). `range` limits it to some local days; none = all time.
   */
  private async earned(
    branchId: string,
    tz: string,
    store: RewardStore,
    opts: { range?: Range; waiterId?: string; byItem?: boolean },
  ): Promise<{ waiter_id: string; item_id: string | null; name: string | null; qty: number; earned: number }[]> {
    const periods = rewardPeriods(store);
    if (!periods.length) return [];

    // Nothing is earned before the first list was saved.
    const first = periods.reduce((m, p) => (p.from < m ? p.from : m), periods[0].from);
    const fromDay = opts.range && opts.range.from > first ? opts.range.from : first;
    const start = zonedDayBoundaryToUtc(fromDay, tz, false).toISOString();
    const end = opts.range ? zonedDayBoundaryToUtc(opts.range.to, tz, true).toISOString() : null;
    const zone = tz.replace(/'/g, "");
    const localDay = sql.raw(`to_char((o.created_at at time zone 'UTC') at time zone '${zone}', 'YYYY-MM-DD')`);
    const waiterCol = sql`coalesce(o.waiter_id, o.employee_id)`;
    const itemCol = sql`coalesce(oi.menu_item_id, oi.menu_id)`;

    const rows = rowsOf<{ waiter_id: string; item_id: string | null; name: string | null; qty: unknown; earned: unknown }>(
      await db.execute(sql`
        with r as (
          select * from jsonb_to_recordset(${JSON.stringify(periods)}::jsonb)
            as r(item uuid, reward numeric, "from" text, "to" text)
        )
        select ${waiterCol}::text as waiter_id,
               ${opts.byItem ? sql`${itemCol}::text` : sql`null`} as item_id,
               ${opts.byItem ? sql`max(mi.name)` : sql`null`} as name,
               coalesce(sum(oi.quantity), 0) as qty,
               coalesce(sum(oi.quantity * r.reward), 0) as earned
          from orders o
          join order_items oi on oi.order_id = o.id
          join r on r.item = ${itemCol}
          ${opts.byItem ? sql`left join menu_items mi on mi.id = ${itemCol}` : sql``}
         where o.branch_id = ${branchId}
           and o.payment_status = 'paid'
           and o.status <> 'cancelled'
           and ${waiterCol} is not null
           and o.created_at >= ${start}
           ${end ? sql`and o.created_at <= ${end}` : sql``}
           ${opts.waiterId ? sql`and ${waiterCol} = ${opts.waiterId}` : sql``}
           and ${localDay} >= r."from"
           and (r."to" is null or ${localDay} <= r."to")
         group by 1, 2`),
    );
    return rows.map((r) => ({
      waiter_id: r.waiter_id,
      item_id: r.item_id,
      name: r.name,
      qty: n(r.qty),
      earned: round2(n(r.earned)),
    }));
  }

  private async people(branchId: string, ids: string[]) {
    const rows = rowsOf<{ id: string; name: string; role: string; phone: string | null; is_active: boolean | null }>(
      await db.execute(sql`
        select u.id::text as id, u.name, u.role, u.phone, u.is_active
          from users u
         where (u.branch_id = ${branchId}
                and u.role in (${sql.join(WAITER_ROLES.map((r) => sql`${r}`), sql`, `)})
                and coalesce(u.is_active, true))
            ${ids.length ? sql`or u.id::text in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})` : sql``}`),
    );
    return rows;
  }

  // ─── Owner ────────────────────────────────────────────────────────────────

  /** Every waiter with what is in their wallet. */
  async overview() {
    this.assertOwner();
    const branchId = requireBranchId();
    const tz = await resolveBranchTimezone(branchId);
    const today = todayInZone(tz);
    const store = await this.readRewards(branchId);
    const payouts = await this.readPayouts(branchId);

    const [allTime, todayRows] = await Promise.all([
      this.earned(branchId, tz, store, {}),
      this.earned(branchId, tz, store, { range: { from: today, to: today } }),
    ]);
    const earnedAll = new Map(allTime.map((r) => [r.waiter_id, r.earned]));
    const earnedToday = new Map(todayRows.map((r) => [r.waiter_id, r.earned]));
    const paid = paidByWaiter(payouts);

    const ids = [...new Set([...earnedAll.keys(), ...paid.keys()])];
    const people = await this.people(branchId, ids);

    const waiters = people
      .map((p) => {
        const earned = earnedAll.get(p.id) ?? 0;
        const paidOut = paid.get(p.id);
        return {
          id: p.id,
          name: p.name,
          role: p.role,
          phone: p.phone,
          active: p.is_active !== false,
          earned_total: earned,
          paid_total: paidOut?.total ?? 0,
          balance: round2(earned - (paidOut?.total ?? 0)),
          earned_today: earnedToday.get(p.id) ?? 0,
          last_paid_at: paidOut?.last ?? null,
        };
      })
      // Most money to pay first, then by name.
      .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name));

    const monthStart = today.slice(0, 8) + "01";
    const monthStartUtc = zonedDayBoundaryToUtc(monthStart, tz, false).toISOString();
    return {
      today,
      waiters,
      totals: {
        balance: round2(waiters.reduce((s, w) => s + Math.max(0, w.balance), 0)),
        earned_today: round2(waiters.reduce((s, w) => s + w.earned_today, 0)),
        paid_this_month: round2(payouts.filter((p) => p.paid_at >= monthStartUtc).reduce((s, p) => s + p.amount, 0)),
      },
      has_rewards: Object.keys(rewardsForDay(store, today)).length > 0,
    };
  }

  /** One waiter: items sold in the days picked, and every payout. */
  async waiterDetail(waiterId: string, fromRaw?: string, toRaw?: string) {
    this.assertOwner();
    return this.detail(waiterId, fromRaw, toRaw, true);
  }

  async addPayout(waiterId: string, body: any) {
    this.assertOwner();
    const branchId = requireBranchId();
    const tz = await resolveBranchTimezone(branchId);
    const store = await this.readRewards(branchId);
    const person = (await this.people(branchId, [waiterId])).find((p) => p.id === waiterId);
    if (!person) throw new NotFoundException("We couldn't find that waiter.");

    const t = getTenant();
    const byName = t?.userId
      ? rowsOf<{ name: string }>(await db.execute(sql`select name from users where id = ${t.userId}`))[0]?.name
      : null;

    return db.transaction(async (tx) => {
      // Lock the payouts row so two taps can't pay the same money twice.
      await tx
        .insert(systemSettings)
        .values({ ...tenantInsert(), key: PAYOUTS_KEY, value: serializePayouts([]) })
        .onConflictDoNothing();
      const [row] = rowsOf<{ value: string }>(
        await tx.execute(
          sql`select value from system_settings where branch_id = ${branchId} and key = ${PAYOUTS_KEY} for update`,
        ),
      );
      const payouts = parsePayouts(row?.value);
      const earned = (await this.earned(branchId, tz, store, { waiterId }))[0]?.earned ?? 0;
      const balance = round2(earned - (paidByWaiter(payouts).get(waiterId)?.total ?? 0));

      let clean;
      try {
        clean = cleanPayout(body, balance);
      } catch (e) {
        if (e instanceof WalletInputError) throw new BadRequestException(e.message);
        throw e;
      }
      const payout: Payout = {
        id: randomUUID(),
        waiter_id: waiterId,
        amount: clean.amount,
        paid_at: new Date().toISOString(),
        by_id: t?.userId ?? null,
        by_name: byName ?? t?.username ?? null,
        note: clean.note,
      };
      await tx
        .update(systemSettings)
        .set({ value: serializePayouts([...payouts, payout]), updated_at: new Date() })
        .where(and(eq(systemSettings.branch_id, branchId), eq(systemSettings.key, PAYOUTS_KEY)));
      return { payout, balance: round2(balance - payout.amount) };
    });
  }

  /** Take back a payout written by mistake. */
  async removePayout(payoutId: string) {
    this.assertOwner();
    const branchId = requireBranchId();
    return db.transaction(async (tx) => {
      const [row] = rowsOf<{ value: string }>(
        await tx.execute(
          sql`select value from system_settings where branch_id = ${branchId} and key = ${PAYOUTS_KEY} for update`,
        ),
      );
      const payouts = parsePayouts(row?.value);
      const found = payouts.find((p) => p.id === payoutId);
      if (!found) throw new NotFoundException("We couldn't find that payment.");
      await tx
        .update(systemSettings)
        .set({ value: serializePayouts(payouts.filter((p) => p.id !== payoutId)), updated_at: new Date() })
        .where(and(eq(systemSettings.branch_id, branchId), eq(systemSettings.key, PAYOUTS_KEY)));
      return { removed: found };
    });
  }

  /** Every menu item with the money a waiter gets for it today. */
  async getRewards() {
    this.assertOwner();
    const branchId = requireBranchId();
    const tz = await resolveBranchTimezone(branchId);
    const today = todayInZone(tz);
    const store = await this.readRewards(branchId);
    const current = rewardsForDay(store, today);
    const since = [...store.versions].reverse().find((v) => v.from <= today)?.from ?? null;

    const items = rowsOf<{ id: string; name: string; category: string | null; price: unknown; is_available: boolean | null }>(
      await db.execute(sql`
        select id::text as id, name, coalesce(nullif(category, ''), nullif(main_category, '')) as category,
               price, is_available
          from menu_items
         where branch_id = ${branchId}
         order by 3 nulls last, 2`),
    );
    return {
      today,
      since,
      items: items.map((i) => ({
        id: i.id,
        name: i.name,
        category: i.category,
        price: n(i.price),
        available: i.is_available !== false,
        reward: current[i.id.toLowerCase()] ?? 0,
      })),
    };
  }

  async saveRewards(input: unknown) {
    this.assertOwner();
    let rewards;
    try {
      rewards = cleanRewards(input);
    } catch (e) {
      if (e instanceof WalletInputError) throw new BadRequestException(e.message);
      throw e;
    }
    const branchId = requireBranchId();
    const tz = await resolveBranchTimezone(branchId);
    const today = todayInZone(tz);

    // Only items of this branch's menu.
    const ids = Object.keys(rewards);
    if (ids.length) {
      const found = rowsOf<{ id: string }>(
        await db.execute(sql`
          select id::text as id from menu_items
           where branch_id = ${branchId}
             and id::text in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`),
      );
      if (found.length !== ids.length) throw new BadRequestException("One of the items is not on the menu.");
    }

    const store = await this.readRewards(branchId);
    const value = JSON.stringify(withNewRewards(store, today, rewards));
    await db
      .insert(systemSettings)
      .values({ ...tenantInsert(), key: REWARDS_KEY, value })
      .onConflictDoUpdate({
        target: [systemSettings.branch_id, systemSettings.key],
        set: { value, updated_at: new Date() },
      });
    return this.getRewards();
  }

  // ─── Waiter ───────────────────────────────────────────────────────────────

  /** The signed-in waiter's own wallet. */
  async mine(fromRaw?: string, toRaw?: string) {
    return this.detail(this.me(), fromRaw, toRaw, false);
  }

  private async detail(waiterId: string, fromRaw: string | undefined, toRaw: string | undefined, forOwner: boolean) {
    const branchId = requireBranchId();
    const tz = await resolveBranchTimezone(branchId);
    const today = todayInZone(tz);
    const range = this.range(today, fromRaw, toRaw);
    const store = await this.readRewards(branchId);
    const payouts = (await this.readPayouts(branchId)).filter((p) => p.waiter_id === waiterId);

    if (forOwner) {
      const person = (await this.people(branchId, [waiterId])).find((p) => p.id === waiterId);
      if (!person && !payouts.length) throw new NotFoundException("We couldn't find that waiter.");
    }

    const [allTime, todayRows, items] = await Promise.all([
      this.earned(branchId, tz, store, { waiterId }),
      this.earned(branchId, tz, store, { waiterId, range: { from: today, to: today } }),
      this.earned(branchId, tz, store, { waiterId, range, byItem: true }),
    ]);
    const earnedTotal = allTime[0]?.earned ?? 0;
    const paidTotal = round2(payouts.reduce((s, p) => s + p.amount, 0));

    return {
      today,
      from: range.from,
      to: range.to,
      balance: round2(earnedTotal - paidTotal),
      earned_total: earnedTotal,
      paid_total: paidTotal,
      earned_today: todayRows[0]?.earned ?? 0,
      earned_in_range: round2(items.reduce((s, i) => s + i.earned, 0)),
      items: items
        .map((i) => ({ id: i.item_id, name: i.name ?? "Item", qty: i.qty, earned: i.earned }))
        .sort((a, b) => b.earned - a.earned || a.name.localeCompare(b.name)),
      payouts: [...payouts]
        .sort((a, b) => b.paid_at.localeCompare(a.paid_at))
        .slice(0, forOwner ? 200 : 30)
        .map((p) => ({ id: p.id, amount: p.amount, paid_at: p.paid_at, by_name: p.by_name, note: p.note })),
    };
  }
}
