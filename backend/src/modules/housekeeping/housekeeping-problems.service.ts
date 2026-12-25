import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { and, asc, desc, eq, inArray, isNull, lt, or } from "drizzle-orm";
import { db } from "../../db/drizzle";
import {
  housekeepingJobs,
  housekeepingPhotos,
  housekeepingProblems,
  housekeepingProblemSteps,
  users,
} from "../../db/tables";
import { getTenant, requireBranchId, tenantInsert } from "../../common/tenant/tenant-context";
import { leadsCleaning, usesCleaningProblems } from "../../common/permissions/role-rules";
import { normalizeRole } from "../../common/permissions/roles";
import { MAX_IMAGE_BYTES, sniffImage } from "../customer/branch-images.service";
import { NotificationsService, personName, type StaffMember } from "../notifications/notifications.service";
import { cleanText } from "./housekeeping.service";

// Cleaning problems with a photo. The owner, a manager, a supervisor or a
// housekeeper sees a place that is not clean, takes a photo, writes where it
// is and sends it to one of the others. That person cleans it and sends it
// back as clean (a photo is their choice), or passes it on. Each step rings
// the bell of the person it is for.

export type ProblemStepKind = "sent" | "passed" | "cleaned" | "not_clean";

/** How many cleaned problems we send with the list. */
const CLEAN_LIMIT = 60;
const OPEN_LIMIT = 200;
/** A photo nobody used (the person closed the page) is thrown away after this. */
const LOOSE_PHOTO_MS = 24 * 3600_000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LINK = "/dashboard/housekeeping";

type Problem = typeof housekeepingProblems.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

@Injectable()
export class HousekeepingProblemsService {
  constructor(private readonly notes: NotificationsService) {}

  private role() {
    return normalizeRole(getTenant()?.role);
  }

  /** May this person send and get problems at all? */
  canUse(): boolean {
    return usesCleaningProblems(this.role());
  }

  private isLead(): boolean {
    return leadsCleaning(this.role());
  }

  private me(): string {
    const id = getTenant()?.userId;
    if (!id || !this.canUse()) {
      throw new ForbiddenException("Only the owner, managers, supervisors and housekeepers can use this page.");
    }
    return id;
  }

  /** Everyone a problem can be sent to at this branch. */
  private async people(): Promise<StaffMember[]> {
    const t = getTenant();
    const staff = await this.notes.staffOf(String(t?.businessId), requireBranchId());
    return staff.filter((p) => p.isOwner || usesCleaningProblems(p.role));
  }

  private async receiver(id: unknown, me: string): Promise<StaffMember> {
    const person = typeof id === "string" ? (await this.people()).find((p) => p.id === id) : undefined;
    if (!person) throw new BadRequestException("Choose who to send it to.");
    if (person.id === me) throw new BadRequestException("Choose another person, not yourself.");
    return person;
  }

  /** May I see this one? Leads see all; a housekeeper what they sent, got or worked on. */
  private async mySteps(problemIds: string[], me: string, client: Pick<Tx, "select"> = db): Promise<Set<string>> {
    if (!problemIds.length) return new Set();
    const rows = await client
      .select({ id: housekeepingProblemSteps.problem_id })
      .from(housekeepingProblemSteps)
      .where(
        and(
          inArray(housekeepingProblemSteps.problem_id, problemIds),
          or(eq(housekeepingProblemSteps.by_user, me), eq(housekeepingProblemSteps.to_user, me)),
        ),
      );
    return new Set(rows.map((r) => r.id));
  }

  /** The problem, locked, so two people tapping at once can't both change it. */
  private async lock(tx: Tx, id: string, me: string): Promise<Problem> {
    const [row] = UUID.test(id)
      ? await tx
          .select()
          .from(housekeepingProblems)
          .where(
            and(
              eq(housekeepingProblems.id, id),
              eq(housekeepingProblems.branch_id, requireBranchId()),
              isNull(housekeepingProblems.removed_at),
            ),
          )
          .for("update")
      : [];
    if (!row || (!this.isLead() && !(await this.mySteps([id], me, tx)).has(id))) {
      throw new NotFoundException("We couldn't find this problem. It may be taken back already.");
    }
    return row;
  }

