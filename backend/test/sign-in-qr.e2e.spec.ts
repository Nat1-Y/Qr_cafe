// A person's sign-in QR code: the owner makes it, their phone scans it once,
// and from then on that phone asks only for their PIN.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { branchDevices, users } from "../src/db/tables";
import { attemptLimiter } from "../src/common/security/attempt-limiter";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let B: BranchFixture;
let owner: string;
const http = () => request(app.getHttpServer());

async function person(fx: BranchFixture, role: string, extra: Partial<typeof users.$inferInsert> = {}) {
  const pin_hash = await hash("4821", 4);
  const [row] = await db
    .insert(users)
    .values({
      business_id: fx.businessId,
      branch_id: fx.branchId,
      name: `${role} person`,
      username: `qr-${role}-${randomUUID().slice(0, 8)}`,
      password_hash: pin_hash,
      pin_hash,
      role,
      is_active: true,
      ...extra,
    })
    .returning();
  return row;
}
const makeCode = (id: string, token = owner) =>
  http().post(`/api/users/${id}/sign-in-code`).set("Authorization", `Bearer ${token}`).set("X-Branch-Id", A.branchId);
const codeFor = async (id: string) => (await makeCode(id).expect(201)).body.data.code as string;
const scan = (code: unknown) => http().post("/api/devices/person-code").send({ code });
const pinIn = (device: string, user_id: string, pin: string) =>
  http().post("/api/auth/person-login").set("X-Device-Token", device).send({ user_id, pin });

