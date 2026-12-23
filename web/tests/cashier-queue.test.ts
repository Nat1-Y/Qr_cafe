import { describe, expect, it } from "vitest";
import {
  buildSettleTasks,
  canAddItems,
  canCancel,
  deptLabelsFrom,
  initials,
  itemSubtotal,
  itemsForDept,
  itemsPreview,
  localDay,
  prettyDept,
  settleKey,
  settleTotal,
  timeAgo,
  type QueueOrder,
} from "@/lib/cashier/queue";
import { stillToPay, waiterStats } from "@/components/cashier/waiters/stats";

const orderA: QueueOrder = {
  id: "a",
  total_amount: 380,
  department_dues: [
    { department: "barista", subtotal: 60, settled: false },
    { department: "kitchen", subtotal: 320, settled: true },
  ],
};
const orderB: QueueOrder = {
  id: "b",
  total_amount: 100,
  department_dues: [{ department: "kitchen", subtotal: 100, settled: false }],
};

describe("settle tasks", () => {
  it("makes one task per whole order", () => {
    const tasks = buildSettleTasks([orderA, orderB], false);
    expect(tasks.map(settleKey)).toEqual(["a", "b"]);
    expect(settleTotal(tasks)).toBe(480);
  });

  it("makes one task per unpaid section when working by section", () => {
    const tasks = buildSettleTasks([orderA, orderB], true);
    expect(tasks.map(settleKey)).toEqual(["a:barista", "b:kitchen"]);
    expect(settleTotal(tasks)).toBe(160);
  });
});

describe("canAddItems", () => {
  it("allows open and served orders that are not paid", () => {
    expect(canAddItems({ status: "pending" })).toBe(true);
    expect(canAddItems({ status: "DONE", payment_status: "unpaid" })).toBe(true);
    expect(canAddItems({ status: "pending", payment_status: "paid" })).toBe(false);
    expect(canAddItems({ status: "cancelled" })).toBe(false);
    expect(canAddItems(null)).toBe(false);
  });
});

describe("sections", () => {
  it("names sections from the menu, else tidies the slug", () => {
    const labels = deptLabelsFrom([{ name: "Hot Drinks" }, { slug: "kitchen", name: "Kitchen" }, null, {}]);
    expect(labels).toEqual({ "hot-drinks": "Hot Drinks", kitchen: "Kitchen" });
    expect(prettyDept("hot-drinks", labels)).toBe("Hot Drinks");
    expect(prettyDept("fresh_juice", labels)).toBe("Fresh Juice");
    expect(prettyDept("", labels)).toBe("—");
    expect(deptLabelsFrom("nope")).toEqual({});
  });

  it("finds the items of one section", () => {
    const items = [{ main_category: "Kitchen " }, { main_category: "barista" }, {}];
    expect(itemsForDept(items, "kitchen")).toHaveLength(1);
    expect(itemsForDept(items, "other")).toHaveLength(1);
    expect(itemsForDept(undefined, "kitchen")).toEqual([]);
  });

  it("reads every spelling of a section as the same one", () => {
    const items = [{ main_category: "Hot Drinks" }, { main_category: "hot_drinks" }, { main_category: "hot-drinks" }];
    expect(itemsForDept(items, "hot-drinks")).toHaveLength(3);
  });

  it("doesn't offer cancel when other sections are in the order", () => {
    expect(canCancel({ id: "o1" })).toBe(true);
    expect(canCancel({ id: "o1", other_sections: true })).toBe(false);
  });
});

describe("item money and text", () => {
  it("uses the subtotal, else price × quantity", () => {
    expect(itemSubtotal({ subtotal: "90" })).toBe(90);
    expect(itemSubtotal({ unit_price: 45, quantity: "2" })).toBe(90);
    expect(itemSubtotal({ subtotal: 0, unit_price: 10, quantity: 3 })).toBe(30);
    expect(itemSubtotal(null)).toBe(0);
  });

  it("previews up to three items", () => {
    const items = [
      { name: "Tea", quantity: 2 },
      { menu_item_name: "Firfir", quantity: "1" },
      { name: "Ful" },
      { name: "Shiro" },
    ];
    expect(itemsPreview(items)).toBe("2x Tea, 1x Firfir, 1x Ful +1 more");
    expect(itemsPreview([])).toBe("");
  });

  it("says how long ago", () => {
    const now = Date.parse("2026-11-24T10:00:00Z");
    expect(timeAgo("2026-11-24T09:59:30Z", now)).toBe("30s ago");
    expect(timeAgo("2026-11-24T09:55:00Z", now)).toBe("5m ago");
    expect(timeAgo("2026-11-24T07:00:00Z", now)).toBe("3h ago");
    expect(timeAgo("not a date", now)).toBe("");
  });

  it("gives local days and initials", () => {
    const from = new Date(2026, 0, 1, 12);
    expect(localDay(0, from)).toBe("2026-01-01");
    expect(localDay(1, from)).toBe("2025-12-31");
    expect(initials("Selam Tadesse Bekele")).toBe("ST");
    expect(initials("")).toBe("?");
  });
});

describe("waiterStats", () => {
  const orders = [
    { id: 1, status: "pending", total_amount: "100", created_at: "2026-11-10T09:00:00" },
    { id: 2, status: "done", total_amount: "50", created_at: "2026-11-10T10:00:00" },
    { id: 3, status: "pending", payment_status: "paid", total_amount: "30", created_at: "2026-11-10T11:00:00" },
    { id: 4, status: "cancelled", total_amount: "999", created_at: "2026-11-10T12:00:00" },
    { id: 5, status: "pending", total_amount: "7", created_at: "2026-11-11T12:00:00" },
  ];

  it("counts orders, money taken and money still owed in the dates", () => {
    const s = waiterStats(orders, { from: "2026-11-10", to: "2026-11-10" });
    expect(s.created).toBe(4);
    // Order 2 is served ("done") but not paid: it is still owed.
    expect(s.served).toBe(1);
    expect(s.revenue).toBe(30);
    expect(s.pending).toBe(150);
  });

  it("still to pay is the sum of the unpaid list", () => {
    expect(stillToPay([{ total_amount: 60 }, { total_amount: "40.5" }, {}])).toBe(100.5);
    expect(stillToPay([])).toBe(0);
  });

  it("uses every order when no dates are picked", () => {
    expect(waiterStats(orders, {}).created).toBe(5);
  });
});