  /** Save one step and join its photo to it. */
  private async addStep(
    tx: Tx,
    problemId: string,
    kind: ProblemStepKind,
    me: string,
    to: string | null,
    note: string | null,
    photoId: unknown,
  ) {
    const [step] = await tx
      .insert(housekeepingProblemSteps)
      .values({ ...tenantInsert(), problem_id: problemId, kind, by_user: me, to_user: to, note })
      .returning();
    if (photoId !== undefined && photoId !== null && photoId !== "") {
      // Only a photo this person just uploaded here and has not used yet.
      const used =
        typeof photoId === "string" && UUID.test(photoId)
          ? await tx
              .update(housekeepingPhotos)
              .set({ step_id: step.id })
              .where(
                and(
                  eq(housekeepingPhotos.id, photoId),
                  eq(housekeepingPhotos.branch_id, requireBranchId()),
                  eq(housekeepingPhotos.uploaded_by, me),
                  isNull(housekeepingPhotos.step_id),
                ),
              )
              .returning({ id: housekeepingPhotos.id })
          : [];
      if (!used.length) throw new BadRequestException("We couldn't find the photo. Please take it again.");
    }
    return step;
  }

  /** Ring the bell (and the phone) of the people this step is for. */
  private async tell(
    to: Array<string | null>,
    me: string,
    stepId: string,
    problemId: string,
    title: (by: string) => string,
    note: string | null,
  ) {
    const t = getTenant();
    const [who] = await db.select().from(users).where(eq(users.id, me)).limit(1);
    const by = who ? personName(who) : "Someone";
    await this.notes.push(
      to.filter((id) => id !== me),
      {
        businessId: t?.businessId ?? null,
        branchId: requireBranchId(),
        kind: "housekeeping",
        title: title(by),
        body: note,
        link: `${LINK}?problem=${problemId}`,
        key: `hk-problem:${stepId}`,
      },
    );
  }

  // ─── Photos ────────────────────────────────────────────────────────────

  async savePhoto(body: unknown) {
    const me = this.me();
    const buf = Buffer.isBuffer(body) ? body : null;
    const mime = buf ? sniffImage(buf) : null;
    if (!buf || !mime) throw new BadRequestException("Choose a JPG, PNG or WebP picture.");
    if (buf.length > MAX_IMAGE_BYTES) throw new BadRequestException("That picture is too big. Choose one under 2 MB.");
    await db
      .delete(housekeepingPhotos)
      .where(
        and(
          eq(housekeepingPhotos.branch_id, requireBranchId()),
          isNull(housekeepingPhotos.step_id),
          lt(housekeepingPhotos.created_at, new Date(Date.now() - LOOSE_PHOTO_MS)),
        ),
      );
    const [row] = await db
      .insert(housekeepingPhotos)
      .values({ ...tenantInsert(), uploaded_by: me, mime, data: buf.toString("base64"), bytes: buf.length })
      .returning({ id: housekeepingPhotos.id });
    return row;
  }

  async photo(id: string): Promise<{ mime: string; bytes: Buffer }> {
    const me = this.me();
    const [row] = UUID.test(id)
      ? await db
          .select({
            mime: housekeepingPhotos.mime,
            data: housekeepingPhotos.data,
            problem: housekeepingProblems.id,
          })
          .from(housekeepingPhotos)
          .innerJoin(housekeepingProblemSteps, eq(housekeepingPhotos.step_id, housekeepingProblemSteps.id))
          .innerJoin(housekeepingProblems, eq(housekeepingProblemSteps.problem_id, housekeepingProblems.id))
          .where(
            and(
              eq(housekeepingPhotos.id, id),
              eq(housekeepingPhotos.branch_id, requireBranchId()),
              isNull(housekeepingProblems.removed_at),
            ),
          )
          .limit(1)
      : [];
    if (!row || (!this.isLead() && !(await this.mySteps([row.problem], me)).has(row.problem))) {
      throw new NotFoundException("We couldn't find the photo.");
    }
    return { mime: row.mime, bytes: Buffer.from(row.data, "base64") };
  }

  // ─── The list ──────────────────────────────────────────────────────────

