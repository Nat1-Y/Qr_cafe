// Housekeeping: the cafe cleaning list. The owner and managers keep the list;
// cleaning staff tap Done once a day (or once a week) for each job; a Done
// can be taken back by the person who did it or a manager; the history shows
// who did what and which every-day jobs were missed.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { housekeepingDone, housekeepingJobs, users } from "../src/db/tables";
import { addDays, weekStartOf } from "../src/modules/housekeeping/housekeeping.service";
import { todayInZone, zonedDayBoundaryToUtc } from "../src/common/time/branch-timezone";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
let owner: string;
let ownerB: string;
let manager: string;
let cleaner: string;
let cleaner2: string;
const http = () => request(app.getHttpServer());
const TZ = "Africa/Addis_Ababa";

const as = (token: string, f: BranchFixture = A) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${token}`).set("X-Branch-Id", f.branchId).set("X-Device-Token", f.deviceToken);

async function person(f: BranchFixture, role: string, name: string, branch = true) {
  const username = `hk-${role}-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: f.businessId,
    branch_id: branch ? f.branchId : null,
    name,
    username,
    password_hash: await hash("hk-pass-1234", 4),
    role,
    is_active: true,
  });
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", f.deviceToken)
    .send({ username, password: "hk-pass-1234" })
    .expect(201);
  return res.body.token.access_token as string;
}

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  B = await seedBranch();
  owner = await person(A, "owner", "Owner A", false);
  ownerB = await person(B, "owner", "Owner B", false);
  manager = await person(A, "admin", "Manager A");
  cleaner = await person(A, "housekeeping", "Almaz Cleaner");
  cleaner2 = await person(A, "housekeeping", "Sara Cleaner");
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("week and day helpers", () => {
  it("finds the Monday of a week", () => {
    expect(weekStartOf("2026-12-09")).toBe("2026-12-07"); // Wednesday
    expect(weekStartOf("2026-12-07")).toBe("2026-12-07"); // Monday
    expect(weekStartOf("2026-12-13")).toBe("2026-12-07"); // Sunday
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("Housekeeping", () => {
  let toilets: string;
  let windows: string;

  it("starts empty; the starting list is added once", async () => {
    const empty = await as(owner)(http().get("/api/housekeeping")).expect(200);
    expect(empty.body.data).toMatchObject({ jobs: [], can_manage: true, totals: { done: 0, total: 0 } });

    const first = await as(owner)(http().post("/api/housekeeping/jobs/starter")).send({}).expect(201);
    expect(first.body.data.added).toBeGreaterThan(5);
    const again = await as(owner)(http().post("/api/housekeeping/jobs/starter")).send({}).expect(201);
    expect(again.body.data.added).toBe(0);

    const list = (await as(owner)(http().get("/api/housekeeping")).expect(200)).body.data;
    expect(list.jobs.length).toBe(first.body.data.added);
    toilets = list.jobs.find((j: any) => j.name === "Clean the toilets").id;
    windows = list.jobs.find((j: any) => j.how_often === "week").id;
  });

  it("only the owner and managers change the list", async () => {
    const res = await as(manager)(http().post("/api/housekeeping/jobs"))
      .send({ name: "  Polish the  door handles ", place: "Front door", how_often: "day" })
      .expect(201);
    expect(res.body.data.job).toMatchObject({ name: "Polish the door handles", place: "Front door", how_often: "day" });

    await as(cleaner)(http().post("/api/housekeeping/jobs")).send({ name: "Nap" }).expect(403);
    await as(cleaner)(http().put(`/api/housekeeping/jobs/${toilets}`)).send({ name: "x" }).expect(403);
    await as(cleaner)(http().delete(`/api/housekeeping/jobs/${toilets}`)).expect(403);
    await as(cleaner)(http().post("/api/housekeeping/jobs/starter")).send({}).expect(403);

    const seen = (await as(cleaner)(http().get("/api/housekeeping")).expect(200)).body.data;
    expect(seen.can_manage).toBe(false);
    expect(seen.jobs.some((j: any) => j.name === "Polish the door handles")).toBe(true);
  });

  it("checks what is written", async () => {
    await as(owner)(http().post("/api/housekeeping/jobs")).send({ name: "   " }).expect(400);
    await as(owner)(http().post("/api/housekeeping/jobs")).send({ name: "Mop", how_often: "month" }).expect(400);
    // Same job in the same place twice is refused; another place is fine.
    await as(owner)(http().post("/api/housekeeping/jobs")).send({ name: "clean the TOILETS", place: "toilets" }).expect(400);
    await as(owner)(http().post("/api/housekeeping/jobs")).send({ name: "Clean the toilets", place: "Staff room" }).expect(201);
  });

  it("a job is done once a day, and shows who did it", async () => {
    const done = await as(cleaner)(http().post(`/api/housekeeping/jobs/${toilets}/done`)).send({}).expect(201);
    expect(done.body.data.done.job_id).toBe(toilets);

    const twice = await as(cleaner2)(http().post(`/api/housekeeping/jobs/${toilets}/done`)).send({}).expect(409);
    expect(twice.body.message).toContain("Almaz Cleaner already did this job today");

    const list = (await as(cleaner2)(http().get("/api/housekeeping")).expect(200)).body.data;
    const job = list.jobs.find((j: any) => j.id === toilets);
    expect(job.done).toMatchObject({ by: "Almaz Cleaner", can_undo: false });
    expect(list.totals.done).toBe(1);
    expect(list.totals.day_done).toBe(1);

    // The person who did it can take it back…
    const mine = (await as(cleaner)(http().get("/api/housekeeping")).expect(200)).body.data.jobs.find(
      (j: any) => j.id === toilets,
    );
    expect(mine.done.can_undo).toBe(true);
    await as(cleaner2)(http().delete(`/api/housekeeping/done/${mine.done.id}`)).expect(403);
    await as(cleaner)(http().delete(`/api/housekeeping/done/${mine.done.id}`)).expect(200);
    // …and then anyone can do it again.
    await as(cleaner2)(http().post(`/api/housekeeping/jobs/${toilets}/done`)).send({}).expect(201);
  });

  it("a manager can take back anyone's Done", async () => {
    const list = (await as(manager)(http().get("/api/housekeeping")).expect(200)).body.data;
    const job = list.jobs.find((j: any) => j.id === toilets);
    expect(job.done.can_undo).toBe(true);
    await as(manager)(http().delete(`/api/housekeeping/done/${job.done.id}`)).expect(200);
    await as(cleaner)(http().post(`/api/housekeeping/jobs/${toilets}/done`)).send({}).expect(201);
  });

  it("a weekly job stays done for the whole week", async () => {
    const today = todayInZone(TZ);
    const monday = weekStartOf(today);
    // Done on Monday morning of this week (or earlier today when today is Monday).
    const at = new Date(Math.min(zonedDayBoundaryToUtc(monday, TZ, false).getTime() + 60_000, Date.now() - 1000));
    await db.insert(housekeepingDone).values({ business_id: A.businessId, branch_id: A.branchId, job_id: windows, done_at: at });
    await as(cleaner)(http().post(`/api/housekeeping/jobs/${windows}/done`)).send({}).expect(409);
    const job = (await as(cleaner)(http().get("/api/housekeeping")).expect(200)).body.data.jobs.find(
      (j: any) => j.id === windows,
    );
    expect(job.done).not.toBeNull();
  });

  it("yesterday's Done does not count for today", async () => {
    const yesterday = addDays(todayInZone(TZ), -1);
    const [mop] = await db
      .insert(housekeepingJobs)
      .values({
        business_id: A.businessId,
        branch_id: A.branchId,
        name: "Old mop job",
        created_at: zonedDayBoundaryToUtc(addDays(yesterday, -3), TZ, false),
      })
      .returning();
    await db.insert(housekeepingDone).values({
      business_id: A.businessId,
      branch_id: A.branchId,
      job_id: mop.id,
      done_at: new Date(zonedDayBoundaryToUtc(yesterday, TZ, false).getTime() + 10 * 3600_000),
    });
    const job = (await as(cleaner)(http().get("/api/housekeeping")).expect(200)).body.data.jobs.find(
      (j: any) => j.id === mop.id,
    );
    expect(job.done).toBeNull();
    await as(cleaner)(http().post(`/api/housekeeping/jobs/${mop.id}/done`)).send({}).expect(201);
  });

  it("history shows who did what, and what was missed", async () => {
    const res = await as(cleaner)(http().get("/api/housekeeping/history?days=3")).expect(200);
    const h = res.body.data;
    expect(h.days.map((d: any) => d.day)).toEqual([h.today, addDays(h.today, -1), addDays(h.today, -2)]);

    const today = h.days[0];
    expect(today.missed).toEqual([]); // the day is not over yet
    expect(today.done.some((l: any) => l.name === "Clean the toilets" && l.by === "Almaz Cleaner")).toBe(true);

    const yesterday = h.days[1];
    expect(yesterday.done.map((l: any) => l.name)).toContain("Old mop job");
    // Jobs added today were not on yesterday's list, so they are not "missed".
    expect(yesterday.day_total).toBe(1);
    expect(yesterday.day_done).toBe(1);
    expect(yesterday.missed).toEqual([]);

    const before = h.days[2];
    expect(before.missed.map((m: any) => m.name)).toEqual(["Old mop job"]);
    expect(h.totals.missed).toBe(1);

    await as(cleaner)(http().get("/api/housekeeping/history?from=2026-01-10&to=2026-01-01")).expect(400);
    await as(cleaner)(http().get("/api/housekeeping/history?from=2020-01-01&to=2026-01-01")).expect(400);
  });

  it("moves jobs and removes them; history keeps their names", async () => {
    const before = (await as(owner)(http().get("/api/housekeeping")).expect(200)).body.data.jobs.map((j: any) => j.id);
    await as(owner)(http().put(`/api/housekeeping/jobs/${before[1]}/move`)).send({ direction: "up" }).expect(200);
    const after = (await as(owner)(http().get("/api/housekeeping")).expect(200)).body.data.jobs.map((j: any) => j.id);
    expect(after.slice(0, 2)).toEqual([before[1], before[0]]);
    await as(owner)(http().put(`/api/housekeeping/jobs/${before[1]}/move`)).send({ direction: "sideways" }).expect(400);

    await as(owner)(http().delete(`/api/housekeeping/jobs/${toilets}`)).expect(200);
    const list = (await as(cleaner)(http().get("/api/housekeeping")).expect(200)).body.data;
    expect(list.jobs.some((j: any) => j.id === toilets)).toBe(false);
    await as(cleaner)(http().post(`/api/housekeeping/jobs/${toilets}/done`)).send({}).expect(404);

    const h = (await as(owner)(http().get("/api/housekeeping/history")).expect(200)).body.data;
    expect(h.days).toHaveLength(7);
    expect(h.days[0].done.some((l: any) => l.name === "Clean the toilets")).toBe(true);
    const [row] = await db.select().from(housekeepingJobs).where(eq(housekeepingJobs.id, toilets));
    expect(row.removed_at).not.toBeNull();
  });

  it("each branch sees only its own list", async () => {
    const other = (await as(ownerB, B)(http().get("/api/housekeeping")).expect(200)).body.data;
    expect(other.jobs).toEqual([]);
    await as(ownerB, B)(http().post(`/api/housekeeping/jobs/${windows}/done`)).send({}).expect(404);
    await as(ownerB, B)(http().put(`/api/housekeeping/jobs/${windows}`)).send({ name: "Hacked" }).expect(404);
    const line = (await as(owner)(http().get("/api/housekeeping")).expect(200)).body.data.jobs.find(
      (j: any) => j.id === windows,
    ).done;
    await as(ownerB, B)(http().delete(`/api/housekeeping/done/${line.id}`)).expect(404);
  });

  it("the owner can switch Housekeeping off for a role", async () => {
    await as(owner)(http().put("/api/role-permissions/cafe_waiter"))
      .send({ permissions: { housekeeping: { read: false, write: false, update: false, delete: false } } })
      .expect((r) => {
        if (r.status >= 300) throw new Error(`role-permissions update failed: ${r.status} ${JSON.stringify(r.body)}`);
      });
    const waiter = await person(A, "cafe_waiter", "Waiter Hk");
    await as(waiter)(http().get("/api/housekeeping")).expect(403);
  });
});
