import { describe, expect, it } from "vitest";
import {
  isStorablePrice,
  itemTypeFor,
  menuMainCategory,
  menuUnitPrice,
  orderTotal,
} from "@/lib/ordering/order-line";

describe("menuUnitPrice", () => {
  it("reads numeric strings and numbers without rounding", () => {
    expect(menuUnitPrice("60.00")).toBe(60);
    expect(menuUnitPrice("45.50")).toBe(45.5);
    expect(menuUnitPrice(75)).toBe(75);
  });
  it("gives NaN for prices that are not numbers", () => {
    expect(menuUnitPrice(null)).toBeNaN();
    expect(menuUnitPrice("")).toBeNaN();
    expect(menuUnitPrice("abc")).toBeNaN();
  });
});

describe("isStorablePrice", () => {
  it("accepts whole, non-negative birr only", () => {
    expect(isStorablePrice(0)).toBe(true);
    expect(isStorablePrice(150)).toBe(true);
    expect(isStorablePrice(12.5)).toBe(false);
    expect(isStorablePrice(-1)).toBe(false);
    expect(isStorablePrice(NaN)).toBe(false);
  });
});

describe("menuMainCategory", () => {
  it("prefers meta, then main_category, then the cleaned category", () => {
    expect(menuMainCategory({ meta: { main_category: "juice" }, main_category: "kitchen" })).toBe("juice");
    expect(menuMainCategory({ main_category: "kitchen" })).toBe("kitchen");
    expect(menuMainCategory({ category: "  Hot Drinks " })).toBe("hot drinks");
    expect(menuMainCategory({})).toBe("other");
  });
});

describe("itemTypeFor", () => {
  it("makes barista lines drinks and the rest food", () => {
    expect(itemTypeFor("barista")).toBe("beverage");
    expect(itemTypeFor("kitchen")).toBe("food");
    expect(itemTypeFor("Barista")).toBe("food");
  });
});

describe("orderTotal", () => {
  it("sums price × quantity and rounds to cents", () => {
    expect(orderTotal([])).toBe(0);
    expect(orderTotal([{ unit_price: 0.1, quantity: 3 }])).toBe(0.3);
    expect(
      orderTotal([
        { unit_price: 45.5, quantity: 3 },
        { unit_price: 60, quantity: 2 },
      ]),
    ).toBe(256.5);
  });
});