  async list() {
    const me = this.me();
    const lead = this.isLead();
    const branchId = requireBranchId();

    // A housekeeper: only problems they sent, got or worked on.
    const mine = lead
      ? undefined
      : inArray(
          housekeepingProblems.id,
          db
            .select({ id: housekeepingProblemSteps.problem_id })
            .from(housekeepingProblemSteps)
            .where(
              and(
                eq(housekeepingProblemSteps.branch_id, branchId),
                or(eq(housekeepingProblemSteps.by_user, me), eq(housekeepingProblemSteps.to_user, me)),
              ),
            ),
        );
    const rowsOf = (status: "open" | "clean", limit: number) =>
      db
        .select()
        .from(housekeepingProblems)
        .where(
          and(
            eq(housekeepingProblems.branch_id, branchId),
            eq(housekeepingProblems.status, status),
            isNull(housekeepingProblems.removed_at),
            mine,
          ),
        )
        .orderBy(desc(housekeepingProblems.updated_at))
        .limit(limit);

    const [open, clean, people, jobPlaces, usedPlaces] = await Promise.all([
      rowsOf("open", OPEN_LIMIT),
      rowsOf("clean", CLEAN_LIMIT),
      this.people(),
      db
        .selectDistinct({ place: housekeepingJobs.place })
        .from(housekeepingJobs)
        .where(and(eq(housekeepingJobs.branch_id, branchId), isNull(housekeepingJobs.removed_at))),
      db
        .select({ place: housekeepingProblems.place })
        .from(housekeepingProblems)
        .where(and(eq(housekeepingProblems.branch_id, branchId), isNull(housekeepingProblems.removed_at)))
        .orderBy(desc(housekeepingProblems.created_at))
        .limit(100),
    ]);

    const ids = [...open, ...clean].map((p) => p.id);
    const steps = ids.length
      ? await db
          .select()
          .from(housekeepingProblemSteps)
          .where(inArray(housekeepingProblemSteps.problem_id, ids))
          .orderBy(asc(housekeepingProblemSteps.created_at))
      : [];
    const photos = steps.length
      ? await db
          .select({ id: housekeepingPhotos.id, step: housekeepingPhotos.step_id })
          .from(housekeepingPhotos)
          .where(
            inArray(
              housekeepingPhotos.step_id,
              steps.map((s) => s.id),
            ),
          )
      : [];
    const photoOf = new Map(photos.map((p) => [p.step, p.id]));

    // Names of everyone in the steps, also people who left since.
    const userIds = [...new Set(steps.flatMap((s) => [s.by_user, s.to_user]).filter((x): x is string => !!x))];
    const names = new Map(
      (userIds.length ? await db.select().from(users).where(inArray(users.id, userIds)) : []).map((u) => [u.id, personName(u)]),
    );
    const nameOf = (id: string | null) => (id ? (names.get(id) ?? null) : null);

    const toDto = (p: Problem) => ({
      id: p.id,
      place: p.place,
      status: p.status as "open" | "clean",
      sent_by: nameOf(p.sent_by),
      sent_to: nameOf(p.sent_to),
      sent_to_id: p.sent_to,
      for_me: p.sent_to === me,
      by_me: p.sent_by === me,
      created_at: p.created_at,
      cleaned_at: p.cleaned_at,
      can_clean: p.status === "open" && (lead || p.sent_to === me),
      can_pass: p.status === "open" && lead,
      can_send_back: p.status === "clean" && (lead || p.sent_by === me),
      can_remove: p.status === "open" && (lead || p.sent_by === me),
      steps: steps
        .filter((s) => s.problem_id === p.id)
        .map((s) => ({
          id: s.id,
          kind: s.kind as ProblemStepKind,
          by: nameOf(s.by_user),
          to: nameOf(s.to_user),
          note: s.note,
          photo_id: photoOf.get(s.id) ?? null,
          at: s.created_at,
        })),
    });

    // Places already used, each once however it was typed.
    const places = new Map<string, string>();
    for (const { place } of [...usedPlaces, ...jobPlaces]) {
      if (place && !places.has(place.toLowerCase())) places.set(place.toLowerCase(), place);
    }

    return {
      open: open.map(toDto),
      clean: clean.map(toDto),
      people: people
        .filter((p) => p.id !== me)
        .map((p) => ({ id: p.id, name: p.name, role: p.isOwner ? "owner" : p.role })),
      places: [...places.values()].slice(0, 20),
    };
  }

  // ─── Steps ─────────────────────────────────────────────────────────────

