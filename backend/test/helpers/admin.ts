import type request from "supertest";
import { and, eq } from "drizzle-orm";
import { db } from "../../src/db/drizzle";
import { users, userTwoStep } from "../../src/db/tables";
import { openSecret, totpCode } from "../../src/common/security/totp";

/**
 * Signs a platform admin in the real way, at /auth/admin/login: password, then
 * the 6-digit code (setting the app up first if needed). Clears the "code
 * already used" marker first, so several sign-ins in one 30-second window work.
 */
export async function adminSignIn(
  http: () => request.Agent | ReturnType<typeof request>,
  username: string,
  password: string,
): Promise<string> {
  const [admin] = await db
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.username, username), eq(users.role, "super_admin")));
  if (admin) await db.update(userTwoStep).set({ last_step: null }).where(eq(userTwoStep.user_id, admin.id));

  const first = await (http() as any).post("/api/auth/admin/login").send({ username, password }).expect(201);
  let secret: string | null = first.body.secret ?? null;
  if (!secret) {
    const [row] = await db.select().from(userTwoStep).where(eq(userTwoStep.user_id, admin.id));
    secret = openSecret(row.secret);
  }
  const res = await (http() as any)
    .post("/api/auth/admin/login")
    .send({ username, password, code: totpCode(secret!) })
    .expect(201);
  return res.body.token.access_token;
}
