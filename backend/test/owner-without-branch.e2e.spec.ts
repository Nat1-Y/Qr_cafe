// Branches are added by hand, never automatically, so a freshly created
// business has none. Its owner used to get a 500 ("No branch in context") on
// every back-office page; they now get a plain 409 telling them what to do,
// and nothing is created behind their back.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import { eq } from "drizzle-orm";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { branches, businesses, users } from "../src/db/tables";
import { NO_BRANCH_MESSAGE } from "../src/common/tenant/tenant-context";
import { resetRateLimits, startApp } from "./helpers/app";

let app: INestApplication;
let token: string;
const http = () => request(app.getHttpServer());

const bizId = randomUUID();
const username = `nobranch-${bizId.slice(0, 8)}`;

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  await db.insert(businesses).values({ id: bizId, name: "No Branch Biz", slug: `biz-${bizId.slice(0, 8)}` });
  await db.insert(users).values({
    business_id: bizId,
    name: "Owner",
    username,
    password_hash: await hash("owner-pass", 4),
    role: "owner",
    is_active: true,
  });
  const login = await http().post("/api/auth/login").send({ username, password: "owner-pass" }).expect(201);
  token = login.body.token.access_token;
  expect(token).toBeTruthy();
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("owner whose business has no branch yet", () => {
  it.each([
    "/api/orders?page=1&limit=25",
    "/api/menu",
    "/api/menu/categories",
    "/api/menu/main-categories",
    "/api/payments/history",
  ])("GET %s answers 409 with a clear message, not 500", async (path) => {
    const res = await http().get(path).set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe(NO_BRANCH_MESSAGE);
    expect(res.body.code).toBe("NO_BRANCH");
  });

  it("no branch is created automatically", async () => {
    const rows = await db.select().from(branches).where(eq(branches.business_id, bizId));
    expect(rows).toHaveLength(0);
  });
});