  async send(input: any) {
    const me = this.me();
    const place = cleanText(input?.place, 80);
    if (!place) throw new BadRequestException("Write the place.");
    const note = cleanText(input?.note, 500);
    if (!note && !input?.photo_id) throw new BadRequestException("Take a photo or write what is wrong.");
    const to = await this.receiver(input?.to, me);

    const { problem, step } = await db.transaction(async (tx) => {
      const [problem] = await tx
        .insert(housekeepingProblems)
        .values({ ...tenantInsert(), place, sent_by: me, sent_to: to.id })
        .returning();
      const step = await this.addStep(tx, problem.id, "sent", me, to.id, note, input?.photo_id);
      return { problem, step };
    });
    await this.tell([to.id], me, step.id, problem.id, (by) => `Please clean: ${place} (from ${by})`, note);
    return { id: problem.id };
  }

  /** Give it to someone else (the owner sent it to a supervisor, say). */
  async pass(id: string, input: any) {
    const me = this.me();
    if (!this.isLead()) {
      throw new ForbiddenException("Only the owner, a manager or a supervisor can give this to someone else.");
    }
    const to = await this.receiver(input?.to, me);
    const note = cleanText(input?.note, 500);
    const { problem, step } = await db.transaction(async (tx) => {
      const problem = await this.lock(tx, id, me);
      if (problem.status !== "open") throw new ConflictException("This place is already cleaned.");
      if (problem.sent_to === to.id) throw new BadRequestException("This person already has it.");
      await tx
        .update(housekeepingProblems)
        .set({ sent_to: to.id, updated_at: new Date() })
        .where(eq(housekeepingProblems.id, id));
      return { problem, step: await this.addStep(tx, id, "passed", me, to.id, note, input?.photo_id) };
    });
    await this.tell([to.id], me, step.id, id, (by) => `Please clean: ${problem.place} (from ${by})`, note);
    return { id };
  }

  /** It is clean now: tell the person who sent it, and whoever passed it on. */
  async cleaned(id: string, input: any) {
    const me = this.me();
    const note = cleanText(input?.note, 500);
    const { problem, step, senders } = await db.transaction(async (tx) => {
      const problem = await this.lock(tx, id, me);
      if (problem.status !== "open") throw new ConflictException("This place is already cleaned.");
      if (!this.isLead() && problem.sent_to !== me) {
        throw new ForbiddenException("Only the person who has it can say it is clean.");
      }
      const before = await tx
        .select({ by: housekeepingProblemSteps.by_user, kind: housekeepingProblemSteps.kind })
        .from(housekeepingProblemSteps)
        .where(eq(housekeepingProblemSteps.problem_id, id));
      const now = new Date();
      await tx
        .update(housekeepingProblems)
        .set({ status: "clean", cleaned_at: now, updated_at: now })
        .where(eq(housekeepingProblems.id, id));
      return {
        problem,
        step: await this.addStep(tx, id, "cleaned", me, null, note, input?.photo_id),
        senders: before.filter((s) => s.kind !== "cleaned").map((s) => s.by),
      };
    });
    await this.tell([problem.sent_by, ...senders], me, step.id, id, (by) => `Cleaned: ${problem.place} (by ${by})`, note);
    return { id };
  }

  /** The person who checks says it is still not clean: back to the same person. */
  async notClean(id: string, input: any) {
    const me = this.me();
    const note = cleanText(input?.note, 500);
    const { problem, step } = await db.transaction(async (tx) => {
      const problem = await this.lock(tx, id, me);
      if (problem.status !== "clean") throw new ConflictException("This place is not marked clean yet.");
      if (!this.isLead() && problem.sent_by !== me) {
        throw new ForbiddenException("Only the person who sent it, or a manager, can send it back.");
      }
      await tx
        .update(housekeepingProblems)
        .set({ status: "open", cleaned_at: null, updated_at: new Date() })
        .where(eq(housekeepingProblems.id, id));
      return { problem, step: await this.addStep(tx, id, "not_clean", me, problem.sent_to, note, input?.photo_id) };
    });
    await this.tell([problem.sent_to], me, step.id, id, (by) => `Not clean yet: ${problem.place} (from ${by})`, note);
    return { id };
  }

  /** Sent by mistake. */
  async remove(id: string) {
    const me = this.me();
    await db.transaction(async (tx) => {
      const problem = await this.lock(tx, id, me);
      if (problem.status !== "open") throw new ConflictException("This place is already cleaned.");
      if (!this.isLead() && problem.sent_by !== me) {
        throw new ForbiddenException("Only the person who sent it, or a manager, can take it back.");
      }
      const now = new Date();
      await tx
        .update(housekeepingProblems)
        .set({ removed_at: now, updated_at: now })
        .where(eq(housekeepingProblems.id, id));
    });
    return { id };
  }
}
