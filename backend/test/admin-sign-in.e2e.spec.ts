// The platform admin's own door (/auth/admin/login): password + a 6-digit
// code from an authenticator app, a short session, and a notice on each
// sign-in. Platform admins can't use the businesses' door, and nobody else can
// use theirs.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { and, desc, eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { businesses, platformAuditLogs, users, userTwoStep } from "../src/db/tables";
import { matchTotp, newTotpSecret, openSecret, totpCode, totpStep } from "../src/common/security/totp";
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
const clearUsedCode = () => db.update(userTwoStep).set({ last_step: null }).where(eq(userTwoStep.user_id, adminId));
async function secretOf(): Promise<string> {
  const [row] = await db.select().from(userTwoStep).where(eq(userTwoStep.user_id, adminId));
  return openSecret(row.secret)!;
}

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

describe("one-time codes", () => {
  it("match the published RFC 6238 example", () => {
    // RFC 6238 test secret "12345678901234567890", T = 59s → 94287082 (8 digits) → 287082.
    const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
    expect(totpCode(secret, totpStep(59_000))).toBe("287082");
  });

  it("accept the step either side of now, refuse older and used ones", () => {
    const secret = newTotpSecret();
    const now = Date.now();
    const step = totpStep(now);
    expect(matchTotp(secret, totpCode(secret, step), null, now)).toBe(step);
    expect(matchTotp(secret, totpCode(secret, step - 1), null, now)).toBe(step - 1);
    expect(matchTotp(secret, totpCode(secret, step - 3), null, now)).toBeNull();
    expect(matchTotp(secret, totpCode(secret, step), step, now)).toBeNull();
    expect(matchTotp(secret, "12345", null, now)).toBeNull();
  });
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

  it("refuses a wrong password without saying anything about codes", async () => {
    const res = await adminLogin({ username: ADMIN, password: "nope" }).expect(401);
    expect(res.body.secret).toBeUndefined();
    expect(res.body.message).toMatch(/Wrong username or password/);
  });

  it("first time: asks to set the app up, and keeps the same secret on a reload", async () => {
    const a = await adminLogin({ username: ADMIN, password: "admin-pass-1" }).expect(201);
    expect(a.body.status).toBe("setup_required");
    expect(a.body.secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(a.body.otpauth_url).toContain(`secret=${a.body.secret}`);
    expect(a.body.token).toBeUndefined();
    const b = await adminLogin({ username: ADMIN, password: "admin-pass-1" }).expect(201);
    expect(b.body.secret).toBe(a.body.secret);
    // Stored encrypted, not as the plain secret.
    const [row] = await db.select().from(userTwoStep).where(eq(userTwoStep.user_id, adminId));
    expect(row.secret).not.toContain(a.body.secret);
  });

  it("a wrong code gives no session", async () => {
    const res = await adminLogin({ username: ADMIN, password: "admin-pass-1", code: "000000" });
    // (one in a million that 000000 is today's code; the message tells which)
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/code is not right/);
  });

  it("the right code signs in for 2 hours, and is written down and emailed", async () => {
    sent.length = 0;
    const secret = await secretOf();
    const res = await adminLogin({ username: ADMIN, password: "admin-pass-1", code: totpCode(secret) }).expect(201);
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

  it("after set-up it only asks for the code, and a code works once", async () => {
    const ask = await adminLogin({ username: ADMIN, password: "admin-pass-1" }).expect(201);
    expect(ask.body).toEqual({ status: "code_required" });

    await clearUsedCode();
    const code = totpCode(await secretOf());
    await adminLogin({ username: ADMIN, password: "admin-pass-1", code }).expect(201);
    const again = await adminLogin({ username: ADMIN, password: "admin-pass-1", code });
    expect(again.status).toBe(401);
  });

  it("wrong codes lock the account like wrong passwords", async () => {
    for (let i = 0; i < 8; i++) {
      await adminLogin({ username: ADMIN, password: "admin-pass-1", code: "000001" }).then((r) =>
        expect([401]).toContain(r.status),
      );
    }
    await clearUsedCode();
    const res = await adminLogin({ username: ADMIN, password: "admin-pass-1", code: totpCode(await secretOf()) });
    expect(res.status).toBe(429);
  });
});
