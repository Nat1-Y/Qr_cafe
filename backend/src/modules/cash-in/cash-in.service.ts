import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { randomUUID } from "crypto";
import { and, desc, eq, gte, isNull, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { systemSettings } from "../../db/tables/system-settings.table";
import { expenses } from "../../db/tables/expenses.table";
import { formatETB } from "../../common/format/labels";
import { NotificationsService } from "../notifications/notifications.service";
import { getTenant, requireBranchId, requireBusinessId, tenantInsert } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { resolveBranchTimezone, zonedDayBoundaryToUtc } from "../../common/time/branch-timezone";
import {
  CashInInputError,
  NO_CASHIER,
  RECORDS_KEY,
  SWITCH_KEY,
  cleanCashierId,
  cleanExpense,
  cleanReceive,
  firstStart,
  lastHandover,
  owedByCashier,
  parseRecords,
  parseSwitch,
  round2,
  serializeRecords,
  switchIsOn,
  type CashRecord,
  type CashSwitch,
} from "./cash-in-rules";

/** The role that takes the cash at closing time. */
export const CONTROL_ROLE = "control_person";

const rowsOf = <T>(res: unknown): T[] => ((res as { rows?: T[] })?.rows ?? []) as T[];

const personName = sql.raw(
  "coalesce(nullif(trim(concat_ws(' ', u.first_name, u.last_name)), ''), u.name, u.username)",
);

/** The calendar day (YYYY-MM-DD) a moment falls on in `timeZone`. */
const dayIn = (timeZone: string) => (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

type Exec = Pick<typeof db, "execute">;

@Injectable()
export class CashInService {
  constructor(private readonly notes: NotificationsService) {}

  private role() {
    return getTenant()?.role ?? null;
  }

  private isOwner() {
    const t = getTenant();
    return t?.scope === "owner" || t?.scope === "platform" || isAllAccessRole(t?.role);
  }

  private assertOwner() {
    if (!this.isOwner()) throw new ForbiddenException("Only the owner can do this.");
  }

  /** The control person or the owner. */
  private assertReceiver() {
    const t = getTenant();
    if (!t?.signedIn || !t.userId) throw new UnauthorizedException("Please sign in again.");
    if (!this.isOwner() && this.role() !== CONTROL_ROLE) {
      throw new ForbiddenException("Only the control person can take the cash.");
    }
  }

  private async readKey(exec: Exec, branchId: string, key: string, lock = false): Promise<string | null> {
    const rows = rowsOf<{ value: string }>(
      await exec.execute(
        lock
          ? sql`select value from system_settings where branch_id = ${branchId} and key = ${key} for update`
          : sql`select value from system_settings where branch_id = ${branchId} and key = ${key}`,
      ),
    );
    return rows[0]?.value ?? null;
  }

  private async writeKey(exec: typeof db, branchId: string, key: string, value: string) {
    await exec
      .insert(systemSettings)
      .values({ ...tenantInsert(), key, value })
      .onConflictDoUpdate({
        target: [systemSettings.branch_id, systemSettings.key],
        set: { value, updated_at: new Date() },
      });
  }

  /**
   * All cash each person took since `startAt` (paid, order not cancelled).
   * Times go to SQL as UTC text: the columns hold UTC without a zone.
   */
  private async cashTaken(exec: Exec, branchId: string, startAt: string) {
    const rows = rowsOf<{ cashier_id: string | null; name: string | null; amount: unknown; count: unknown }>(
      await exec.execute(sql`
        select p.processed_by as cashier_id, max(${personName}) as name,
               coalesce(sum(coalesce(p.amount, 0)), 0) as amount, count(*) as count
          from payments p
          join orders o on o.id = p.order_id
          left join users u on u.id = p.processed_by
         where p.branch_id = ${branchId}
           and lower(coalesce(p.status, '')) = 'paid'
           and coalesce(o.status, '') <> 'cancelled'
           and coalesce(p.paid_at, p.created_at) >= (${startAt}::timestamptz at time zone 'UTC')
           and (
             lower(coalesce(nullif(p.payment_method, ''), nullif(p.method, ''), '')) = 'cash'
             or exists (
               select 1 from payment_methods pm
                where pm.id::text = p.payment_method and lower(pm.name) = 'cash'
             )
           )
         group by p.processed_by`),
    );
    const taken = new Map<string, number>();
    const names = new Map<string, string | null>();
    const counts = new Map<string, number>();
    for (const r of rows) {
      const id = r.cashier_id ?? NO_CASHIER;
      taken.set(id, round2((taken.get(id) ?? 0) + (Number(r.amount) || 0)));
      counts.set(id, (counts.get(id) ?? 0) + (Number(r.count) || 0));
      if (r.name) names.set(id, r.name);
    }
    return { taken, names, counts };
  }

  /** Each cashier with cash still to hand over (biggest first). */
  private async cashiers(exec: Exec, branchId: string, sw: CashSwitch, records: CashRecord[]) {
    if (!sw.start_at) return [];
    const { taken, names, counts } = await this.cashTaken(exec, branchId, sw.start_at);
    const owed = owedByCashier(taken, records);
    const last = lastHandover(records);
    const lastName = new Map(records.map((r) => [r.cashier_id, r.cashier_name]));
    return [...owed.entries()]
      .filter(([, amount]) => amount > 0)
      .map(([id, amount]) => ({
        cashier_id: id,
        name: names.get(id) ?? lastName.get(id) ?? null,
        cash: amount,
        payments: counts.get(id) ?? 0,
        last_handover: last.get(id) ?? null,
      }))
      .sort((a, b) => b.cash - a.cash);
  }

  private publicSwitch(sw: CashSwitch) {
    const on = switchIsOn(sw);
    return { on, on_at: on ? sw.on_at : null, start_at: sw.start_at };
  }

  /**
   * The control person's page (and the owner's view of it). While the switch
   * is off the control person gets no amounts at all. While it is on he sees
   * the cashiers but NOT the system's cash (cash = null): he types the bono
   * amount and what he counted first, and sees the system's amount only in the
   * answer to "I received it". The owner always sees the amounts.
   */
  async today() {
    this.assertReceiver();
    const branchId = requireBranchId();
    const sw = parseSwitch(await this.readKey(db, branchId, SWITCH_KEY));
    const records = parseRecords(await this.readKey(db, branchId, RECORDS_KEY));
    const open = switchIsOn(sw);
    const since = Date.now() - 24 * 3_600_000;
    const recent = records.filter((r) => Date.parse(r.at) >= since).reverse();
    if (!open && !this.isOwner()) {
      return { switch: this.publicSwitch(sw), cashiers: [], received: recent.map(withDiff) };
    }
    const list = await this.cashiers(db, branchId, sw, records);
    return {
      switch: this.publicSwitch(sw),
      cashiers: this.isOwner() ? list : list.map((c) => ({ ...c, cash: null })),
      received: recent.map(withDiff),
    };
  }

  /** The control person took the cash from one cashier. */
  async receive(body: any) {
    this.assertReceiver();
    const branchId = requireBranchId();
    let cashierId: string;
    let clean: { bono: number; amount: number; note: string | null };
    try {
      cashierId = cleanCashierId(body?.cashier_id);
      clean = cleanReceive(body);
    } catch (e) {
      if (e instanceof CashInInputError) throw new BadRequestException(e.message);
      throw e;
    }
    const t = getTenant();
    const byName = t?.userId
      ? rowsOf<{ name: string | null }>(
          await db.execute(sql`select ${personName} as name from users u where u.id = ${t.userId}`),
        )[0]?.name
      : null;

    return db.transaction(async (tx) => {
      // Lock both keys so two taps can't take the same cash twice.
      for (const key of [SWITCH_KEY, RECORDS_KEY]) {
        await tx
          .insert(systemSettings)
          .values({ ...tenantInsert(), key, value: key === RECORDS_KEY ? "[]" : "{}" })
          .onConflictDoNothing();
      }
      const sw = parseSwitch(await this.readKey(tx, branchId, SWITCH_KEY, true));
      const records = parseRecords(await this.readKey(tx, branchId, RECORDS_KEY, true));
      if (!this.isOwner() && !switchIsOn(sw)) {
        throw new ForbiddenException("The owner has not opened today's cash yet.");
      }
      const list = await this.cashiers(tx, branchId, sw, records);
      const row = list.find((c) => c.cashier_id === cashierId);
      if (!row) throw new BadRequestException("This cashier has no cash to hand over.");

      const record: CashRecord = {
        id: randomUUID(),
        cashier_id: cashierId,
        cashier_name: row.name,
        system_cash: row.cash,
        received: clean.amount,
        bono: clean.bono,
        at: new Date().toISOString(),
        by_id: t?.userId ?? null,
        by_name: byName ?? t?.username ?? null,
        note: clean.note,
      };
      await this.writeKey(tx as unknown as typeof db, branchId, RECORDS_KEY, serializeRecords([...records, record]));

      // Nobody has cash left: the switch goes off until the owner opens it again.
      const left = list.filter((c) => c.cashier_id !== cashierId).length;
      if (left === 0 && sw.on_at) {
        await this.writeKey(tx as unknown as typeof db, branchId, SWITCH_KEY, JSON.stringify({ ...sw, on_at: null, on_by: null }));
      }
      return { record: withDiff(record), all_done: left === 0 };
    });
  }

  /** Owner: let the control person see the cash now (on), or stop it (off). */
  async setSwitch(on: boolean) {
    this.assertOwner();
    const branchId = requireBranchId();
    const tz = await resolveBranchTimezone(branchId);
    const t = getTenant();
    return db.transaction(async (tx) => {
      await tx
        .insert(systemSettings)
        .values({ ...tenantInsert(), key: SWITCH_KEY, value: "{}" })
        .onConflictDoNothing();
      const sw = parseSwitch(await this.readKey(tx, branchId, SWITCH_KEY, true));
      const now = new Date();
      const next: CashSwitch = on
        ? {
            start_at: sw.start_at ?? firstStart(now, dayIn(tz), (day) => zonedDayBoundaryToUtc(day, tz, false)),
            on_at: now.toISOString(),
            on_by: t?.userId ?? null,
          }
        : { ...sw, on_at: null, on_by: null };
      await this.writeKey(tx as unknown as typeof db, branchId, SWITCH_KEY, JSON.stringify(next));
      return this.publicSwitch(next);
    });
  }

  private async myName(): Promise<string | null> {
    const t = getTenant();
    if (!t?.userId) return null;
    const name = rowsOf<{ name: string | null }>(
      await db.execute(sql`select ${personName} as name from users u where u.id = ${t.userId}`),
    )[0]?.name;
    return name ?? t.username ?? null;
  }

  /**
   * The control person paid a small expense (broker, nails, …). It goes into
   * the owner's Expenses (so Profit counts it) and only the owner gets an alert.
   */
  async addExpense(body: any) {
    this.assertReceiver();
    const branchId = requireBranchId();
    let clean: { what: string; birr: number; cents: number };
    try {
      clean = cleanExpense(body);
    } catch (e) {
      if (e instanceof CashInInputError) throw new BadRequestException(e.message);
      throw e;
    }
    const t = getTenant();
    const byName = await this.myName();
    const [row] = await db
      .insert(expenses)
      .values({
        ...tenantInsert(),
        category: "other",
        description: clean.what,
        amount: clean.birr,
        amount_cents: clean.cents,
        payment_method: "cash",
        expense_date: new Date(),
        recorded_by: t?.userId ?? null,
        recorded_by_name: byName,
      })
      .returning();

    const amount = clean.birr + clean.cents / 100;
    const businessId = requireBusinessId();
    const owners = (await this.notes.staffOf(businessId, branchId)).filter(
      (p) => p.isOwner && p.role !== "business_admin" && p.role !== "super_admin",
    );
    await this.notes.push(
      owners.map((p) => p.id),
      {
        businessId,
        branchId,
        kind: "expense",
        title: `${byName ?? "Control person"} paid ${formatETB(amount)}`,
        body: `For: ${clean.what}`,
        link: "/dashboard/expenses",
        key: `n:expense:${row.id}`,
      },
    );
    return expenseDto(row);
  }

  /** The expenses I wrote today (this working day), newest first, with the total. */
  async myExpenses() {
    this.assertReceiver();
    const branchId = requireBranchId();
    const t = getTenant();
    const tz = await resolveBranchTimezone(branchId);
    const since = new Date(firstStart(new Date(), dayIn(tz), (day) => zonedDayBoundaryToUtc(day, tz, false)));
    const rows = await db
      .select()
      .from(expenses)
      .where(
        and(
          eq(expenses.branch_id, branchId),
          eq(expenses.recorded_by, t!.userId!),
          isNull(expenses.deleted_at),
          gte(expenses.created_at, since),
        ),
      )
      .orderBy(desc(expenses.created_at))
      .limit(200);
    const list = rows.map(expenseDto);
    return { expenses: list, total: round2(list.reduce((s, e) => s + e.amount, 0)) };
  }

  /** Owner: every handover in a time window (newest first) with totals. */
  async history(from?: string, to?: string) {
    this.assertOwner();
    const branchId = requireBranchId();
    const tz = await resolveBranchTimezone(branchId);
    const DAY = /^\d{4}-\d{2}-\d{2}$/;
    const start = from && DAY.test(from) ? zonedDayBoundaryToUtc(from, tz, false).getTime() : 0;
    const end = to && DAY.test(to) ? zonedDayBoundaryToUtc(to, tz, true).getTime() : Infinity;
    const records = parseRecords(await this.readKey(db, branchId, RECORDS_KEY))
      .filter((r) => {
        const at = Date.parse(r.at);
        return at >= start && at <= end;
      })
      .reverse()
      .map(withDiff);
    const total = (k: "system_cash" | "received") => round2(records.reduce((s, r) => s + r[k], 0));
    const system = total("system_cash");
    const received = total("received");
    return { records, system_cash: system, received, difference: round2(received - system) };
  }
}

/** One expense for the control person's page. */
function expenseDto(r: typeof expenses.$inferSelect) {
  return {
    id: r.id,
    what: r.description ?? "",
    amount: round2((r.amount ?? 0) + (r.amount_cents ?? 0) / 100),
    at: (r.created_at ?? r.expense_date).toISOString(),
  };
}

/**
 * A handover with its differences against the system (minus = less than the
 * system): difference = received − system, bono_difference = bono − system.
 */
function withDiff(r: CashRecord) {
  return {
    ...r,
    difference: round2(r.received - r.system_cash),
    bono_difference: r.bono == null ? null : round2(r.bono - r.system_cash),
  };
}
