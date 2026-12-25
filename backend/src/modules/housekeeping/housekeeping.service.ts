import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { and, asc, desc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { db } from "../../db/drizzle";
import { housekeepingDone, housekeepingJobs, users } from "../../db/tables";
import { getTenant, requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";
import { isAllAccessRole } from "../../common/permissions/permissions.constants";
import { normalizeRole } from "../../common/permissions/roles";
import {
  resolveBranchTimezone,
  todayInZone,
  zonedDayBoundaryToUtc,
} from "../../common/time/branch-timezone";

// Housekeeping: the cafe's cleaning list. The owner or a manager keeps the
// list; anyone with the Housekeeping permission taps "Done" on a job.
// A "day" job is done for today when it has a line today (branch time);
// a "week" job when it has a line since Monday.

export type HowOften = "day" | "week";

/** The starting list an owner can add in one tap. */
export const STARTER_JOBS: { name: string; place: string; how_often: HowOften }[] = [
  { name: "Wipe tables and chairs", place: "Guest area", how_often: "day" },
  { name: "Sweep and mop the floor", place: "Guest area", how_often: "day" },
  { name: "Clean the toilets", place: "Toilets", how_often: "day" },
  { name: "Wash hands sink and refill soap", place: "Toilets", how_often: "day" },
  { name: "Clean the kitchen floor", place: "Kitchen", how_often: "day" },
  { name: "Clean the coffee machine", place: "Bar", how_often: "day" },
  { name: "Empty the bins", place: "Everywhere", how_often: "day" },
  { name: "Wash the windows", place: "Guest area", how_often: "week" },
  { name: "Clean inside the fridges", place: "Kitchen", how_often: "week" },
];

/** Most jobs one branch can have on its list. */
const MAX_JOBS = 100;
/** Longest history we send at once. */
const MAX_HISTORY_DAYS = 92;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

// Roles that may change the list (besides owners). Floor staff only tick jobs.
const MANAGER_ROLES = new Set(["admin", "fb_manager", "supervisor"]);

type DbClient = Pick<typeof db, "select">;

/** "YYYY-MM-DD" plus `n` days. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The Monday on or before `day` ("YYYY-MM-DD"). */
export function weekStartOf(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(day, -((weekday + 6) % 7));
}

/** Clean a name or place: trimmed, single spaces, cut to `max`. Empty → null. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const t = value.trim().replace(/\s+/g, " ");
  return t ? t.slice(0, max) : null;
}

export function cleanHowOften(value: unknown): HowOften {
  if (value === undefined || value === null || value === "" || value === "day") return "day";
  if (value === "week") return "week";
  throw new BadRequestException("Choose how often: every day or every week.");
}

const personName = (r: {
  by_name?: string | null;
  by_first?: string | null;
  by_last?: string | null;
  by_username?: string | null;
}) => [r.by_first, r.by_last].filter(Boolean).join(" ").trim() || r.by_name || r.by_username || null;

@Injectable()
export class HousekeepingService {
  /** Owners, business admins, managers, food & drinks managers and supervisors keep the list. */
  canManage(): boolean {
    const role = getTenant()?.role;
    if (!role) return false;
    return isAllAccessRole(role) || MANAGER_ROLES.has(normalizeRole(role));
  }

  private assertManager() {
    if (!this.canManage()) {
      throw new ForbiddenException("Only the owner, a manager or a supervisor can change the cleaning list.");
    }
  }

  /** Today, this week and their start times, in the branch's own time. */
  private async period(branchId: string) {
    const tz = await resolveBranchTimezone(branchId);
    const today = todayInZone(tz);
    const weekStart = weekStartOf(today);
    return {
      tz,
      today,
      weekStart,
      dayFrom: zonedDayBoundaryToUtc(today, tz, false),
      weekFrom: zonedDayBoundaryToUtc(weekStart, tz, false),
    };
  }

  private async findJob(id: string, client: DbClient = db, lock = false) {
    let q = client
      .select()
      .from(housekeepingJobs)
      .where(
        and(
          eq(housekeepingJobs.id, id),
          eq(housekeepingJobs.branch_id, requireBranchId()),
          isNull(housekeepingJobs.removed_at),
        ),
      )
      .limit(1);
    if (lock) q = (q as any).for("update");
    const [row] = await q;
    if (!row) throw new NotFoundException("We couldn't find this job. It may be removed already.");
    return row;
  }

  private async assertNameFree(name: string, place: string | null, exceptId?: string) {
    const conditions = [
      eq(housekeepingJobs.branch_id, requireBranchId()),
      isNull(housekeepingJobs.removed_at),
      sql`lower(${housekeepingJobs.name}) = ${name.toLowerCase()}`,
      sql`lower(coalesce(${housekeepingJobs.place}, '')) = ${(place ?? "").toLowerCase()}`,
    ];
    if (exceptId) conditions.push(ne(housekeepingJobs.id, exceptId));
    const [same] = await db
      .select({ id: housekeepingJobs.id })
      .from(housekeepingJobs)
      .where(and(...conditions))
      .limit(1);
    if (same) throw new BadRequestException("This job is already on the list.");
  }

  // ─── Today ─────────────────────────────────────────────────────────────

  /** The list with what is done today (day jobs) or this week (week jobs). */
  async today() {
    const branchId = requireBranchId();
    const p = await this.period(branchId);

    const jobs = await db
      .select()
      .from(housekeepingJobs)
      .where(and(eq(housekeepingJobs.branch_id, branchId), isNull(housekeepingJobs.removed_at)))
      .orderBy(asc(housekeepingJobs.sort_order), asc(housekeepingJobs.created_at));

    // Every line since Monday covers both kinds (a day always starts on or after Monday).
    const lines = jobs.length
      ? await db
          .select({
            id: housekeepingDone.id,
            job_id: housekeepingDone.job_id,
            done_at: housekeepingDone.done_at,
            note: housekeepingDone.note,
            done_by: housekeepingDone.done_by,
            by_name: users.name,
            by_first: users.first_name,
            by_last: users.last_name,
            by_username: users.username,
          })
          .from(housekeepingDone)
          .leftJoin(users, eq(housekeepingDone.done_by, users.id))
          .where(and(eq(housekeepingDone.branch_id, branchId), gte(housekeepingDone.done_at, p.weekFrom)))
          .orderBy(desc(housekeepingDone.done_at))
      : [];

    const me = getTenant()?.userId ?? null;
    const manage = this.canManage();
    const list = jobs.map((j) => {
      const from = j.how_often === "week" ? p.weekFrom : p.dayFrom;
      // Newest line inside this job's period.
      const line = lines.find((l) => l.job_id === j.id && l.done_at.getTime() >= from.getTime());
      return {
        id: j.id,
        name: j.name,
        place: j.place,
        how_often: j.how_often as HowOften,
        done: line
          ? {
              id: line.id,
              at: line.done_at,
              by: personName(line),
              note: line.note,
              // Who may take the tick back: the person who did it, or a manager.
              can_undo: manage || (me != null && line.done_by === me),
            }
          : null,
      };
    });

    const done = list.filter((j) => j.done).length;
    return {
      today: p.today,
      week_start: p.weekStart,
      can_manage: manage,
      jobs: list,
      totals: {
        done,
        total: list.length,
        day_done: list.filter((j) => j.how_often === "day" && j.done).length,
        day_total: list.filter((j) => j.how_often === "day").length,
        week_done: list.filter((j) => j.how_often === "week" && j.done).length,
        week_total: list.filter((j) => j.how_often === "week").length,
      },
    };
  }

  // ─── Done / undo ───────────────────────────────────────────────────────

  /** Someone finished a job. Once per day (or week) for each job. */
  async markDone(jobId: string, input: any) {
    const note = cleanText(input?.note, 300);
    const branchId = requireBranchId();
    const p = await this.period(branchId);

    return db.transaction(async (tx) => {
      // Lock the job so two people tapping at once can't both save it.
      const job = await this.findJob(jobId, tx, true);
      const from = job.how_often === "week" ? p.weekFrom : p.dayFrom;
      const [already] = await tx
        .select({
          id: housekeepingDone.id,
          by_name: users.name,
          by_first: users.first_name,
          by_last: users.last_name,
          by_username: users.username,
        })
        .from(housekeepingDone)
        .leftJoin(users, eq(housekeepingDone.done_by, users.id))
        .where(and(eq(housekeepingDone.job_id, jobId), gte(housekeepingDone.done_at, from)))
        .limit(1);
      if (already) {
        const who = personName(already);
        const when = job.how_often === "week" ? "this week" : "today";
        throw new ConflictException(
          who ? `${who} already did this job ${when}.` : `This job is already done ${when}.`,
        );
      }

      const [line] = await tx
        .insert(housekeepingDone)
        .values({
          ...tenantInsert(),
          job_id: jobId,
          done_by: getTenant()?.userId ?? null,
          note,
        })
        .returning();
      return line;
    });
  }

  /** Take a tick back (tapped by mistake). The person who did it, or a manager. */
  async undoDone(lineId: string) {
    const [line] = await db
      .select()
      .from(housekeepingDone)
      .where(and(eq(housekeepingDone.id, lineId), eq(housekeepingDone.branch_id, requireBranchId())))
      .limit(1);
    if (!line) throw new NotFoundException("We couldn't find this. It may be taken back already.");
    const me = getTenant()?.userId ?? null;
    if (!this.canManage() && (me == null || line.done_by !== me)) {
      throw new ForbiddenException("Only the person who did it, or a manager, can take this back.");
    }
    await db.delete(housekeepingDone).where(eq(housekeepingDone.id, lineId));
    return { id: lineId };
  }

  // ─── The list ──────────────────────────────────────────────────────────

  private async countJobs(branchId: string) {
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(housekeepingJobs)
      .where(and(eq(housekeepingJobs.branch_id, branchId), isNull(housekeepingJobs.removed_at)));
    return Number(r?.n ?? 0);
  }

  private async nextSortOrder(branchId: string) {
    const [r] = await db
      .select({ n: sql<number>`coalesce(max(${housekeepingJobs.sort_order}), 0)::int` })
      .from(housekeepingJobs)
      .where(and(eq(housekeepingJobs.branch_id, branchId), isNull(housekeepingJobs.removed_at)));
    return Number(r?.n ?? 0) + 1;
  }

  async createJob(input: any) {
    this.assertManager();
    const branchId = requireBranchId();
    const name = cleanText(input?.name, 120);
    if (!name) throw new BadRequestException("Write what must be cleaned.");
    const place = cleanText(input?.place, 80);
    const howOften = cleanHowOften(input?.how_often);
    if ((await this.countJobs(branchId)) >= MAX_JOBS) {
      throw new BadRequestException(`The list can have up to ${MAX_JOBS} jobs. Remove some first.`);
    }
    await this.assertNameFree(name, place);
    const [job] = await db
      .insert(housekeepingJobs)
      .values({
        ...tenantInsert(),
        name,
        place,
        how_often: howOften,
        sort_order: await this.nextSortOrder(branchId),
      })
      .returning();
    return job;
  }

  /** Add the starting list. Jobs already on the list are skipped. */
  async addStarterJobs() {
    this.assertManager();
    const branchId = requireBranchId();
    const existing = await db
      .select({ name: housekeepingJobs.name, place: housekeepingJobs.place })
      .from(housekeepingJobs)
      .where(and(eq(housekeepingJobs.branch_id, branchId), isNull(housekeepingJobs.removed_at)));
    const key = (name: string, place: string | null) => `${name.toLowerCase()}|${(place ?? "").toLowerCase()}`;
    const have = new Set(existing.map((e) => key(e.name, e.place)));
    const missing = STARTER_JOBS.filter((j) => !have.has(key(j.name, j.place)));
    const room = Math.max(0, MAX_JOBS - existing.length);
    const toAdd = missing.slice(0, room);
    if (toAdd.length === 0) return { added: 0 };
    let order = await this.nextSortOrder(branchId);
    await db.insert(housekeepingJobs).values(
      toAdd.map((j) => ({ ...tenantInsert(), ...j, sort_order: order++ })),
    );
    return { added: toAdd.length };
  }

  async updateJob(id: string, input: any) {
    this.assertManager();
    const job = await this.findJob(id);
    const patch: Partial<typeof housekeepingJobs.$inferInsert> = { updated_at: new Date() };
    let name = job.name;
    let place = job.place;
    if (input?.name !== undefined) {
      const n = cleanText(input.name, 120);
      if (!n) throw new BadRequestException("Write what must be cleaned.");
      name = patch.name = n;
    }
    if (input?.place !== undefined) place = patch.place = cleanText(input.place, 80);
    if (input?.how_often !== undefined) patch.how_often = cleanHowOften(input.how_often);
    if (patch.name !== undefined || patch.place !== undefined) await this.assertNameFree(name, place, id);
    const [updated] = await db.update(housekeepingJobs).set(patch).where(eq(housekeepingJobs.id, id)).returning();
    return updated;
  }

  /** Take a job off the list. Its history stays. */
  async removeJob(id: string) {
    this.assertManager();
    await this.findJob(id);
    await db
      .update(housekeepingJobs)
      .set({ removed_at: new Date(), updated_at: new Date() })
      .where(eq(housekeepingJobs.id, id));
    return { id };
  }

  /** Move a job one place up or down the list. */
  async moveJob(id: string, direction: unknown) {
    this.assertManager();
    if (direction !== "up" && direction !== "down") {
      throw new BadRequestException("Choose up or down.");
    }
    const branchId = requireBranchId();
    await this.findJob(id);
    return db.transaction(async (tx) => {
      const jobs = await tx
        .select({ id: housekeepingJobs.id })
        .from(housekeepingJobs)
        .where(and(eq(housekeepingJobs.branch_id, branchId), isNull(housekeepingJobs.removed_at)))
        .orderBy(asc(housekeepingJobs.sort_order), asc(housekeepingJobs.created_at))
        .for("update");
      const ids = jobs.map((j) => j.id);
      const at = ids.indexOf(id);
      const to = direction === "up" ? at - 1 : at + 1;
      if (at < 0 || to < 0 || to >= ids.length) return { moved: false };
      [ids[at], ids[to]] = [ids[to], ids[at]];
      // Write the whole order again, so old ties can't confuse it.
      for (let i = 0; i < ids.length; i++) {
        await tx.update(housekeepingJobs).set({ sort_order: i + 1 }).where(eq(housekeepingJobs.id, ids[i]));
      }
      return { moved: true };
    });
  }

  // ─── History ───────────────────────────────────────────────────────────

  /**
   * Each day from `from` to `to` (branch time, newest first; default: the last
   * `lastDays` days, 7 if not given): the jobs done,
   * who did them, and the every-day jobs nobody did.
   */
  async history(fromDay?: string, toDay?: string, lastDays?: unknown) {
    const branchId = requireBranchId();
    const p = await this.period(branchId);
    const to = toDay && DAY_RE.test(toDay) ? (toDay > p.today ? p.today : toDay) : p.today;
    const count = Math.min(MAX_HISTORY_DAYS, Math.max(1, Math.floor(Number(lastDays)) || 7));
    const from = fromDay && DAY_RE.test(fromDay) ? fromDay : addDays(to, -(count - 1));
    if (from > to) throw new BadRequestException("The first day must be before the last day.");
    if (addDays(from, MAX_HISTORY_DAYS - 1) < to) {
      throw new BadRequestException(`Pick ${MAX_HISTORY_DAYS} days or fewer.`);
    }
    const fromUtc = zonedDayBoundaryToUtc(from, p.tz, false);
    const toUtc = zonedDayBoundaryToUtc(to, p.tz, true);

    // Jobs that were on the list at some time in these days (removed ones too).
    const jobs = await db
      .select()
      .from(housekeepingJobs)
      .where(
        and(
          eq(housekeepingJobs.branch_id, branchId),
          lte(housekeepingJobs.created_at, toUtc),
          sql`(${housekeepingJobs.removed_at} is null or ${housekeepingJobs.removed_at} > ${fromUtc.toISOString()})`,
        ),
      )
      .orderBy(asc(housekeepingJobs.sort_order), asc(housekeepingJobs.created_at));

    const lines = await db
      .select({
        id: housekeepingDone.id,
        job_id: housekeepingDone.job_id,
        done_at: housekeepingDone.done_at,
        note: housekeepingDone.note,
        by_name: users.name,
        by_first: users.first_name,
        by_last: users.last_name,
        by_username: users.username,
      })
      .from(housekeepingDone)
      .leftJoin(users, eq(housekeepingDone.done_by, users.id))
      .where(
        and(
          eq(housekeepingDone.branch_id, branchId),
          gte(housekeepingDone.done_at, fromUtc),
          lte(housekeepingDone.done_at, toUtc),
        ),
      )
      .orderBy(asc(housekeepingDone.done_at));

    const jobById = new Map(jobs.map((j) => [j.id, j]));
    // Lines of removed jobs outside the window still need a name.
    const unknown = [...new Set(lines.map((l) => l.job_id).filter((id) => !jobById.has(id)))];
    if (unknown.length) {
      const more = await db.select().from(housekeepingJobs).where(inArray(housekeepingJobs.id, unknown));
      for (const j of more) jobById.set(j.id, j);
    }

    const days: {
      day: string;
      done: { id: string; job_id: string; name: string; place: string | null; at: Date; by: string | null; note: string | null }[];
      missed: { id: string; name: string; place: string | null }[];
      day_total: number;
      day_done: number;
    }[] = [];

    for (let day = to; day >= from; day = addDays(day, -1)) {
      const start = zonedDayBoundaryToUtc(day, p.tz, false).getTime();
      const end = zonedDayBoundaryToUtc(day, p.tz, true).getTime();
      const dayLines = lines.filter((l) => l.done_at.getTime() >= start && l.done_at.getTime() <= end);
      // Every-day jobs that were on the list that day.
      const dayJobs = jobs.filter(
        (j) =>
          j.how_often === "day" &&
          j.created_at.getTime() <= end &&
          (j.removed_at == null || j.removed_at.getTime() > end),
      );
      const doneIds = new Set(dayLines.map((l) => l.job_id));
      // Today is not over yet: what is left is "to do", not "missed".
      const missed = day === p.today ? [] : dayJobs.filter((j) => !doneIds.has(j.id));
      days.push({
        day,
        done: dayLines.map((l) => {
          const j = jobById.get(l.job_id);
          return {
            id: l.id,
            job_id: l.job_id,
            name: j?.name ?? "Job",
            place: j?.place ?? null,
            at: l.done_at,
            by: personName(l),
            note: l.note,
          };
        }),
        missed: missed.map((j) => ({ id: j.id, name: j.name, place: j.place })),
        day_total: dayJobs.length,
        day_done: dayJobs.filter((j) => doneIds.has(j.id)).length,
      });
    }

    return {
      from,
      to,
      today: p.today,
      days,
      totals: {
        done: lines.length,
        missed: days.reduce((s, d) => s + d.missed.length, 0),
      },
    };
  }
}
