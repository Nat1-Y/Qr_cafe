// Owners are only unique within their business, so a super admin and a
// business's owner can share a username (this happened live: "superadmin").
// Sign-in used to pick one of them arbitrarily and reject the other's password.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { businesses, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { adminSignIn } from "./helpers/admin";

let app: INestApplication;
const http = () => request(app.getHttpServer());

const shared = `shared-${randomUUID().slice(0, 8)}`;
const superAdminId = randomUUID();
const ownerBizId = randomUUID();
const otherBizId = randomUUID();

const login = (username: string, password: string) =>
  http().post("/api/auth/login").send({ username, password });

beforeAll(async () => {
  ({ app } = await startApp());
  await db.insert(businesses).values([
    { id: ownerBizId, name: "Owner Biz", slug: `biz-${ownerBizId.slice(0, 8)}` },
    { id: otherBizId, name: "Other Biz", slug: `biz-${otherBizId.slice(0, 8)}` },
  ]);
  await db.insert(users).values([
    {
      id: superAdminId,
      name: "Platform Admin",
      username: shared,
      password_hash: await hash("super-pass", 4),
      role: "super_admin",
      is_active: true,
    },
    {
      business_id: ownerBizId,
      name: "Owner",
      username: shared,
      password_hash: await hash("owner-pass", 4),
      role: "owner",
      is_active: true,
    },
  ]);
});
beforeEach(() => resetRateLimits(app));
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("sign-in with a username two accounts share", () => {
  it("each password signs in to its own account at its own door, whatever the row order", async () => {
    for (let round = 0; round < 3; round++) {
      const sa = await http().post("/api/auth/admin/login").send({ username: shared, password: "super-pass" }).expect(201);
      expect(["setup_required", "code_required"]).toContain(sa.body.status);
      const owner = await login(shared, "owner-pass").expect(201);
      expect(owner.body.user.role).toBe("owner");
      // Rewriting a row moves it in the heap, which is what used to flip the
      // order an unordered LIMIT 1 returned.
      await db.update(users).set({ updated_at: new Date() }).where(eq(users.id, superAdminId));
    }
  });

  it("a wrong password is still refused", async () => {
    const res = await login(shared, "nope").expect(401);
    expect(res.body.message).toMatch(/Wrong username/);
  });

  it("a turned-off account says so only after its password is right", async () => {
    const username = `off-${randomUUID().slice(0, 8)}`;
    await db.insert(users).values({
      business_id: otherBizId,
      name: "Off",
      username,
      password_hash: await hash("off-pass", 4),
      role: "owner",
      is_active: false,
    });
    expect((await login(username, "off-pass").expect(401)).body.message).toMatch(/turned off/);
    expect((await login(username, "wrong").expect(401)).body.message).toMatch(/Wrong username/);
  });
});

describe("new business-wide accounts can't reuse a sign-in username", () => {
  let token: string;
  beforeAll(async () => {
    resetRateLimits(app);
    token = await adminSignIn(http, shared, "super-pass");
  });
  const platform = (path: string, body: object) =>
    http().post(`/api/platform${path}`).set("Authorization", `Bearer ${token}`).send(body);

  it("refuses a new business whose owner username is taken elsewhere", async () => {
    const res = await platform("/businesses", {
      name: `Clash ${randomUUID().slice(0, 6)}`,
      owner: { username: ` ${shared} `, password: "whatever1" },
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already used/);
  });

  it("refuses a business-wide user whose username is taken elsewhere", async () => {
    const res = await platform("/users", {
      business_id: otherBizId,
      username: shared,
      password: "whatever1",
      role: "owner",
    });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/already used/);
  });

  it("still allows a fresh username", async () => {
    const res = await platform("/users", {
      business_id: otherBizId,
      username: `fresh-${randomUUID().slice(0, 8)}`,
      password: "whatever1",
      role: "business_admin",
    });
    expect(res.status).toBe(201);
  });
});
