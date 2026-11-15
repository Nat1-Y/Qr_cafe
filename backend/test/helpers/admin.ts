import type request from "supertest";

/** Signs a platform admin in the real way, at /auth/admin/login. */
export async function adminSignIn(
  http: () => request.Agent | ReturnType<typeof request>,
  username: string,
  password: string,
): Promise<string> {
  const res = await (http() as any).post("/api/auth/admin/login").send({ username, password }).expect(201);
  return res.body.token.access_token;
}