beforeAll(async () => {
  ({ app } = await startApp());
  A = await seedBranch();
  B = await seedBranch();
  const o = await person(A, "owner", { branch_id: null });
  owner = (await http().post("/api/auth/login").send({ username: o.username, password: "4821" }).expect(201)).body.token
    .access_token;
});
beforeEach(() => {
  resetRateLimits(app);
  attemptLimiter.reset();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("a person's sign-in QR code", () => {
  it.each(["admin", "fb_manager", "storekeeper", "purchaser", "finance", "buyer"])(
    "%s: scan once, then only the PIN",
    async (role) => {
      const p = await person(A, role);
      const set = (await scan(await codeFor(p.id)).expect(201)).body;
      expect(set).toMatchObject({ branch_id: A.branchId, user: { id: p.id, full_name: p.name, role } });

      const res = await pinIn(set.token, p.id, "4821").expect(201);
      expect(res.body.user).toMatchObject({ id: p.id, role });
      // The sign-in really works for that person, on that phone.
      await http()
        .get("/api/role-permissions/me")
        .set("Authorization", `Bearer ${res.body.token.access_token}`)
        .set("X-Device-Token", set.token)
        .expect(200);
      // Again the next day, with no new code.
      await pinIn(set.token, p.id, "4821").expect(201);
    },
  );

  it("a second person scans on a tablet where someone is already signed in", async () => {
    // A storekeeper and the order tablet share one tablet.
    const keeper = await person(A, "storekeeper");
    const tablet = await person(A, "tablet");
    const k = (await scan(await codeFor(keeper.id)).expect(201)).body;
    const signedIn = (await pinIn(k.token, keeper.id, "4821").expect(201)).body.token.access_token;
    // An older app on the tablet still sends the storekeeper's sign-in along.
    const res = await http()
      .post("/api/devices/person-code")
      .set("Authorization", `Bearer ${signedIn}`)
      .set("X-Device-Token", k.token)
      .send({ code: await codeFor(tablet.id) })
      .expect(201);
    expect(res.body.user).toMatchObject({ id: tablet.id, role: "tablet" });
  });

  it("works for one phone only, also when two scan at the same moment", async () => {
    const p = await person(A, "storekeeper");
    const code = await codeFor(p.id);
    const both = await Promise.all([scan(code), scan(code)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 400]);
    expect((await scan(code).expect(400)).body.message).toMatch(/already used/);
  });

  it("stops after its time, and when a newer code is made", async () => {
    const p = await person(A, "purchaser");
    const first = await codeFor(p.id);
    const second = await codeFor(p.id);
    await scan(first).expect(400);
    await db
      .update(branchDevices)
      .set({ code_expires_at: new Date(Date.now() - 1000) })
      .where(and(eq(branchDevices.branch_id, A.branchId), eq(branchDevices.name, `person:${p.id}`)));
    await scan(second).expect(400);
  });

  it("never signs in by itself: the phone needs the right PIN", async () => {
    const p = await person(A, "storekeeper");
    const { token } = (await scan(await codeFor(p.id)).expect(201)).body;
    await http().get("/api/stock-locations").set("X-Device-Token", token).expect(401);
    await pinIn(token, p.id, "0000").expect(401);
    for (let i = 0; i < 7; i++) await pinIn(token, p.id, "0000").expect(401);
    await pinIn(token, p.id, "4821").expect(429);
  });

  it("refuses junk, and a code changed to another person", async () => {
    const p = await person(A, "storekeeper");
    const other = await person(A, "admin");
    const code = await codeFor(p.id);
    await scan(undefined).expect(400);
    await scan({ a: 1 }).expect(400);
    await scan("abc").expect(400);
    await scan(`${other.id}.${code.split(".")[1]}`).expect(400);
  });

  it("a phone of one branch can't sign in someone from another, nor an owner, nor without set-up", async () => {
    const p = await person(A, "storekeeper");
    const elsewhere = await person(B, "storekeeper");
    const odd = await person(A, "owner");
    const { token } = (await scan(await codeFor(p.id)).expect(201)).body;
    await pinIn(token, elsewhere.id, "4821").expect(401);
    await pinIn(token, odd.id, "4821").expect(401);
    await pinIn(token, "not-an-id", "4821").expect(401);
    const bare = await http().post("/api/auth/person-login").send({ user_id: p.id, pin: "4821" }).expect(401);
    expect(bare.body.message).toMatch(/Set up this device/);
    await makeCode(elsewhere.id).expect(404);
  });

  it("a waiter's code opens the waiter app: scan once, then only the PIN there", async () => {
    const name = `QR Waiter ${randomUUID().slice(0, 6)}`;
    const w = await person(A, "cafe_waiter", { name });
    const made = (await makeCode(w.id).expect(201)).body.data;
    expect(made.app).toBe("waiter");
    const set = (await scan(made.code).expect(201)).body;
    expect(set).toMatchObject({ branch_id: A.branchId, user: { id: w.id, full_name: name, role: "cafe_waiter" } });
    // The waiter app signs in by name and PIN, with this phone's key.
    const res = await http().post("/api/auth/pin-login").set("X-Device-Token", set.token).send({ name, pin: "4821" }).expect(201);
    expect(res.body.user).toMatchObject({ id: w.id });
    // Everyone else's code still opens the staff PIN page.
    expect((await makeCode((await person(A, "storekeeper")).id).expect(201)).body.data.app).toBe("person");
  });

  it("is not for cashiers, people with no PIN, or accounts turned off", async () => {
    expect((await makeCode(A.cashierId).expect(400)).body.message).toMatch(/own page/);
    const noPin = await person(A, "finance", { pin_hash: null });
    expect((await makeCode(noPin.id).expect(400)).body.message).toMatch(/PIN first/);
    const off = await person(A, "buyer", { is_active: false });
    await makeCode(off.id).expect(400);
    // Turned off between making the code and scanning it.
    const p = await person(A, "storekeeper");
    const code = await codeFor(p.id);
    await db.update(users).set({ is_active: false }).where(eq(users.id, p.id));
    await scan(code).expect(400);
  });

  it("can't be made by floor staff or by someone signed out", async () => {
    const target = await person(A, "admin");
    const host = await person(A, "host");
    const { token } = (await scan(await codeFor(host.id)).expect(201)).body;
    const bearer = (await pinIn(token, host.id, "4821").expect(201)).body.token.access_token;
    await makeCode(target.id, bearer).expect(403);
    await http().post(`/api/users/${target.id}/sign-in-code`).expect(401);
  });

  it("an unscanned code isn't listed as a device; a scanned one is, under the person's name", async () => {
    const p = await person(A, "storekeeper", { name: `Listed ${randomUUID().slice(0, 6)}` });
    const names = async () =>
      (
        await http()
          .get(`/api/devices?branch_id=${A.branchId}`)
          .set("Authorization", `Bearer ${owner}`)
          .expect(200)
      ).body.devices.map((d: { name: string }) => d.name) as string[];
    const code = await codeFor(p.id);
    expect((await names()).some((n) => n?.startsWith("person:"))).toBe(false);
    await scan(code).expect(201);
    expect(await names()).toContain(p.name);
  });
});
