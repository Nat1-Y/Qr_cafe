import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { ownFirstPage, roleMayOpen } from "../lib/role-pages";
import { proxy } from "../proxy";

const inOneHour = () => Math.floor(Date.now() / 1000) + 3600;
const token = (role: string, exp = inOneHour()) =>
  `h.${Buffer.from(JSON.stringify({ role, exp })).toString("base64url")}.s`;

/** Where the browser is sent for this address, or null when the page itself opens. */
function visit(path: string, cookies: Record<string, string>) {
  const req = new NextRequest(`https://cafe.test${path}`, {
    headers: { cookie: Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join("; ") },
  });
  const res = proxy(req);
  const to = res.headers.get("location");
  return { to: to ? new URL(to).pathname : null, setCookie: res.headers.get("set-cookie") ?? "" };
}

const STAFF = ["storekeeper", "purchaser", "control_person", "admin", "fb_manager", "finance", "accountant", "supervisor", "housekeeping", "buyer"];

describe("each role goes straight to its own first page", () => {
  const first: Record<string, string> = {
    super_admin: "/dashboard/overview",
    owner: "/dashboard/home",
    storekeeper: "/dashboard/store/locations",
    purchaser: "/dashboard/purchases",
    fb_manager: "/dashboard/fb",
    supervisor: "/dashboard/housekeeping",
    housekeeping: "/dashboard/housekeeping",
    buyer: "/dashboard/buying",
    control_person: "/dashboard/cash-in",
    admin: "/dashboard/orders",
  };
  for (const [role, page] of Object.entries(first)) {
    it(`${role} → ${page}`, () => {
      for (const from of ["/", "/branch", "/login"]) {
        expect(visit(from, { pa_token: token(role) }).to).toBe(page);
      }
      // And that page really opens for them: no sending round in circles.
      expect(visit(page, { pa_token: token(role) }).to).toBeNull();
    });
  }
});

describe("staff never get the owner's pages", () => {
  it("is stopped before the page is sent", () => {
    for (const role of STAFF) {
      for (const page of ["/dashboard/home", "/dashboard/daily", "/dashboard/payments/mine", "/dashboard/debts", "/dashboard/expenses/profit", "/dashboard/store/day-book"]) {
        expect(visit(page, { pa_token: token(role) }).to).toBe(ownFirstPage(role) ?? "/dashboard/orders");
      }
    }
  });
  it("keeps storekeepers and purchasers out of orders and payments", () => {
    expect(visit("/dashboard/orders", { pa_token: token("storekeeper") }).to).toBe("/dashboard/store/locations");
    expect(visit("/dashboard/payments", { pa_token: token("purchaser") }).to).toBe("/dashboard/purchases");
    expect(roleMayOpen("storekeeper", "/dashboard/store/locations/abc")).toBe(true);
    expect(roleMayOpen("storekeeper", "/dashboard/storeroom")).toBe(false);
  });
  it("gives the control person only Cash in, and Cash in only to them and owners", () => {
    for (const page of ["/dashboard/orders", "/dashboard/payments", "/dashboard/settings/cash-in", "/dashboard/store"]) {
      expect(visit(page, { pa_token: token("control_person") }).to).toBe("/dashboard/cash-in");
    }
    expect(roleMayOpen("control_person", "/dashboard/profile")).toBe(true);
    for (const role of ["cashier", "admin", "storekeeper", "purchaser"]) {
      expect(roleMayOpen(role, "/dashboard/cash-in")).toBe(false);
      expect(roleMayOpen(role, "/dashboard/settings/cash-in")).toBe(false);
    }
    expect(roleMayOpen("owner", "/dashboard/cash-in")).toBe(true);
    expect(roleMayOpen("owner", "/dashboard/settings/cash-in")).toBe(true);
  });
  it("shows what the control person wrote only to owners and the F&B manager", () => {
    expect(roleMayOpen("owner", "/dashboard/control-report")).toBe(true);
    expect(roleMayOpen("fb_manager", "/dashboard/control-report")).toBe(true);
    for (const role of ["control_person", "cashier", "admin", "storekeeper", "finance", "waiter"]) {
      expect(roleMayOpen(role, "/dashboard/control-report")).toBe(false);
    }
    expect(visit("/dashboard/control-report", { pa_token: token("fb_manager") }).to).toBeNull();
    expect(visit("/dashboard/control-report", { pa_token: token("control_person") }).to).toBe("/dashboard/cash-in");
  });
  it("leaves owners and managers alone", () => {
    expect(visit("/dashboard/payments/mine", { pa_token: token("owner") }).to).toBeNull();
    expect(visit("/dashboard/payments", { pa_token: token("admin") }).to).toBeNull();
  });
});

describe("a Tablet person", () => {
  it("never opens a dashboard page, only the order tablet", () => {
    for (const role of ["tablet", "kitchen_staff", "barista"]) {
      expect(roleMayOpen(role, "/dashboard/orders")).toBe(false);
      expect(roleMayOpen(role, "/dashboard/menu")).toBe(false);
      expect(ownFirstPage(role)).toBe("/kitchen");
      expect(visit("/dashboard/store/locations", { pa_token: token(role) }).to).toBe("/kitchen");
    }
  });
  it("the order tablet page sends a storekeeper to their own pages, keeps tablet people and owners", () => {
    expect(visit("/kitchen", { pa_token: token("storekeeper") }).to).toBe("/dashboard/store/locations");
    expect(visit("/kitchen", { pa_token: token("tablet") }).to).toBeNull();
    expect(visit("/kitchen", { pa_token: token("owner") }).to).toBeNull();
  });
});

describe("a sign-in that ran out", () => {
  it("goes to the sign-in page at once and is forgotten", () => {
    const old = token("storekeeper", Math.floor(Date.now() / 1000) - 60);
    const res = visit("/dashboard/store/locations", { pa_token: old, pa_signin: encodeURIComponent("branch/pin") });
    expect(res.to).toBe("/branch/pin");
    expect(res.setCookie).toMatch(/pa_token=;/);
    expect(visit("/branch", { pa_token: old }).to).toBeNull();
  });
});
