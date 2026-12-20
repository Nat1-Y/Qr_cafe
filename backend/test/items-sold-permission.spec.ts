// The "Items sold" switch: with it on, the lists the Items sold page is built
// from (orders, payments, menu, recipes) answer even when their own switch is
// off. Reading only. No database: the role settings are faked.
import { Reflector } from "@nestjs/core";
import { ForbiddenException } from "@nestjs/common";
import { PermissionsGuard } from "../src/common/permissions/permissions.guard";
import { AlsoReadWith, RequirePermission } from "../src/common/permissions/require-permission.decorator";
import { runWithTenant } from "../src/common/tenant/tenant-context";
import { resolveLookbackDays } from "../src/common/history/lookback";

const off = { read: false, write: false, update: false, delete: false };
const on = { read: true, write: true, update: true, delete: true };

@RequirePermission("orders")
class FakeOrders {
  @AlsoReadWith("items_sold")
  list() {}
  // A list Items sold does not open.
  other() {}
}

function check(matrix: Record<string, any>, handler: keyof FakeOrders, method = "GET") {
  const service = { getEffective: async () => matrix } as any;
  const guard = new PermissionsGuard(new Reflector(), service);
  const context = {
    getHandler: () => FakeOrders.prototype[handler],
    getClass: () => FakeOrders,
    switchToHttp: () => ({ getRequest: () => ({ method, params: {} }) }),
  } as any;
  return runWithTenant(
    { businessId: "b", branchId: "br", scope: "branch", userId: "u", role: "admin" },
    () => guard.canActivate(context),
  );
}

describe("Items sold switch", () => {
  it("opens the orders list when Orders is off", async () => {
    await expect(check({ orders: off, items_sold: on }, "list")).resolves.toBe(true);
  });

  it("does nothing when Items sold is off too", async () => {
    await expect(check({ orders: off, items_sold: off }, "list")).rejects.toThrow(ForbiddenException);
  });

  it("opens only the lists marked for it", async () => {
    await expect(check({ orders: off, items_sold: on }, "other")).rejects.toThrow(ForbiddenException);
  });

  it("never lets anyone add or change", async () => {
    await expect(check({ orders: off, items_sold: on }, "list", "POST")).rejects.toThrow(ForbiddenException);
  });
});

describe("history days", () => {
  it("both managers see all past days", () => {
    expect(resolveLookbackDays("admin", {})).toBeNull();
    expect(resolveLookbackDays("fb_manager", {})).toBeNull();
  });

  it("cashiers still see only today and yesterday", () => {
    expect(resolveLookbackDays("cashier", {})).toBe(1);
  });
});
