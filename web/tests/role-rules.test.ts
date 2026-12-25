import { describe, expect, it } from "vitest";
import {
  ALL_STORES,
  CONFIGURABLE_ROLES,
  RESOURCES,
  ROLE_RULES,
  SWITCHES,
  allAllowedMatrix,
  applyLocks,
  effectiveMatrix,
  lockOf,
  startingMatrix,
  type PermissionMatrix,
} from "@/lib/shared/role-rules";
import { RESOURCES as WEB_RESOURCES } from "@/lib/permissions";

const MONEY = ["payments", "items_sold", "reports", "expenses", "customers", "order_cancellation"];
const FLOOR = ["cafe_waiter", "tablet", "host", "supervisor", "housekeeping"];

/** What the old page saved when the owner pressed Save without changes. */
const oldAllOn = (): PermissionMatrix => {
  const m: PermissionMatrix = {};
  for (const r of RESOURCES) m[r] = { read: true, write: true, update: true, delete: true };
  return m;
};

const anyOn = (m: PermissionMatrix, r: string) =>
  !!m[r] && (m[r].read || m[r].write || m[r].update || m[r].delete);

describe("role rules", () => {
  it("the web pages list every resource the server knows", () => {
    expect(WEB_RESOURCES.map((r) => r.id).sort()).toEqual([...RESOURCES].sort());
  });

  it("a waiter starts with orders, menu and tables only", () => {
    const m = startingMatrix("cafe_waiter");
    expect(m.orders).toMatchObject({ read: true, write: true, update: true, delete: false });
    expect(m.menu).toMatchObject({ read: true, write: false });
    expect(m.tables).toMatchObject({ read: true, write: false });
    for (const r of [...MONEY, "staff", "settings", "roles", "devices", "inventory"]) {
      expect(anyOn(m, r), r).toBe(false);
    }
  });

  it("floor staff never get the money or the settings, even if saved", () => {
    for (const role of FLOOR) {
      const m = effectiveMatrix(role, oldAllOn());
      for (const r of [...MONEY, "staff", "settings", "roles", "devices", "payment_methods"]) {
        expect(anyOn(m, r), `${role} ${r}`).toBe(false);
      }
    }
  });

  it("a waiter keeps what the work needs, even if the owner saved it off", () => {
    const off: PermissionMatrix = { orders: { read: false, write: false, update: false, delete: false } };
    const m = effectiveMatrix("cafe_waiter", off);
    expect(m.orders).toMatchObject({ read: true, write: true, update: true });
  });

  it("a cashier takes payments but never manages staff, roles or settings", () => {
    const m = effectiveMatrix("cashier", oldAllOn());
    expect(m.payments).toMatchObject({ read: true, write: true, update: true });
    expect(m.payment_methods).toMatchObject({ read: true, write: false });
    for (const r of ["staff", "settings", "roles", "devices", "staff_penalty"]) expect(anyOn(m, r), r).toBe(false);
  });

  it("roles with their own pages always get their starting set", () => {
    for (const role of ["storekeeper", "purchaser", "control_person", "tablet"]) {
      expect(effectiveMatrix(role, oldAllOn())).toEqual(startingMatrix(role));
      expect(anyOn(startingMatrix(role), "orders")).toBe(false);
      expect(anyOn(startingMatrix(role), "payments")).toBe(false);
    }
  });

  it("a Tablet person has nothing in the dashboard, even if saved", () => {
    const m = effectiveMatrix("tablet", oldAllOn());
    for (const r of RESOURCES) expect(anyOn(m, r), r).toBe(false);
    expect(effectiveMatrix("barista", oldAllOn())).toEqual(m);
  });

  it("owners have everything", () => {
    expect(effectiveMatrix("owner", null)).toEqual(allAllowedMatrix());
    expect(startingMatrix("business_admin")).toEqual(allAllowedMatrix());
  });

  it("old role names and unknown roles are plain floor staff", () => {
    expect(startingMatrix("waiter")).toEqual(startingMatrix("cafe_waiter"));
    const other = startingMatrix("employee");
    expect(other.orders.read).toBe(true);
    expect(other.orders.write).toBe(false);
    for (const r of MONEY) expect(anyOn(other, r), r).toBe(false);
  });

  it("a resource the owner never saved keeps the role's start", () => {
    const m = effectiveMatrix("admin", { menu: { read: true, write: false, update: false, delete: false } });
    expect(m.menu.write).toBe(false);
    expect(m.payments).toMatchObject({ read: true, write: true });
  });

  it("only real switches are kept: unused actions stay off", () => {
    const m = applyLocks("admin", oldAllOn());
    expect(m.orders.delete).toBe(false); // cancelling is its own switch
    expect(m.order_cancellation.read).toBe(false);
    expect(m.order_cancellation.delete).toBe(true);
  });

  it("'every store' survives saving, picked stores stay as they are", () => {
    const fb = startingMatrix("fb_manager");
    expect(fb.inventory.locations).toEqual([ALL_STORES]);
    const picked = effectiveMatrix("fb_manager", {
      inventory: { read: true, write: false, update: false, delete: false, locations: ["s1", "s2"] },
    });
    expect(picked.inventory.locations).toEqual(["s1", "s2"]);
  });

  it("every locked switch is a real switch, and no switch is both locked on and off", () => {
    for (const role of CONFIGURABLE_ROLES) {
      const rule = ROLE_RULES[role];
      for (const part of [rule.start, rule.needed, rule.never]) {
        for (const [r, keys] of Object.entries(part)) {
          const real = SWITCHES[r as keyof typeof SWITCHES].map((s) => s.key);
          for (const k of keys ?? []) expect(real, `${role} ${r} ${k}`).toContain(k);
        }
      }
      for (const [r, keys] of Object.entries(rule.needed)) {
        for (const k of keys ?? []) expect(rule.never[r as keyof typeof rule.never] ?? [], `${role} ${r} ${k}`).not.toContain(k);
      }
    }
    expect(lockOf("cafe_waiter", "payments", "see")).toBe("off");
    expect(lockOf("cafe_waiter", "orders", "add")).toBe("on");
    expect(lockOf("admin", "payments", "see")).toBe(null);
  });

  it("every starting setting is a plain No, Only look or Yes (the Roles page has only those)", () => {
    for (const role of CONFIGURABLE_ROLES) {
      const m = startingMatrix(role);
      for (const r of RESOURCES) {
        const on = SWITCHES[r].map((d) => d.actions.every((a) => m[r][a]));
        const yes = on.every(Boolean);
        const no = on.every((x) => !x);
        const look = SWITCHES[r][0].key === "see" && on[0] && on.slice(1).every((x) => !x);
        expect(yes || no || look, `${role} ${r}`).toBe(true);
      }
    }
  });
});
