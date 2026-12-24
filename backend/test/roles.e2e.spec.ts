// Roles: each role starts with what its work needs, everything else off.
// Floor staff never get the money or the settings, whatever the owner saves;
// what their work needs stays on. Every-day reads (is a table required? is the
// menu in colour?) work for everyone.
import request from "supertest";
import { randomUUID } from "crypto";
import { hash } from "bcryptjs";
import type { INestApplication } from "@nestjs/common";
import { db, pool } from "../src/db/drizzle";
import { users } from "../src/db/tables";
import { resetRateLimits, startApp } from "./helpers/app";
import { seedBranch, type BranchFixture } from "./helpers/fixtures";

let app: INestApplication;
let A: BranchFixture;
let owner: string;
let waiter: string;
let cashier: string;
let manager: string;
const http = () => request(app.getHttpServer());

const as = (token: string, f: BranchFixture = A) => (r: request.Test) =>
  r
    .set("Authorization", `Bearer ${token}`)
    .set("X-Branch-Id", f.branchId)
    .set("X-Device-Token", f.deviceToken)
    .set("X-App-Client", "tauri-pos-app");

async function person(f: BranchFixture, role: string, branch = true) {
  const username = `ro-${role}-${randomUUID().slice(0, 8)}`;
  await db.insert(users).values({
    business_id: f.businessId,
    branch_id: branch ? f.branchId : null,
    name: `${role} person`,
    username,
    password_hash: await hash("ro-pass-1234", 4),
    role,
    is_active: true,
  });
  const res = await http()
    .post("/api/auth/login")
    .set("X-Device-Token", f.deviceToken)
    .send({ username, password: "ro-pass-1234" })
    .expect(201);
  return res.body.token.access_token as string;
}

/** What the old Roles page saved when the owner pressed Save: everything on. */
async function everythingOn() {
  const me = await as(owner)(http().get("/api/role-permissions/me")).expect(200);
  const all = me.body.data.permissions as Record<string, Record<string, unknown>>;
  for (const r of Object.values(all)) Object.assign(r, { read: true, write: true, update: true, delete: true });
  return all;
}

beforeAll(async () => {
  ({ app } = await startApp());
  resetRateLimits(app);
  A = await seedBranch();
  owner = await person(A, "owner", false);
  waiter = await person(A, "cafe_waiter");
  cashier = await person(A, "cashier");
  manager = await person(A, "admin");
});
afterAll(async () => {
  await app.close();
  await pool.end();
});

