// The holes closed by the security review. Each test is an attack that used
// to work and must now be refused — plus the honest path next to it, which
// must keep working.
import { createHash, randomBytes, randomUUID } from "crypto";
import request from "supertest";
import type { INestApplication } from "@nestjs/common";
import { hash } from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { branchDevices, branches, users } from "../src/db/tables";
import { attemptLimiter } from "../src/common/security/attempt-limiter";
import { jwtSecret } from "../src/common/config/secrets";
import { startApp, resetRateLimits } from "./helpers/app";
import { BranchFixture, seedBranch } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture; // the branch under attack / in use
let A2: BranchFixture; // another branch of the same business
let B: BranchFixture; // another business
let adminId: string;
let ownerId: string;
let webToken: string; // a phone/browser paired to A
const http = () => request(app.getHttpServer());
const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

const WAITER_PIN = "4821";
const CASHIER_PASSWORD = "cashier-pass-1";
const ADMIN_PASSWORD = "manager-pass-1";
const OWNER_PASSWORD = "owner-pass-12345";
const TILL = { "X-App-Client": "tauri-pos-app" };

const roleOf = async (id: string) =>
  (await db.select({ role: users.role }).from(users).where(eq(users.id, id)))[0]?.role;

function pinLogin(device: string, name = "Waiter W", pin = WAITER_PIN) {
  return http().post("/api/auth/pin-login").set("X-Device-Token", device).send({ name, pin });
}
async function waiterJwt(device = A.deviceToken): Promise<string> {
  return (await pinLogin(device).expect(201)).body.token.access_token;
}
async function adminJwt(): Promise<string> {
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", A.deviceToken)
    .send({ username: "manager-a", password: ADMIN_PASSWORD })
    .expect(201);
  return res.body.token.access_token;
}
async function ownerJwt(): Promise<string> {
  const res = await http().post("/api/auth/login").send({ username: "owner-a", password: OWNER_PASSWORD }).expect(201);
  return res.body.token.access_token;
}

