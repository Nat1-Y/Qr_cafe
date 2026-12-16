import { beforeEach, describe, expect, it, vi } from "vitest";

// The money actions call the cashier API; replace it with fakes.
const api = vi.hoisted(() => ({
  payments: { settleDepartment: vi.fn(), create: vi.fn(), confirm: vi.fn() },
  orders: { updateStatus: vi.fn() },
  settings: { getCancelPasswordStatus: vi.fn(), verifyCancelPassword: vi.fn() },
  menu: { getMainCategories: vi.fn() },
}));
vi.mock("@/lib/cashier/api", () => ({ cashierServices: api }));

import {
  cancelOrder,
  checkCancelPin,
  fetchCancelPinRequired,
  fetchDeptList,
  paymentsResultMessage,
  takePayment,
  takePayments,
} from "@/lib/cashier/settle";

const order = { id: "o1", total_amount: 380 };

beforeEach(() => {
  vi.resetAllMocks();
});

describe("takePayment", () => {
  it("settles one section through settleDepartment", async () => {
    await takePayment({ kind: "department", order, due: { department: "kitchen", subtotal: 320, settled: false } }, "card", "u1");
    expect(api.payments.settleDepartment).toHaveBeenCalledWith({
      order_id: "o1",
      department: "kitchen",
      payment_method: "card",
      processed_by: "u1",
    });
    expect(api.payments.create).not.toHaveBeenCalled();
  });

  it("saves a whole-order payment, then confirms it", async () => {
    api.payments.create.mockResolvedValue({ data: { data: { payment: { id: "p9" } } } });
    await takePayment({ kind: "whole", order }, "cash", "u1");
    expect(api.payments.create).toHaveBeenCalledWith({
      order_id: "o1",
      amount: 380,
      payment_method: "cash",
      status: "paid",
      processed_by: "u1",
    });
    expect(api.payments.confirm).toHaveBeenCalledWith("p9", { processed_by: "u1" });
  });

  it("pays only the cashier's own unpaid sections of a section order", async () => {
    const department_dues = [
      { department: "bar1", subtotal: 50, settled: false },
      { department: "coffee", subtotal: 30, settled: false },
      { department: "kitchen", subtotal: 0, settled: true },
    ];
    await takePayment({ kind: "whole", order: { ...order, section_scoped: true, department_dues } }, "cash", "u1");
    expect(api.payments.settleDepartment.mock.calls.map(([b]) => b.department)).toEqual(["bar1", "coffee"]);
    expect(api.payments.create).not.toHaveBeenCalled();
  });

  it("skips the confirm when the server sends no payment id", async () => {
    api.payments.create.mockResolvedValue({ data: {} });
    await takePayment({ kind: "whole", order }, "cash");
    expect(api.payments.confirm).not.toHaveBeenCalled();
  });
});

describe("takePayments", () => {
  it("goes one by one, counts failures and reports progress", async () => {
    api.payments.create
      .mockResolvedValueOnce({ data: { payment: { id: "p1" } } })
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce({ data: { payment: { id: "p3" } } });
    const progress: number[] = [];
    const tasks = ["a", "b", "c"].map((id) => ({ kind: "whole" as const, order: { id, total_amount: 1 } }));
    const result = await takePayments(tasks, "cash", "u1", (done) => progress.push(done));
    expect(result).toEqual({ ok: 2, fail: 1 });
    expect(progress).toEqual([1, 2, 3]);
    expect(api.payments.confirm).toHaveBeenCalledTimes(2);
  });

  it("explains the result in plain words", () => {
    expect(paymentsResultMessage({ ok: 3, fail: 0 }, " for Table 4")).toEqual({
      kind: "success",
      text: "Paid 3 orders for Table 4",
    });
    expect(paymentsResultMessage({ ok: 1, fail: 0 }).text).toBe("Paid 1 order");
    expect(paymentsResultMessage({ ok: 0, fail: 1 }).kind).toBe("error");
    expect(paymentsResultMessage({ ok: 2, fail: 1 })).toEqual({
      kind: "warning",
      text: "Paid 2. 1 didn't go through. Please try again.",
    });
  });
});

describe("cancel", () => {
  it("cancels the order and records a cancelled payment", async () => {
    await cancelOrder(order, "u1");
    expect(api.orders.updateStatus).toHaveBeenCalledWith("o1", { status: "cancelled" });
    expect(api.payments.create).toHaveBeenCalledWith(expect.objectContaining({ order_id: "o1", status: "cancelled" }));
  });

  it("reads whether a PIN is needed, and treats errors as no", async () => {
    api.settings.getCancelPasswordStatus.mockResolvedValueOnce({ data: { data: { is_set: true } } });
    expect(await fetchCancelPinRequired()).toBe(true);
    api.settings.getCancelPasswordStatus.mockRejectedValueOnce(new Error("offline"));
    expect(await fetchCancelPinRequired()).toBe(false);
  });

  it("checks the PIN", async () => {
    api.settings.verifyCancelPassword.mockResolvedValueOnce({ data: { valid: false } });
    expect(await checkCancelPin("1234")).toBe(false);
    api.settings.verifyCancelPassword.mockResolvedValueOnce({ data: { data: { valid: true } } });
    expect(await checkCancelPin("1234")).toBe(true);
  });
});

describe("fetchDeptList", () => {
  it("finds the list in each response shape", async () => {
    const list = [{ name: "Kitchen" }];
    api.menu.getMainCategories.mockResolvedValueOnce({ data: { data: { mainCategories: list } } });
    expect(await fetchDeptList()).toBe(list);
    api.menu.getMainCategories.mockResolvedValueOnce({ data: { data: list } });
    expect(await fetchDeptList()).toBe(list);
    api.menu.getMainCategories.mockRejectedValueOnce(new Error("x"));
    expect(await fetchDeptList()).toEqual([]);
  });
});
