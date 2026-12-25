// Cleaning problems: the owner, a manager, a supervisor or a housekeeper sends
// a place that is not clean (with a photo) to one of the others; that person
// passes it on, or cleans it and sends it back, with or without a photo.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { housekeepingPhotos, notifications, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
type Person = { id: string; token: string; f: BranchFixture };
let owner: Person, manager: Person, supervisor: Person, cleaner: Person, cleaner2: Person, waiter: Person, fb: Person, ownerB: Person;
const http = () => request(app.getHttpServer());

const as = (p: Person) => (r: request.Test) =>
  r.set("Authorization", `Bearer ${p.token}`).set("X-Branch-Id", p.f.branchId).set("X-Device-Token", p.f.deviceToken);

async function person(f: BranchFixture, role: string, name: string, branch = true): Promise<Person> {
  const username = `hp-${role}-${randomUUID().slice(0, 8)}`;
  const [u] = await db
    .insert(users)
    .values({
      business_id: f.businessId,
      branch_id: branch ? f.branchId : null,
      name,
      username,
      password_hash: await hash("hp-pass-1234", 4),
      role,
      is_active: true,
    })
    .returning();
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", f.deviceToken)
    .send({ username, password: "hp-pass-1234" })
    .expect(201);
  return { id: u.id, token: res.body.token.access_token, f };
}

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
const photo = async (p: Person) =>
  (await as(p)(http().post("/api/housekeeping/photos")).set("Content-Type", "image/jpeg").send(JPEG).expect(201)).body.data.id as string;
const list = async (p: Person) => (await as(p)(http().get("/api/housekeeping/problems")).expect(200)).body.data;
const step = (p: Person, id: string, what: string, body: object = {}) =>
  as(p)(http().post(`/api/housekeeping/problems/${id}/${what}`)).send(body);
const send = (p: Person, body: object) => as(p)(http().post("/api/housekeeping/problems")).send(body);
const alertsOf = async (p: Person, problem: string) =>
  (
    await db
      .select({ title: notifications.title, body: notifications.body })
      .from(notifications)
      .where(and(eq(notifications.user_id, p.id), eq(notifications.link, `/dashboard/housekeeping?problem=${problem}`)))
      .orderBy(notifications.created_at)
  ).map((n) => n.title);

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  B = await seedBranch();
  owner = await person(A, "owner", "Owner A", false);
  manager = await person(A, "admin", "Manager A");
  supervisor = await person(A, "supervisor", "Hana Super");
  cleaner = await person(A, "housekeeping", "Almaz Cleaner");
  cleaner2 = await person(A, "housekeeping", "Sara Cleaner");
  waiter = await person(A, "cafe_waiter", "Waiter A");
  fb = await person(A, "fb_manager", "Fb A");
  ownerB = await person(B, "owner", "Owner B", false);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Supervisor role", () => {
  it("can be given to new staff, has Housekeeping and none of the money", async () => {
    await as(owner)(http().post("/api/auth/register"))
      .send({ full_name: "New Super", username: `sup${randomUUID().slice(0, 6)}`, role: "supervisor", pin: "4821", password: "4821" })
      .expect((r) => {
        if (r.status >= 300) throw new Error(`${r.status} ${JSON.stringify(r.body)}`);
      });
    const { permissions } = (await as(supervisor)(http().get("/api/role-permissions/me")).expect(200)).body.data;
    expect(permissions.housekeeping).toMatchObject({ read: true, write: true });
    for (const r of ["payments", "reports", "orders", "staff", "settings"]) expect(permissions[r].read).toBe(false);
    await as(supervisor)(http().get("/api/expenses")).expect(403);
  });
  it("keeps the cleaning list like a manager", async () => {
    await as(supervisor)(http().post("/api/housekeeping/jobs")).send({ name: "Mop", place: "Hall" }).expect(201);
    expect((await as(supervisor)(http().get("/api/housekeeping")).expect(200)).body.data.can_manage).toBe(true);
  });
});