beforeAll(async () => {
  ({ app } = await startApp());
  A = await seedBranch();
  A2 = await seedBranch({ businessId: A.businessId, name: "Second branch" });
  B = await seedBranch();

  await db.update(users).set({ pin_hash: await hash(WAITER_PIN, 4) }).where(eq(users.id, A.waiterId));
  await db.update(users).set({ password_hash: await hash(CASHIER_PASSWORD, 4) }).where(eq(users.id, A.cashierId));
  adminId = randomUUID();
  ownerId = randomUUID();
  await db.insert(users).values([
    {
      id: adminId,
      business_id: A.businessId,
      branch_id: A.branchId,
      name: "Manager A",
      username: "manager-a",
      role: "admin",
      password_hash: await hash(ADMIN_PASSWORD, 4),
    },
    {
      id: ownerId,
      business_id: A.businessId,
      branch_id: null,
      name: "Owner A",
      username: "owner-a",
      role: "owner",
      password_hash: await hash(OWNER_PASSWORD, 4),
    },
  ]);

  webToken = randomBytes(32).toString("hex");
  await db.insert(branchDevices).values({
    business_id: A.businessId,
    branch_id: A.branchId,
    name: "Waiter phone",
    token_hash: sha256(webToken),
    status: "active",
    kind: "web",
  });
});
beforeEach(() => {
  attemptLimiter.reset();
  resetRateLimits(app);
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("1. nobody can make themselves an owner or platform admin", () => {
  it.each(["super_admin", "owner", "business_admin", "Super Admin", " SUPER-ADMIN "])(
    "the till can't register a %p account",
    async (role) => {
      const username = `evil-${randomUUID().slice(0, 8)}`;
      const res = await http()
        .post("/api/auth/register")
        .set("X-Device-Token", A.deviceToken)
        .send({ username, password: "whatever-123", role });
      expect(res.status).toBe(403);
      expect(await db.select().from(users).where(eq(users.username, username))).toHaveLength(0);
    },
  );

  it("POST /users, role change and bulk sync refuse those roles too", async () => {
    const admin = await adminJwt();
    const as = (r: request.Test) => r.set("X-Device-Token", A.deviceToken).set("Authorization", `Bearer ${admin}`);

    await as(http().post("/api/users")).send({ username: "evil-2", password: "whatever-123", role: "owner" }).expect(403);
    await as(http().patch(`/api/users/${A.cashierId}/role`)).send({ role: "super_admin" }).expect(403);
    await as(http().post("/api/users/sync"))
      .send({ users: [{ id: A.cashierId, role: "business_admin", is_active: true }] })
      .expect(403);
    await http()
      .post("/api/sync/events")
      .set("X-Device-Token", A.deviceToken)
      .send({ events: [{ eventType: "USER_CREATED", entityType: "user", operation: "create", payload: { username: "evil-3", password: "whatever-123", role: "super_admin" } }] })
      .expect(201);
    expect(await db.select().from(users).where(eq(users.username, "evil-3"))).toHaveLength(0);
    expect(await roleOf(A.cashierId)).toBe("cashier");
  });

  it("a waiter can't add accounts, change roles or reset a colleague's password", async () => {
    const waiter = await waiterJwt();
    const as = (r: request.Test) => r.set("X-Device-Token", A.deviceToken).set("Authorization", `Bearer ${waiter}`);

    await as(http().post("/api/auth/register")).send({ username: "evil-4", password: "whatever-123", role: "admin" }).expect(403);
    await as(http().post("/api/users")).send({ username: "evil-5", password: "whatever-123", role: "admin" }).expect(403);
    await as(http().patch(`/api/users/${A.waiterId}/role`)).send({ role: "admin" }).expect(403);
    await as(http().post(`/api/users/${adminId}/reset-password`)).send({ password: "hacked-12345" }).expect(403);
    await as(http().delete(`/api/users/${A.cashierId}`)).expect(403);
    expect(await roleOf(A.waiterId)).toBe("cafe_waiter");
  });

  it("a manager can still add ordinary staff", async () => {
    const admin = await adminJwt();
    const username = `new-${randomUUID().slice(0, 8)}`;
    const res = await http()
      .post("/api/users")
      .set("X-Device-Token", A.deviceToken)
      .set("Authorization", `Bearer ${admin}`)
      .send({ username, password: "welcome-123", role: "cafe_waiter", full_name: "New Waiter" })
      .expect(201);
    expect(res.body.data.user.role).toBe("cafe_waiter");
    // …and a signed-in person is never sent password hashes.
    expect(res.body.data.user).not.toHaveProperty("password_hash");
  });

  it("people edit their own profile, not a colleague's", async () => {
    const waiter = await waiterJwt();
    const as = (r: request.Test) => r.set("X-Device-Token", A.deviceToken).set("Authorization", `Bearer ${waiter}`);
    await as(http().put(`/api/auth/profile/${A.cashierId}`)).send({ username: "renamed" }).expect(403);
    await as(http().put(`/api/auth/profile/${A.waiterId}`)).send({ phone: "+251 900 000 001" }).expect(200);
  });
});

describe("2. sign-in can't be guessed", () => {
  it("staff sign-in needs a paired device: a typed branch id is not enough", async () => {
    const res = await http()
      .post("/api/auth/pin-login")
      .set("X-Branch-Id", A.branchId)
      .set("X-Business-Id", A.businessId)
      .send({ name: "Waiter W", pin: WAITER_PIN });
    expect(res.status).toBe(401);
    expect(res.body.message).toMatch(/Set up this device/);
  });

  it("a branch manager can't sign in from an unpaired browser by naming a branch", async () => {
    await http()
      .post("/api/auth/login")
      .set("X-Branch-Id", A.branchId)
      .send({ username: "manager-a", password: ADMIN_PASSWORD })
      .expect(401);
    await ownerJwt(); // owners need no device
  });

  it("the name must match exactly: one letter no longer stands for someone", async () => {
    for (const name of ["a", "W", "Waiter", "%", "_aiter W"]) {
      await pinLogin(A.deviceToken, name).then((r) => expect(r.status).toBe(401));
    }
    await pinLogin(A.deviceToken, "  waiter w ").then((r) => expect(r.status).toBe(201));
  });

  it("wrong PINs lock the account; the right PIN doesn't help until it opens again", async () => {
    for (let i = 0; i < 8; i++) {
      await pinLogin(A.deviceToken, "Waiter W", String(1000 + i)).then((r) => expect(r.status).toBe(401));
    }
    const locked = await pinLogin(A.deviceToken);
    expect(locked.status).toBe(429);
    expect(locked.body.retry_after).toBeGreaterThan(0);
    // Other people on the same device are not locked out with them.
    await http()
      .post("/api/auth/staff-login")
      .set("X-Device-Token", A.deviceToken)
      .send({ name: "Cashier C", password: CASHIER_PASSWORD })
      .expect(201);
  });

  it("wrong passwords lock owner sign-in too", async () => {
    for (let i = 0; i < 8; i++) {
      await http().post("/api/auth/login").send({ username: "owner-a", password: `guess-${i}` }).expect(401);
    }
    await http().post("/api/auth/login").send({ username: "owner-a", password: OWNER_PASSWORD }).expect(429);
  });

  it("wrong setup codes are counted", async () => {
    for (let i = 0; i < 10; i++) {
      await http().post("/api/devices/enroll").send({ code: `WRONG${i}` }).expect(400);
    }
    await http().post("/api/devices/enroll").send({ code: "WRONG" }).expect(429);
  });
});

describe("3. a device token is not a master key", () => {
  it("a phone's token alone opens nothing but its sign-in screen", async () => {
    const dev = { "X-Device-Token": webToken };
    await http().get("/api/orders").set(dev).expect(401);
    await http().get("/api/users").set(dev).set(TILL).expect(401);
    await http().post(`/api/users/${adminId}/reset-password`).set(dev).send({ password: "hacked-12345" }).expect(401);
    await http().post("/api/users/sync").set(dev).send({ users: [] }).expect(401);
    await http().post("/api/sync/events").set(dev).send({ events: [] }).expect(401);

    const names = await http().get("/api/users/public").set(dev).expect(200);
    expect(JSON.stringify(names.body)).not.toMatch(/hash/);
    await http().get("/api/branding").set(dev).expect(200);
  });

  it("the same phone works once someone signs in on it", async () => {
    const waiter = await waiterJwt(webToken);
    await http().get("/api/orders").set("X-Device-Token", webToken).set("Authorization", `Bearer ${waiter}`).expect(200);
  });

  it("a device paired as a browser gets a web token; the till app's stays a till token", async () => {
    await db.update(branches).set({ enrollment_code: "PAIRCODE1234" }).where(eq(branches.id, A2.branchId));
    const web = await http().post("/api/devices/enroll").send({ code: "paircode1234", kind: "web" }).expect(201);
    await http().get("/api/orders").set("X-Device-Token", web.body.token).expect(401);
    const till = await http().post("/api/devices/enroll").send({ code: "PAIRCODE1234" }).expect(201);
    await http().get("/api/orders").set("X-Device-Token", till.body.token).expect(200);
  });

  it("a sign-in from one branch can't be carried to another branch's device", async () => {
    const waiter = await waiterJwt(A.deviceToken);
    const elsewhere = (token: string) =>
      http().get("/api/orders").set("X-Device-Token", token).set("Authorization", `Bearer ${waiter}`);
    await elsewhere(A2.deviceToken).expect(401); // same business, other branch
    await elsewhere(B.deviceToken).expect(401); // another business
    await elsewhere(A.deviceToken).expect(200);
  });

  it("password hashes go to the till app only", async () => {
    const till = await http().get("/api/users").set("X-Device-Token", A.deviceToken).set(TILL).expect(200);
    expect(till.body.data.users[0]).toHaveProperty("password_hash");
    const admin = await adminJwt();
    const signedIn = await http()
      .get("/api/users")
      .set("X-Device-Token", A.deviceToken)
      .set("Authorization", `Bearer ${admin}`)
      .set(TILL)
      .expect(200);
    expect(signedIn.body.data.users.length).toBeGreaterThan(0);
    expect(JSON.stringify(signedIn.body)).not.toMatch(/_hash/);
  });

  it("a removed device stops working at once", async () => {
    const token = randomBytes(32).toString("hex");
    const [device] = await db
      .insert(branchDevices)
      .values({ business_id: A.businessId, branch_id: A.branchId, name: "Lost till", token_hash: sha256(token), status: "active" })
      .returning();
    await http().get("/api/orders").set("X-Device-Token", token).expect(200); // now remembered

    const owner = await ownerJwt();
    await http()
      .delete(`/api/devices/${device.id}`)
      .query({ branch_id: A.branchId })
      .set("Authorization", `Bearer ${owner}`)
      .expect(200);
    await http().get("/api/orders").set("X-Device-Token", token).expect(401);
  });
});

describe("an owner is the owner on any phone or computer", () => {
  // A browser set up for waiters or cashiers sends its device token with every
  // request, also when the owner signs in on it.
  const on = (r: request.Test, device: string, owner: string, branchId?: string) => {
    r.set(TILL).set("X-Device-Token", device).set("Authorization", `Bearer ${owner}`);
    return branchId ? r.set("X-Branch-Id", branchId) : r;
  };

  it.each([
    ["a paired phone", () => webToken],
    ["a paired till", () => A.deviceToken],
    ["a phone paired to another business", () => B.deviceToken],
    ["a phone whose pairing was removed", () => "f".repeat(64)],
  ])("sees devices and makes a setup code on %s", async (_name, device) => {
    const owner = await ownerJwt();
    for (const branch of [A, A2]) {
      const q = { branch_id: branch.branchId };
      await on(http().get("/api/devices").query(q), device(), owner, branch.branchId).expect(200);
      await on(http().get("/api/data-cleanup/requests").query(q), device(), owner, branch.branchId).expect(200);
      const made = await on(http().post("/api/devices/enrollment-codes"), device(), owner, branch.branchId).send(q).expect(201);
      const seen = await on(http().get("/api/devices/enrollment-codes").query(q), device(), owner, branch.branchId).expect(200);
      expect(made.body.code).toMatch(/^[0-9A-F]{12}$/);
      expect(seen.body.code).toBe(made.body.code);
    }
  });

  it("works on the branch they picked, not the phone's branch", async () => {
    const owner = await ownerJwt();
    const staffSeen = async (branchId?: string) =>
      JSON.stringify((await on(http().get("/api/users"), webToken, owner, branchId).expect(200)).body);
    expect(await staffSeen(A2.branchId)).toContain(A2.waiterId);
    expect(await staffSeen(A2.branchId)).not.toContain(A.waiterId);
    expect(await staffSeen()).toContain(A.waiterId); // none picked: the phone's branch
    // Another business's branch is never honoured.
    expect(await staffSeen(B.branchId)).not.toContain(B.waiterId);
  });

  it("still can't touch another business, and staff still can't make codes", async () => {
    const owner = await ownerJwt();
    const body = { branch_id: B.branchId };
    await on(http().post("/api/devices/enrollment-codes"), webToken, owner).send(body).expect(403);
    await on(http().post("/api/devices/enrollment-codes"), B.deviceToken, owner).send(body).expect(403);
    const mine = { branch_id: A.branchId };
    await on(http().post("/api/devices/enrollment-codes"), webToken, await waiterJwt(webToken)).send(mine).expect(403);
    await on(http().post("/api/devices/enrollment-codes"), webToken, await adminJwt()).send(mine).expect(403);
  });

  it("staff can still sign in on a phone where an owner is signed in", async () => {
    const owner = await ownerJwt();
    await on(http().post("/api/auth/pin-login"), webToken, owner).send({ name: "Waiter W", pin: WAITER_PIN }).expect(201);
  });
});

describe("3b. a waiter stays signed in on their own phone", () => {
  const orders = (device: string | null, bearer: string) => {
    const r = http().get("/api/orders").set("Authorization", `Bearer ${bearer}`);
    return device ? r.set("X-Device-Token", device) : r;
  };
  const exp = (jwt: string) => JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString()).exp as number;

  it("for months, but on that phone only", async () => {
    const jwt = await waiterJwt(webToken);
    expect(exp(jwt) * 1000 - Date.now()).toBeGreaterThan(300 * 24 * 3600_000);
    await orders(webToken, jwt).expect(200);
    await orders(A.deviceToken, jwt).expect(401); // another device of the branch
    await orders(null, jwt).expect(401); // copied off the phone
  });

  it("stops when the waiter is turned off, also if they are turned on as someone else", async () => {
    const id = randomUUID();
    await db.insert(users).values({
      id, business_id: A.businessId, branch_id: A.branchId, name: "Leaver L", username: `leaver-${id.slice(0, 8)}`,
      role: "cafe_waiter", password_hash: "x", pin_hash: await hash("7153", 4),
    });
    const jwt = (await pinLogin(webToken, "Leaver L", "7153").expect(201)).body.token.access_token;
    await db.update(users).set({ is_active: false }).where(eq(users.id, id));
    await orders(webToken, jwt).expect(401);
    await db.update(users).set({ is_active: true, role: "cashier" }).where(eq(users.id, id));
    await orders(webToken, jwt).expect(401);
  });

  it("stops when the phone is removed, and its sign-in screen says so", async () => {
    const token = randomBytes(32).toString("hex");
    const [phone] = await db
      .insert(branchDevices)
      .values({ business_id: A.businessId, branch_id: A.branchId, name: "Lost phone", token_hash: sha256(token), status: "active", kind: "web" })
      .returning();
    const jwt = await waiterJwt(token);
    await orders(token, jwt).expect(200);
    await http().delete(`/api/devices/${phone.id}`).query({ branch_id: A.branchId }).set("Authorization", `Bearer ${await ownerJwt()}`).expect(200);
    await orders(token, jwt).expect(401);
    await http().get("/api/users/public").set("X-Device-Token", token).expect(401);
  });
});

describe("4. bulk staff sync stays inside its own branch", () => {
  it("can't change a person in another business or another branch", async () => {
    for (const victim of [B.waiterId, A2.waiterId]) {
      await http()
        .post("/api/users/sync")
        .set("X-Device-Token", A.deviceToken)
        .send({ users: [{ id: victim, password: "hacked-12345", role: "admin", is_active: true }] })
        .expect(403);
      const [row] = await db.select().from(users).where(eq(users.id, victim));
      expect(row.role).toBe("cafe_waiter");
      expect(row.password_hash).toBeNull();
    }
  });

  it("can't touch the owner, and never sets a shared default password", async () => {
    await http()
      .post("/api/users/sync")
      .set("X-Device-Token", A.deviceToken)
      .send({ users: [{ id: ownerId, password: "hacked-12345", is_active: true }] })
      .expect(403);
    await ownerJwt(); // the owner's password still works

    const username = `import-${randomUUID().slice(0, 8)}`;
    await http()
      .post("/api/users/sync")
      .set("X-Device-Token", A.deviceToken)
      .send({ users: [{ username, name: "Imported Person", role: "cafe_waiter", is_active: true }] })
      .expect(201);
    const [made] = await db
      .select()
      .from(users)
      .where(and(eq(users.username, username), eq(users.branch_id, A.branchId)));
    expect(made).toBeTruthy();
    await http()
      .post("/api/auth/staff-login")
      .set("X-Device-Token", A.deviceToken)
      .send({ name: "Imported Person", password: "123456" })
      .expect(401);
  });
});

describe("5. the test payment page can't mark real orders paid", () => {
  const asProduction = async (fn: () => Promise<void>) => {
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await fn();
    } finally {
      process.env.NODE_ENV = before;
    }
  };

  it("on a live server the test gateway is gone, and with no real gateway guests can't order", async () => {
    await asProduction(async () => {
      const ref = randomUUID();
      await http().get(`/api/public/payments/mock-gateway/${ref}`).expect(404);
      await http().post(`/api/public/payments/mock-gateway/${ref}/complete`).send({ outcome: "success" }).expect(404);

      // Guests always pay first: with no way to pay online, ordering from phones is closed.
      const landing = await http().get(`/api/public/c/${A.cafeToken}`).expect(200);
      expect(landing.body.data.options).toMatchObject({ pay_first: true, payment_options: [] });
      expect(landing.body.data.ordering).toMatchObject({ open: false, reason: "no_payment" });
      expect(landing.body.data.ordering.message).toMatch(/Paying from your phone isn't available/);

      const s = landing.body.data.session.token;
      const res = await http()
        .post(`/api/public/c/${A.cafeToken}/checkout`)
        .set("X-Customer-Session", s)
        .send({
          client_order_id: randomUUID(),
          table_id: A.tableId,
          items: [{ menu_item_id: A.items.tea, quantity: 1 }],
          return_url: `http://localhost:3000/c/${A.cafeToken}`,
          provider: "mock",
        });
      expect(res.status).toBe(403);
      expect(res.body.code).toBe("ordering_closed");

      const settings = await http().get("/api/settings/qr").set("X-Device-Token", A.deviceToken).expect(200);
      expect(settings.body.data.payments).toEqual({ ready: false, options: [], test_only: false });
    });
  });

  it("a webhook signed with the old well-known secret is ignored", async () => {
    const { createHmac } = await import("crypto");
    const body = JSON.stringify({ event: "payment.success", reference: randomUUID(), status: "success" });
    const forged = createHmac("sha256", "mock-gateway-secret").update(body).digest("hex");
    const res = await http()
      .post("/api/public/payments/mock/webhook")
      .set("Content-Type", "application/json")
      .set("x-mock-signature", forged)
      .send(body)
      .expect(200);
    expect(res.body.received).toBe(false);
  });
});

describe("6. the signing key has no fallback", () => {
  const withEnv = (env: Record<string, string | undefined>, fn: () => void) => {
    const before = { JWT_SECRET: process.env.JWT_SECRET, NODE_ENV: process.env.NODE_ENV };
    Object.assign(process.env, env);
    for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k];
    try {
      fn();
    } finally {
      for (const [k, v] of Object.entries(before)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  };

  it("refuses a missing, example or (in production) short key", () => {
    withEnv({ JWT_SECRET: undefined }, () => expect(() => jwtSecret()).toThrow(/not set/));
    withEnv({ JWT_SECRET: "change_this_secret" }, () => expect(() => jwtSecret()).toThrow(/example value/));
    withEnv({ JWT_SECRET: "your-jwt-secret-key-here" }, () => expect(() => jwtSecret()).toThrow(/example value/));
    withEnv({ JWT_SECRET: "short-but-unique", NODE_ENV: "production" }, () => expect(() => jwtSecret()).toThrow(/too short/));
    withEnv({ JWT_SECRET: "x".repeat(48), NODE_ENV: "production" }, () => expect(jwtSecret()).toHaveLength(48));
  });

  it("a token signed with the old fallback key is refused", async () => {
    const { JwtService } = await import("@nestjs/jwt");
    const forged = new JwtService({ secret: "change_this_secret" }).sign({
      sub: randomUUID(),
      username: "evil",
      role: "super_admin",
      scope: "platform",
    });
    await http().get("/api/platform/overview").set("Authorization", `Bearer ${forged}`).expect(401);
  });
});

describe("7. the server says less about itself", () => {
  it("sends protective headers and hides the framework", async () => {
    const res = await http().get("/api/health").expect(200);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["x-frame-options"]).toBeDefined();
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.body).toEqual({ status: "ok" });
  });
});
