import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { randomUUID } from "crypto";
import { and, desc, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { systemSettings } from "../../db/tables/system-settings.table";
import { expenses } from "../../db/tables/expenses.table";
import { users } from "../../db/tables/users.table";
import { formatETB } from "../../common/format/labels";
import { NotificationsService, type NotificationKind } from "../notifications/notifications.service";
import { getTenant, requireBranchId, requireBusinessId, tenantInsert } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { resolveBranchTimezone, zonedDayBoundaryToUtc } from "../../common/time/branch-timezone";
import {
  CashInInputError,
  bonoLinesText,
  EDITS_KEY,
  NO_CASHIER,
  RECORDS_KEY,
  SWITCH_KEY,
  cleanCashierId,
  cleanExpense,
  cleanReceive,
  firstStart,
  lastHandover,
  owedByCashier,
  parseEdits,
  parseRecords,
  parseSwitch,
  round2,
  serializeEdits,
  serializeRecords,
  type ExpenseEdit,
  switchIsOn,
  type CashRecord,
  type CashSwitch,
} from "./cash-in-rules";

/** The role that takes the cash at closing time. */
export const CONTROL_ROLE = "control_person";
/** The food & drinks manager: sees everything the control person writes, like the owner. */
export const FB_ROLE = "fb_manager";
/** Staff whose cash the control person takes (always listed on his page). */
const CASHIER_ROLES = new Set(["cashier", "cafe_cashier"]);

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

  /** The owner or the F&B manager: they see everything the control person writes. */
  private assertWatcher() {
    if (!this.isOwner() && this.role() !== FB_ROLE) {
      throw new ForbiddenException("Only the owner or the food & drinks manager can see this.");
    }
  }

  /**
   * Alert the owner and the F&B manager about something the control person
   * wrote. Business admins don't get these (they are the owner's own money news).
   */
  private async tellWatchers(alert: { kind: NotificationKind; title: string; body: string; key: string }) {
    const businessId = requireBusinessId();
    const branchId = requireBranchId();
    const me = getTenant()?.userId;
    const people = (await this.notes.staffOf(businessId, branchId)).filter(
      (p) =>
        p.id !== me &&
        ((p.isOwner && p.role !== "business_admin" && p.role !== "super_admin") || p.role === FB_ROLE),
    );
    await this.notes.push(
      people.map((p) => p.id),
      { businessId, branchId, link: "/dashboard/control-report", ...alert },
    );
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

  /**
   * Every cashier of the branch (always, so the control person can always
   * write the bono and the cash), plus anyone else with cash still to hand
   * over. Cash still to hand over first, biggest first; then the rest by name.
   */
  private async cashiers(exec: Exec, branchId: string, sw: CashSwitch, records: CashRecord[]) {
    if (!sw.start_at) return [];
    const { taken, names, counts } = await this.cashTaken(exec, branchId, sw.start_at);
    const owed = owedByCashier(taken, records);
    const last = lastHandover(records);
    const lastName = new Map(records.map((r) => [r.cashier_id, r.cashier_name]));
    const staff = (await this.notes.staffOf(requireBusinessId(), branchId)).filter((p) => CASHIER_ROLES.has(p.role));
    for (const p of staff) {
      if (!owed.has(p.id)) owed.set(p.id, 0);
      if (!names.has(p.id) && p.name) names.set(p.id, p.name);
    }
    const isStaff = new Set(staff.map((p) => p.id));
    return [...owed.entries()]
      .filter(([id, amount]) => amount > 0 || isStaff.has(id))
      .map(([id, amount]) => ({
        cashier_id: id,
        name: names.get(id) ?? lastName.get(id) ?? null,
        cash: Math.max(0, amount),
        payments: counts.get(id) ?? 0,
        last_handover: last.get(id) ?? null,
      }))
      .sort((a, b) => b.cash - a.cash || String(a.name ?? "").localeCompare(String(b.name ?? "")));
  }

  /**
   * Cash counts from `start_at`, set once (the start of the first working day
   * the page is used). Older branches already have it from the owner's switch.
   */
  private async ensureStart(exec: typeof db, branchId: string, sw: CashSwitch): Promise<CashSwitch> {
    if (sw.start_at) return sw;
    const tz = await resolveBranchTimezone(branchId);
    const next = { ...sw, start_at: firstStart(new Date(), dayIn(tz), (day) => zonedDayBoundaryToUtc(day, tz, false)) };
    await this.writeKey(exec, branchId, SWITCH_KEY, JSON.stringify(next));
    return next;
  }

  private publicSwitch(sw: CashSwitch) {
    const on = switchIsOn(sw);
    return { on, on_at: on ? sw.on_at : null, start_at: sw.start_at };
  }

  /**
   * The control person's page (and the owner's view of it). It is always
   * open: he sees every cashier but NOT the system's cash (cash = null): he
   * writes the bono lines and what he counted first, and sees the system's
   * amount only in the answer to "I received it". The owner always sees the
   * amounts.
   */
  async today() {
    this.assertReceiver();
    const branchId = requireBranchId();
    const sw = await this.ensureStart(db, branchId, parseSwitch(await this.readKey(db, branchId, SWITCH_KEY)));
    const records = parseRecords(await this.readKey(db, branchId, RECORDS_KEY));
    const since = Date.now() - 24 * 3_600_000;
    const recent = records.filter((r) => Date.parse(r.at) >= since).reverse();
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
    let clean: ReturnType<typeof cleanReceive>;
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

    const result = await db.transaction(async (tx) => {
      // Lock both keys so two taps can't take the same cash twice.
      for (const key of [SWITCH_KEY, RECORDS_KEY]) {
        await tx
          .insert(systemSettings)
          .values({ ...tenantInsert(), key, value: key === RECORDS_KEY ? "[]" : "{}" })
          .onConflictDoNothing();
      }
      const sw = await this.ensureStart(
        tx as unknown as typeof db,
        branchId,
        parseSwitch(await this.readKey(tx, branchId, SWITCH_KEY, true)),
      );
      const records = parseRecords(await this.readKey(tx, branchId, RECORDS_KEY, true));
      const list = await this.cashiers(tx, branchId, sw, records);
      const row = list.find((c) => c.cashier_id === cashierId);
      if (!row) throw new BadRequestException("This cashier was not found.");

      const record: CashRecord = {
        id: randomUUID(),
        cashier_id: cashierId,
        cashier_name: row.name,
        system_cash: row.cash,
        received: clean.amount,
        bono: clean.bono,
        bonos: clean.bonos,
        at: new Date().toISOString(),
        by_id: t?.userId ?? null,
        by_name: byName ?? t?.username ?? null,
        note: clean.note,
      };
      await this.writeKey(tx as unknown as typeof db, branchId, RECORDS_KEY, serializeRecords([...records, record]));

      const left = list.filter((c) => c.cashier_id !== cashierId && c.cash > 0).length;
      return { record: withDiff(record), all_done: left === 0 };
    });

    // The owner and the F&B manager hear about every handover at once.
    const r = result.record;
    const tail =
      r.difference < 0
        ? `Cash ${formatETB(-r.difference)} short`
        : r.difference > 0
          ? `Cash ${formatETB(r.difference)} over`
          : "All match.";
    await this.tellWatchers({
      kind: "cash_in",
      title: `${r.by_name ?? "Control person"} took ${formatETB(r.received)} cash from ${r.cashier_name || "a cashier"}`,
      body: `Bono ${bonoAlertText(r.bono, r.bonos)} · System ${formatETB(r.system_cash)} · ${tail}`,
      key: `n:cash_in:${r.id}`,
    });
    return result;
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
   * the owner's Expenses (so Profit counts it); the owner and the F&B manager
   * get an alert.
   */
  async addExpense(body: any) {
    this.assertReceiver();
    requireBranchId();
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

    await this.tellWatchers({
      kind: "expense",
      title: `${byName ?? "Control person"} paid ${formatETB(clean.birr + clean.cents / 100)}`,
      body: `For: ${clean.what}`,
      key: `n:expense:${row.id}`,
    });
    return { ...expenseDto(row), edits: [] };
  }

  /** Where today's work started (a café open past midnight is still on yesterday). */
  private async workDayStart(branchId: string) {
    const tz = await resolveBranchTimezone(branchId);
    return new Date(firstStart(new Date(), dayIn(tz), (day) => zonedDayBoundaryToUtc(day, tz, false)));
  }

  /**
   * The control person fixes an expense he wrote wrong: only his own, only
   * today's. What it was before is kept, and the owner and the F&B manager get
   * an alert with the old and the new.
   */
  async updateExpense(id: string, body: any) {
    this.assertReceiver();
    const branchId = requireBranchId();
    let clean: { what: string; birr: number; cents: number };
    try {
      clean = cleanExpense(body);
    } catch (e) {
      if (e instanceof CashInInputError) throw new BadRequestException(e.message);
      throw e;
    }
    if (!/^[0-9a-f-]{36}$/i.test(String(id ?? ""))) throw new NotFoundException("This expense was not found.");
    const t = getTenant();
    const [old] = await db
      .select()
      .from(expenses)
      .where(and(eq(expenses.id, id), eq(expenses.branch_id, branchId), isNull(expenses.deleted_at)))
      .limit(1);
    if (!old) throw new NotFoundException("This expense was not found.");
    if (!this.isOwner()) {
      if (old.recorded_by !== t?.userId) throw new ForbiddenException("You can change only the expenses you wrote.");
      if ((old.created_at ?? old.expense_date) < (await this.workDayStart(branchId))) {
        throw new ForbiddenException("You can change only today's expenses.");
      }
    }
    const before = expenseDto(old);
    const after = round2(clean.birr + clean.cents / 100);
    if (before.what === clean.what && before.amount === after) {
      return { ...before, edits: editsOf(parseEdits(await this.readKey(db, branchId, EDITS_KEY)), old.id) };
    }

    const byName = await this.myName();
    const edit: ExpenseEdit = {
      expense_id: old.id,
      at: new Date().toISOString(),
      by_name: byName,
      old_what: before.what,
      old_amount: before.amount,
    };
    const { row, edits } = await db.transaction(async (tx) => {
      const [saved] = await tx
        .update(expenses)
        .set({
          description: clean.what,
          amount: clean.birr,
          amount_cents: clean.cents,
          version: sql`${expenses.version} + 1`,
          updated_at: new Date(),
        })
        .where(eq(expenses.id, old.id))
        .returning();
      await tx
        .insert(systemSettings)
        .values({ ...tenantInsert(), key: EDITS_KEY, value: "[]" })
        .onConflictDoNothing();
      const all = [...parseEdits(await this.readKey(tx, branchId, EDITS_KEY, true)), edit];
      await this.writeKey(tx as unknown as typeof db, branchId, EDITS_KEY, serializeEdits(all));
      return { row: saved, edits: all };
    });

    await this.tellWatchers({
      kind: "expense",
      title: `${byName ?? "Control person"} changed an expense`,
      body: `Was: ${before.what} ${formatETB(before.amount)}. Now: ${clean.what} ${formatETB(after)}`,
      key: `n:expense-edit:${old.id}:${edit.at}`,
    });
    return { ...expenseDto(row), edits: editsOf(edits, row.id) };
  }

  /**
   * Owner and F&B manager: every expense the control person wrote in a time
   * window (newest first), with what each one was before any change.
   */
  async controlExpenses(from?: string, to?: string) {
    this.assertWatcher();
    const branchId = requireBranchId();
    const { start, end } = await this.window(branchId, from, to);
    const where = [eq(expenses.branch_id, branchId), isNull(expenses.deleted_at), eq(users.role, CONTROL_ROLE)];
    if (start) where.push(gte(expenses.created_at, start));
    if (end) where.push(lte(expenses.created_at, end));
    const rows = await db
      .select({ e: expenses })
      .from(expenses)
      .innerJoin(users, eq(users.id, expenses.recorded_by))
      .where(and(...where))
      .orderBy(desc(expenses.created_at))
      .limit(500);
    const edits = parseEdits(await this.readKey(db, branchId, EDITS_KEY));
    const list = rows.map(({ e }) => ({ ...expenseDto(e), by_name: e.recorded_by_name, edits: editsOf(edits, e.id) }));
    return { expenses: list, total: round2(list.reduce((s, x) => s + x.amount, 0)) };
  }

  /** A YYYY-MM-DD from/to window in the branch's own days (a missing end = open). */
  private async window(branchId: string, from?: string, to?: string) {
    const tz = await resolveBranchTimezone(branchId);
    const DAY = /^\d{4}-\d{2}-\d{2}$/;
    return {
      start: from && DAY.test(from) ? zonedDayBoundaryToUtc(from, tz, false) : null,
      end: to && DAY.test(to) ? zonedDayBoundaryToUtc(to, tz, true) : null,
    };
  }

  /** The expenses I wrote today (this working day), newest first, with the total. */
  async myExpenses() {
    this.assertReceiver();
    const branchId = requireBranchId();
    const t = getTenant();
    const since = await this.workDayStart(branchId);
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
    const edits = parseEdits(await this.readKey(db, branchId, EDITS_KEY));
    const list = rows.map((r) => ({ ...expenseDto(r), edits: editsOf(edits, r.id) }));
    return { expenses: list, total: round2(list.reduce((s, e) => s + e.amount, 0)) };
  }

  /** Owner and F&B manager: every handover in a time window (newest first) with totals. */
  async history(from?: string, to?: string) {
    this.assertWatcher();
    const branchId = requireBranchId();
    const w = await this.window(branchId, from, to);
    const start = w.start?.getTime() ?? 0;
    const end = w.end?.getTime() ?? Infinity;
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

/** "3,000 ETB (1 kilo × 12, Tibs × 5)", or only the lines, or "0 ETB". */
function bonoAlertText(total: number | null, lines: CashRecord["bonos"]) {
  const list = bonoLinesText(lines);
  if (total == null) return list || formatETB(0);
  return list ? `${formatETB(total)} (${list})` : formatETB(total);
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

/** What one expense was before each change, oldest first. */
function editsOf(all: ExpenseEdit[], id: string) {
  return all
    .filter((e) => e.expense_id === id)
    .map((e) => ({ at: e.at, by_name: e.by_name, old_what: e.old_what, old_amount: e.old_amount }));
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