describe("Cleaning problems", () => {
  it("lists exactly the four roles to send to, never yourself", async () => {
    const d = await list(owner);
    const roles = new Set(d.people.map((p: any) => p.role));
    expect([...roles].sort()).toEqual(["admin", "housekeeping", "supervisor"]);
    expect(d.people.some((p: any) => p.id === owner.id)).toBe(false);
    expect((await list(cleaner)).people.some((p: any) => p.role === "owner")).toBe(true);
    expect(d.places).toContain("Hall");
  });

  it("goes owner → supervisor → housekeeper → clean → not clean → clean", async () => {
    const before = await photo(owner);
    const id = (await send(owner, { place: "  Toilet  2 ", note: "Floor is wet", photo_id: before, to: supervisor.id }).expect(201)).body.data.id;
    expect(await alertsOf(supervisor, id)).toEqual(["Please clean: Toilet 2 (from Owner A)"]);
    // Not hers yet: the housekeeper sees neither the problem nor the photo.
    expect((await list(cleaner)).open).toEqual([]);
    await as(cleaner)(http().get(`/api/housekeeping/photos/${before}`)).expect(404);
    await step(cleaner, id, "cleaned").expect(404);

    await step(supervisor, id, "pass", { to: cleaner.id, note: "Now please" }).expect(201);
    expect(await alertsOf(cleaner, id)).toHaveLength(1);
    const got = (await list(cleaner)).open[0];
    expect(got).toMatchObject({ id, place: "Toilet 2", for_me: true, sent_by: "Owner A", sent_to: "Almaz Cleaner", can_clean: true, can_pass: false, can_remove: false });
    const pic = await as(cleaner)(http().get(`/api/housekeeping/photos/${before}`)).expect(200);
    expect(pic.headers["content-type"]).toContain("image/jpeg");
    expect(Buffer.compare(pic.body, JPEG)).toBe(0);
    expect((await list(cleaner2)).open).toEqual([]);

    const after = await photo(cleaner);
    await step(cleaner, id, "cleaned", { photo_id: after, note: "Dry now" }).expect(201);
    await step(cleaner, id, "cleaned").expect(409);
    // The owner who sent it and the supervisor who passed it on both hear it.
    expect(await alertsOf(owner, id)).toEqual(["Cleaned: Toilet 2 (by Almaz Cleaner)"]);
    expect(await alertsOf(supervisor, id)).toContain("Cleaned: Toilet 2 (by Almaz Cleaner)");

    await step(owner, id, "not-clean", { note: "Look behind the door" }).expect(201);
    expect(await alertsOf(cleaner, id)).toContain("Not clean yet: Toilet 2 (from Owner A)");
    // The second time without any photo or note.
    await step(cleaner, id, "cleaned").expect(201);

    const done = (await list(manager)).clean.find((p: any) => p.id === id);
    expect(done.steps.map((s: any) => s.kind)).toEqual(["sent", "passed", "cleaned", "not_clean", "cleaned"]);
    expect(done.steps[0].photo_id).toBe(before);
    expect(done.steps[2]).toMatchObject({ photo_id: after, note: "Dry now", by: "Almaz Cleaner" });
    expect(done.steps[4].photo_id).toBeNull();
  });

  it("a housekeeper can send one up to the supervisor, and take back a mistake", async () => {
    const id = (await send(cleaner, { place: "Kitchen", note: "The tap leaks", to: supervisor.id }).expect(201)).body.data.id;
    await step(cleaner, id, "cleaned").expect(403);
    await step(cleaner, id, "pass", { to: cleaner2.id }).expect(403);
    await as(cleaner2)(http().delete(`/api/housekeeping/problems/${id}`)).expect(404);
    await as(cleaner)(http().delete(`/api/housekeeping/problems/${id}`)).expect(200);
    expect((await list(supervisor)).open.some((p: any) => p.id === id)).toBe(false);
  });

  it("checks what is sent", async () => {
    await send(owner, { place: "", note: "x", to: cleaner.id }).expect(400);
    await send(owner, { place: "Bar", to: cleaner.id }).expect(400);
    await send(owner, { place: "Bar", note: "x" }).expect(400);
    await send(owner, { place: "Bar", note: "x", to: owner.id }).expect(400);
    await send(owner, { place: "Bar", note: "x", to: waiter.id }).expect(400);
    await send(owner, { place: "Bar", note: "x", to: ownerB.id }).expect(400);
    // Someone else's photo, or one already used.
    const theirs = await photo(cleaner);
    await send(owner, { place: "Bar", photo_id: theirs, to: cleaner.id }).expect(400);
    const mine = await photo(owner);
    await send(owner, { place: "Bar", photo_id: mine, to: cleaner.id }).expect(201);
    await send(owner, { place: "Bar", photo_id: mine, to: cleaner.id }).expect(400);
    // Nothing half saved after a refused one.
    expect((await list(owner)).open.filter((p: any) => p.place === "Bar")).toHaveLength(1);
    await as(owner)(http().post("/api/housekeeping/photos")).set("Content-Type", "image/jpeg").send(Buffer.from("not a photo")).expect(400);
    await step(owner, "not-an-id", "cleaned").expect(404);
  });

  it("two people tapping at once: only one is saved", async () => {
    const id = (await send(owner, { place: "Stairs", note: "Dust", to: cleaner.id }).expect(201)).body.data.id;
    const codes = (await Promise.all([step(cleaner, id, "cleaned"), step(supervisor, id, "cleaned")])).map((r) => r.status);
    expect(codes.sort()).toEqual([201, 409]);
  });

  it("is closed to other roles and other businesses", async () => {
    for (const p of [waiter, fb]) {
      await as(p)(http().get("/api/housekeeping/problems")).expect(403);
      await send(p, { place: "Bar", note: "x", to: cleaner.id }).expect(403);
    }
    const id = (await list(owner)).open[0].id;
    const pic = (await list(owner)).open[0].steps[0].photo_id;
    expect((await list(ownerB)).open).toEqual([]);
    await step(ownerB, id, "cleaned").expect(404);
    await as(ownerB)(http().get(`/api/housekeeping/photos/${pic}`)).expect(404);
  });

  it("throws away photos nobody used", async () => {
    const old = await photo(owner);
    await db.update(housekeepingPhotos).set({ created_at: new Date(Date.now() - 25 * 3600_000) }).where(eq(housekeepingPhotos.id, old));
    await photo(owner);
    expect(await db.select({ id: housekeepingPhotos.id }).from(housekeepingPhotos).where(eq(housekeepingPhotos.id, old))).toEqual([]);
  });
});
