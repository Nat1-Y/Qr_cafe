// The platform admin's own door (/auth/admin/login): username and password,
// a short session, and a notice on each sign-in. Platform admins can't use the businesses' door, and nobody else can
// use theirs.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, desc, eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { businesses, platformAuditLogs, users } from "../src/db/tables";
import { setMailTransport } from "../src/common/mail/mailer";
import { attemptLimiter } from "../src/common/security/attempt-limiter";
import { resetRateLimits, startApp } from "./helpers/app";

let app: INestApplication;
const http = () => request(app.getHttpServer());
const tag = randomUUID().slice(0, 8);
const ADMIN = `pa-${tag}`;
const OWNER = `own-${tag}`;
const adminId = randomUUID();
const bizId = randomUUID();
const sent: Array<{ to: string; subject: string; text: string }> = [];

const adminLogin = (body: object) => http().post("/api/auth/admin/login").send(body);
const payloadOf = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString());

beforeAll(async () => {
  ({ app } = await startApp());
  process.env.ADMIN_ALERT_EMAIL = "team@example.test";
  setMailTransport({ sendMail: async (m: any) => void sent.push(m) } as any);
  await db.insert(businesses).values({ id: bizId, name: "Door Biz", slug: `door-${tag}` });
  await db.insert(users).values([
    { id: adminId, name: "Platform", username: ADMIN, password_hash: await hash("admin-pass-1", 4), role: "super_admin", is_active: true },
    { business_id: bizId, name: "Owner", username: OWNER, password_hash: await hash("owner-pass-1", 4), role: "owner", is_active: true },
  ]);
});
beforeEach(() => {
  resetRateLimits(app);
  attemptLimiter.reset();
});
afterAll(async () => {
  setMailTransport(undefined);
  delete process.env.ADMIN_ALERT_EMAIL;
  await app.close();
  await pool.end();
});

describe("the platform admin door", () => {
  it("is closed to platform admins at the businesses' door", async () => {
    const res = await http().post("/api/auth/login").send({ username: ADMIN, password: "admin-pass-1" });
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/Wrong username/);
  });

  it("is closed to owners", async () => {
    const res = await adminLogin({ username: OWNER, password: "owner-pass-1" });
    expect(res.status).toBe(401);
    // Owners still get in at their own door.
    await http().post("/api/auth/login").send({ username: OWNER, password: "owner-pass-1" }).expect(201);
  });

  it("refuses a wrong password", async () => {
    const res = await adminLogin({ username: ADMIN, password: "nope" }).expect(401);
    expect(res.body.token).toBeUndefined();
    expect(res.body.message).toMatch(/Wrong username or password/);
  });

  it("the right password signs in for 2 hours, and is written down and emailed", async () => {
    sent.length = 0;
    const res = await adminLogin({ username: ADMIN, password: "admin-pass-1" }).expect(201);
    expect(res.body.user.role).toBe("super_admin");
    const p = payloadOf(res.body.token.access_token);
    expect(p.scope).toBe("platform");
    expect(p.exp - p.iat).toBe(2 * 3600);

    // The sign-in is also a working platform session.
    await http()
      .get("/api/platform/overview")
      .set("Authorization", `Bearer ${res.body.token.access_token}`)
      .expect(200);

    await new Promise((r) => setTimeout(r, 200));
    const [log] = await db
      .select()
      .from(platformAuditLogs)
      .where(and(eq(platformAuditLogs.action, "admin.sign_in"), eq(platformAuditLogs.actor_user_id, adminId)))
      .orderBy(desc(platformAuditLogs.created_at))
      .limit(1);
    expect(log).toBeTruthy();
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("team@example.test");
    expect(sent[0].subject).toContain(ADMIN);
  });

  it("wrong passwords lock the account", async () => {
    for (let i = 0; i < 8; i++) {
      await adminLogin({ username: ADMIN, password: `guess-${i}` }).expect(401);
    }
    await adminLogin({ username: ADMIN, password: "admin-pass-1" }).expect(429);
  });
});
