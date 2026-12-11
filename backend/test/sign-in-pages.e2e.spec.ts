// The owner sign-in page lets owners in only. Staff (managers, storekeepers,
// …) who use it by mistake get no sign-in at all, just a note to use the
// staff page; this is checked by the server, not only by the web page.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { businesses, users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";

let app: INestApplication;
const http = () => request(app.getHttpServer());

const bizId = randomUUID();
const otherBizId = randomUUID();
const tag = bizId.slice(0, 8);
const owner = `pages-owner-${tag}`;
const manager = `pages-manager-${tag}`;
const storekeeper = `pages-store-${tag}`;
const shared = `pages-shared-${tag}`;

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  await db.insert(businesses).values([
    { id: bizId, name: "Pages Biz", slug: `pages-${tag}` },
    { id: otherBizId, name: "Other Biz", slug: `pages-other-${tag}` },
  ]);
  const pw = await hash("1234", 4);
  await db.insert(users).values([
    { business_id: bizId, name: "Owner", username: owner, password_hash: await hash("owner-pass", 4), role: "owner", is_active: true },
    // Cross-branch staff (no branch): found without a set-up device too.
    { business_id: bizId, name: "Manager", username: manager, password_hash: pw, role: "branch_admin", is_active: true },
    { business_id: bizId, name: "Store", username: storekeeper, password_hash: pw, role: "storekeeper", is_active: true },
    // A staff account here and an owner account of another business, same username.
    { business_id: bizId, name: "Shared staff", username: shared, password_hash: pw, role: "branch_admin", is_active: true },
    { business_id: otherBizId, name: "Shared owner", username: shared, password_hash: await hash("owner-pass", 4), role: "owner", is_active: true },
  ]);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

const signIn = (body: Record<string, unknown>) => http().post("/api/auth/login").send(body);

describe("owner sign-in page", () => {
  it("lets the owner in", async () => {
    const res = await signIn({ username: owner, password: "owner-pass", portal: "owner" }).expect(201);
    expect(res.body.user.role).toBe("owner");
    expect(res.body.token.access_token).toBeTruthy();
  });

  it.each([manager, storekeeper])("gives staff (%s) no sign-in, only a note", async (username) => {
    const res = await signIn({ username, password: "1234", portal: "owner" }).expect(401);
    expect(res.body.token).toBeUndefined();
    expect(res.body.message).toMatch(/staff sign-in/);
  });

  it("with a shared username, the staff password does not get in", async () => {
    const res = await signIn({ username: shared, password: "1234", portal: "owner" }).expect(401);
    expect(res.body.token).toBeUndefined();
    const ok = await signIn({ username: shared, password: "owner-pass", portal: "owner" }).expect(201);
    expect(ok.body.user.role).toBe("owner");
  });

  it("a wrong password is still just wrong", async () => {
    const res = await signIn({ username: manager, password: "9999", portal: "owner" }).expect(401);
    expect(res.body.message).not.toMatch(/staff sign-in/);
  });
});

describe("staff sign-in page", () => {
  it("lets staff in", async () => {
    const res = await signIn({ username: manager, password: "1234", portal: "staff" }).expect(201);
    expect(res.body.user.role).toBe("branch_admin");
  });

  it("sends owners to the owner page", async () => {
    const res = await signIn({ username: owner, password: "owner-pass", portal: "staff" }).expect(401);
    expect(res.body.token).toBeUndefined();
    expect(res.body.message).toMatch(/owner sign-in/);
  });
});

describe("tills, cashier and waiter (no page named)", () => {
  it("still sign in as before", async () => {
    await signIn({ username: manager, password: "1234" }).expect(201);
    await signIn({ username: owner, password: "owner-pass" }).expect(201);
  });
});