describe("Roles", () => {
  it("a waiter starts with orders, menu and tables, and nothing of the money", async () => {
    const me = (await as(waiter)(http().get("/api/role-permissions/me")).expect(200)).body.data.permissions;
    expect(me.orders).toMatchObject({ read: true, write: true, update: true });
    expect(me.menu.read).toBe(true);
    expect(me.tables.read).toBe(true);
    for (const r of ["payments", "items_sold", "reports", "expenses", "customers", "staff", "settings", "roles", "devices"]) {
      expect(me[r].read).toBe(false);
    }
    await as(waiter)(http().get("/api/orders?page=1&limit=5")).expect(200);
    await as(waiter)(http().get("/api/menu/cafe")).expect(200);
    await as(waiter)(http().get("/api/tables")).expect(200);
    await as(waiter)(http().get("/api/payments/history")).expect(403);
    await as(waiter)(http().get("/api/expenses")).expect(403);
    await as(waiter)(http().get("/api/users")).expect(403);
    await as(waiter)(http().get("/api/settings/qr")).expect(403);
  });

  it("the waiter phone still reads its every-day settings", async () => {
    await as(waiter)(http().get("/api/settings/system/table-selection")).expect(200);
    await as(waiter)(http().get("/api/settings/system/waiter-menu-colors")).expect(200);
    await as(waiter)(http().get("/api/settings/system/waiter-sees-orders")).expect(200);
    await as(waiter)(http().get("/api/settings/system/menu-availability")).expect(200);
    await as(waiter)(http().get("/api/inventory/menu-availability")).expect(200);
    await as(waiter)(http().get("/api/users/public?role=cafe_waiter")).expect(200);
    await as(cashier)(http().get("/api/settings/system/cancel-password")).expect(200);
  });

  it("a waiter can never change the café's settings", async () => {
    await as(waiter)(http().put("/api/settings/system/waiter-menu-colors")).send({ waiter_menu_colors: false }).expect(403);
    await as(waiter)(http().put("/api/settings/system/waiter-sees-orders")).send({ waiter_sees_orders: true }).expect(403);
    await as(waiter)(http().put("/api/settings/system/cancel-password")).send({ cancel_password: "1234" }).expect(403);
  });

  it("cashiers confirm all at once only when the owner turned it on", async () => {
    const path = "/api/settings/system/cashier-confirm-all";
    const read = async () => (await as(cashier)(http().get(path)).expect(200)).body.data.cashier_confirm_all;
    expect(await read()).toBe(false);
    await as(cashier)(http().put(path)).send({ cashier_confirm_all: true }).expect(403);
    expect(await read()).toBe(false);
    await as(owner)(http().put(path)).send({ cashier_confirm_all: true }).expect(200);
    expect(await read()).toBe(true);
    // The till reads every switch in one go, with only its device token.
    const all = await http()
      .get("/api/settings/system/all")
      .set("X-Device-Token", A.deviceToken)
      .set("X-App-Client", "tauri-pos-app")
      .expect(200);
    expect(all.body.data.settings).toContainEqual({ key: "cashier_confirm_all", value: "true" });
    await as(owner)(http().put(path)).send({ cashier_confirm_all: false }).expect(200);
    expect(await read()).toBe(false);
  });

  it("saving everything on still keeps the money closed for a waiter", async () => {
    const res = await as(owner)(http().put("/api/role-permissions/cafe_waiter"))
      .send({ permissions: await everythingOn() })
      .expect(200);
    expect(res.body.data.permissions.payments.read).toBe(false);
    await as(waiter)(http().get("/api/payments/history")).expect(403);
    await as(waiter)(http().get("/api/staff-penalties")).expect(403);
    await as(waiter)(http().put("/api/settings/system/waiter-menu-colors")).send({ waiter_menu_colors: false }).expect(403);
  });

  it("switching off what a waiter needs is ignored", async () => {
    const res = await as(owner)(http().put("/api/role-permissions/cafe_waiter"))
      .send({ permissions: { orders: { read: false, write: false, update: false, delete: false } } })
      .expect(200);
    expect(res.body.data.permissions.orders).toMatchObject({ read: true, write: true, update: true });
    await as(waiter)(http().get("/api/orders?page=1&limit=5")).expect(200);
  });

  it("the owner sees each role's start and whether it was changed, and can go back", async () => {
    const list = (await as(owner)(http().get("/api/role-permissions")).expect(200)).body.data.roles;
    const w = list.find((r: { role: string }) => r.role === "cafe_waiter");
    expect(w.saved).toBe(true);
    expect(w.starting.orders.read).toBe(true);
    await as(owner)(http().delete("/api/role-permissions/cafe_waiter")).expect(200);
    const again = (await as(owner)(http().get("/api/role-permissions")).expect(200)).body.data.roles;
    const w2 = again.find((r: { role: string }) => r.role === "cafe_waiter");
    expect(w2.saved).toBe(false);
    expect(w2.permissions).toEqual(w2.starting);
  });

  it("only the owner changes roles", async () => {
    await as(manager)(http().put("/api/role-permissions/cafe_waiter")).send({ permissions: {} }).expect(403);
    await as(manager)(http().delete("/api/role-permissions/cafe_waiter")).expect(403);
    await as(waiter)(http().delete("/api/role-permissions/cafe_waiter")).expect(403);
  });

  it("a cashier takes payments but can't open staff or settings", async () => {
    await as(cashier)(http().get("/api/payments/history")).expect(200);
    await as(cashier)(http().get("/api/orders/cashier-queue")).expect(200);
    await as(cashier)(http().get("/api/users")).expect(403);
    await as(cashier)(http().get("/api/settings/qr")).expect(403);
  });

  it("the manager runs the café, but only the owner changes roles", async () => {
    await as(manager)(http().get("/api/payments/history")).expect(200);
    await as(manager)(http().get("/api/expenses")).expect(200);
    await as(manager)(http().get("/api/users")).expect(200);
  });
});
