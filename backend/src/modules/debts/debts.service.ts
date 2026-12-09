import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { debtEntries, debtPeople, users } from "../../db/tables";
import { getTenant, requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";

// Debts (እዳ): people who take now and pay later. What a person owes is
// always worked out from their history (debts − payments), never stored.

export type DebtKind = "debt" | "payment";

const MAX_AMOUNT = 10_000_000;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** + for a debt, − for a payment. */
const signed = (kind: string, amount: unknown) =>
  (kind === "payment" ? -1 : 1) * Number(amount ?? 0);

type DbClient = Pick<typeof db, "select">;

@Injectable()
export class DebtsService {
  /** Debts are money matters: the owner (and business admins) only. */
  private assertOwner() {
    if (!isAllAccessRole(getTenant()?.role)) {
      throw new ForbiddenException("Only the owner can see and change debts.");
    }
  }

  private async findPerson(id: string, client: DbClient = db, lock = false) {
    let q = client
      .select()
      .from(debtPeople)
      .where(and(eq(debtPeople.id, id), eq(debtPeople.branch_id, requireBranchId())))
      .limit(1);
    if (lock) q = (q as any).for("update");
    const [row] = await q;
    if (!row) throw new NotFoundException("We couldn't find this person.");
    return row;
  }

  private async owesOf(personId: string, client: DbClient = db, exceptEntryId?: string) {
    const conditions = [eq(debtEntries.person_id, personId)];
    if (exceptEntryId) conditions.push(ne(debtEntries.id, exceptEntryId));
    const [r] = await client
      .select({
        owes: sql<number>`coalesce(sum(case when ${debtEntries.kind} = 'payment' then -${debtEntries.amount} else ${debtEntries.amount} end), 0)::float8`,
      })
      .from(debtEntries)
      .where(and(...conditions));
    return round2(Number(r?.owes ?? 0));
  }

  private cleanText(value: unknown, max: number) {
    if (typeof value !== "string") return null;
    const t = value.trim().replace(/\s+/g, " ");
    return t ? t.slice(0, max) : null;
  }

  private cleanAmount(value: unknown) {
    const n = round2(Number(value));
    if (!Number.isFinite(n) || n <= 0) throw new BadRequestException("Enter an amount more than 0.");
    if (n > MAX_AMOUNT) throw new BadRequestException("This amount is too big. Check it again.");
    return n;
  }

  /**
   * When it happened. No date or today = now. An earlier day (to write down
   * old debts) = midday that day. Days after today are refused.
   */
  private cleanDate(value: unknown) {
    if (value == null || value === "") return new Date();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
    if (!m) throw new BadRequestException("Pick a date from the calendar.");
    const day = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12));
    if (Number.isNaN(day.getTime())) throw new BadRequestException("Pick a date from the calendar.");
    const now = new Date();
    const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12);
    // One day of room for owners east of UTC, whose "today" starts earlier.
    if (day.getTime() > todayUtc + 86_400_000) {
      throw new BadRequestException("The date can't be after today.");
    }
    if (day.getTime() >= todayUtc) return now;
    return day;
  }

  // ─── List ──────────────────────────────────────────────────────────────

  /** Everyone in the list with what they owe, plus totals. */
  async list(sinceIso?: string) {
    this.assertOwner();
    const branchId = requireBranchId();
    const since = sinceIso && !Number.isNaN(Date.parse(sinceIso)) ? new Date(sinceIso).getTime() : null;

    const people = await db
      .select()
      .from(debtPeople)
      .where(eq(debtPeople.branch_id, branchId))
      .orderBy(asc(debtPeople.name));

    const entries = await db
      .select({
        person_id: debtEntries.person_id,
        kind: debtEntries.kind,
        amount: debtEntries.amount,
        entry_date: debtEntries.entry_date,
      })
      .from(debtEntries)
      .where(eq(debtEntries.branch_id, branchId))
      .orderBy(asc(debtEntries.entry_date), asc(debtEntries.created_at));

    type Acc = {
      owes: number;
      owing_since: Date | null;
      last_debt_at: Date | null;
      last_payment_at: Date | null;
      paid_since: number;
      took_since: number;
      entries: number;
    };
    const acc = new Map<string, Acc>();
    for (const e of entries) {
      const a =
        acc.get(e.person_id) ??
        { owes: 0, owing_since: null, last_debt_at: null, last_payment_at: null, paid_since: 0, took_since: 0, entries: 0 };
      const before = a.owes;
      a.owes = round2(a.owes + signed(e.kind, e.amount));
      a.entries += 1;
      // "Owes since": the day they last went from owing nothing to owing.
      if (before <= 0 && a.owes > 0) a.owing_since = e.entry_date;
      if (a.owes <= 0) a.owing_since = null;
      const inRange = since != null && e.entry_date.getTime() >= since;
      if (e.kind === "payment") {
        a.last_payment_at = e.entry_date;
        if (inRange) a.paid_since = round2(a.paid_since + Number(e.amount));
      } else {
        a.last_debt_at = e.entry_date;
        if (inRange) a.took_since = round2(a.took_since + Number(e.amount));
      }
      acc.set(e.person_id, a);
    }

    const rows = people
      .map((p) => {
        const a = acc.get(p.id);
        return {
          id: p.id,
          name: p.name,
          phone: p.phone,
          note: p.note,
          is_active: p.is_active,
          owes: a?.owes ?? 0,
          owing_since: a?.owing_since ?? null,
          last_debt_at: a?.last_debt_at ?? null,
          last_payment_at: a?.last_payment_at ?? null,
          paid_since: a?.paid_since ?? 0,
          took_since: a?.took_since ?? 0,
          entries: a?.entries ?? 0,
          created_at: p.created_at,
        };
      })
      // Removed people leave the list unless they still owe.
      .filter((p) => p.is_active || p.owes !== 0)
      // Who owes most first; then everyone else by name.
      .sort((a, b) => b.owes - a.owes || a.name.localeCompare(b.name));

    const owing = rows.filter((p) => p.owes > 0);
    return {
      people: rows,
      totals: {
        owed: round2(owing.reduce((s, p) => s + p.owes, 0)),
        people_owing: owing.length,
        paid_since: round2(rows.reduce((s, p) => s + p.paid_since, 0)),
        took_since: round2(rows.reduce((s, p) => s + p.took_since, 0)),
      },
    };
  }

  // ─── One person ────────────────────────────────────────────────────────

  /** A person and their full history, newest first, with what they owed after each line. */
  async getPerson(id: string) {
    this.assertOwner();
    const person = await this.findPerson(id);
    const rows = await db
      .select({
        id: debtEntries.id,
        kind: debtEntries.kind,
        amount: debtEntries.amount,
        note: debtEntries.note,
        entry_date: debtEntries.entry_date,
        created_at: debtEntries.created_at,
        by_name: users.name,
        by_first: users.first_name,
        by_last: users.last_name,
        by_username: users.username,
      })
      .from(debtEntries)
      .leftJoin(users, eq(debtEntries.created_by, users.id))
      .where(eq(debtEntries.person_id, id))
      .orderBy(asc(debtEntries.entry_date), asc(debtEntries.created_at));

    let owes = 0;
    const entries = rows.map((r) => {
      owes = round2(owes + signed(r.kind, r.amount));
      const full = [r.by_first, r.by_last].filter(Boolean).join(" ").trim();
      return {
        id: r.id,
        kind: r.kind as DebtKind,
        amount: Number(r.amount),
        note: r.note,
        entry_date: r.entry_date,
        created_at: r.created_at,
        by: full || r.by_name || r.by_username || null,
        owes_after: owes,
      };
    });

    return {
      person: { id: person.id, name: person.name, phone: person.phone, note: person.note, is_active: person.is_active },
      owes,
      took_total: round2(rows.filter((r) => r.kind !== "payment").reduce((s, r) => s + Number(r.amount), 0)),
      paid_total: round2(rows.filter((r) => r.kind === "payment").reduce((s, r) => s + Number(r.amount), 0)),
      entries: entries.reverse(),
    };
  }

  private async assertNameFree(name: string, exceptId?: string) {
    const conditions = [
      eq(debtPeople.branch_id, requireBranchId()),
      eq(debtPeople.is_active, true),
      sql`lower(${debtPeople.name}) = ${name.toLowerCase()}`,
    ];
    if (exceptId) conditions.push(ne(debtPeople.id, exceptId));
    const [same] = await db.select({ id: debtPeople.id }).from(debtPeople).where(and(...conditions)).limit(1);
    if (same) {
      throw new BadRequestException(
        "Someone with this name is already in the list. Add something to tell them apart, like where they work.",
      );
    }
  }

  async createPerson(input: any) {
    this.assertOwner();
    const name = this.cleanText(input?.name, 120);
    if (!name) throw new BadRequestException("Enter the person's name.");
    await this.assertNameFree(name);
    const [person] = await db
      .insert(debtPeople)
      .values({
        ...tenantInsert(),
        name,
        phone: this.cleanText(input?.phone, 30),
        note: this.cleanText(input?.note, 500),
      })
      .returning();
    return person;
  }

  async updatePerson(id: string, input: any) {
    this.assertOwner();
    await this.findPerson(id);
    const patch: Partial<typeof debtPeople.$inferInsert> = { updated_at: new Date() };
    if (input?.name !== undefined) {
      const name = this.cleanText(input.name, 120);
      if (!name) throw new BadRequestException("Enter the person's name.");
      await this.assertNameFree(name, id);
      patch.name = name;
    }
    if (input?.phone !== undefined) patch.phone = this.cleanText(input.phone, 30);
    if (input?.note !== undefined) patch.note = this.cleanText(input.note, 500);
    const [person] = await db.update(debtPeople).set(patch).where(eq(debtPeople.id, id)).returning();
    return person;
  }

  /** Take a person off the list. Only when they owe nothing; their history stays. */
  async removePerson(id: string) {
    this.assertOwner();
    await this.findPerson(id);
    const owes = await this.owesOf(id);
    if (owes > 0) {
      throw new BadRequestException(`They still owe ${owes} ETB. Take the payment first.`);
    }
    await db.update(debtPeople).set({ is_active: false, updated_at: new Date() }).where(eq(debtPeople.id, id));
    return { id };
  }

  // ─── Debts and payments ────────────────────────────────────────────────

  /** Write down that a person took something (debt) or paid back (payment). */
  async addEntry(personId: string, input: any) {
    this.assertOwner();
    const kind = input?.kind === "payment" ? "payment" : input?.kind === "debt" ? "debt" : null;
    if (!kind) throw new BadRequestException("Choose: they took, or they paid.");
    const amount = this.cleanAmount(input?.amount);
    const entryDate = this.cleanDate(input?.date);
    const note = this.cleanText(input?.note, 300);

    return db.transaction(async (tx) => {
      // Lock the person so two payments at once can't both pass the check.
      const person = await this.findPerson(personId, tx, true);
      const owes = await this.owesOf(personId, tx);

      if (kind === "payment") {
        if (owes <= 0) throw new BadRequestException("They don't owe anything.");
        if (amount > owes + 0.001) {
          throw new BadRequestException(`They only owe ${owes} ETB. Enter ${owes} or less.`);
        }
      }

      const [entry] = await tx
        .insert(debtEntries)
        .values({
          ...tenantInsert(),
          person_id: personId,
          kind,
          amount: String(amount),
          note,
          entry_date: entryDate,
          created_by: getTenant()?.userId ?? null,
        })
        .returning();

      // A removed person who takes again comes back to the list.
      if (!person.is_active) {
        await tx.update(debtPeople).set({ is_active: true, updated_at: new Date() }).where(eq(debtPeople.id, personId));
      }

      return { entry, owes: round2(owes + signed(kind, amount)) };
    });
  }

  /** Remove a line written by mistake. */
  async removeEntry(entryId: string) {
    this.assertOwner();
    return db.transaction(async (tx) => {
      const [entry] = await tx
        .select()
        .from(debtEntries)
        .where(and(eq(debtEntries.id, entryId), eq(debtEntries.branch_id, requireBranchId())))
        .limit(1);
      if (!entry) throw new NotFoundException("We couldn't find this line. It may be removed already.");
      await this.findPerson(entry.person_id, tx, true);

      // Without this line, would they have paid back more than they took?
      const owes = await this.owesOf(entry.person_id, tx, entryId);
      if (owes < 0) {
        throw new BadRequestException(
          "Without this line they would have paid more than they took. Remove the payment first.",
        );
      }

      await tx.delete(debtEntries).where(eq(debtEntries.id, entryId));
      return { id: entryId, owes };
    });
  }
}
