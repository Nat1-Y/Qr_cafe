import { describe, expect, it } from "vitest";
import {
  adjustBody,
  countLowOverall,
  isLow,
  isTrackedAt,
  placeStats,
  qtyAt,
  suggestPiecesPerUnit,
  withUnits,
  type StockItem,
  type StockPlace,
} from "@/lib/inventory/stock";

const store: StockPlace = { id: "store", name: "Main store", slug: "main", location_type: "storage", is_default: true };
const bar: StockPlace = { id: "bar", name: "Bar", slug: "bar", location_type: "prep_station", is_default: false };

const milk: StockItem = {
  id: "milk",
  name: "Milk",
  unit: "l",
  base_unit: "ml",
  min_quantity: 2000,
  stock_by_location: [
    { location_id: "store", quantity: 5000 },
    { location_id: "bar", quantity: 500 },
  ],
};
const cups: StockItem = { id: "cups", name: "Cups", unit: "box", base_unit: "piece", min_quantity: 0 };
const sugar: StockItem = {
  id: "sugar",
  name: "Sugar",
  unit: "kg",
  base_unit: "g",
  min_quantity: 1000,
  stock_by_location: [{ location_id: "bar", quantity: 0 }],
};

describe("where stock is", () => {
  it("reads the amount at a place", () => {
    expect(qtyAt(milk, "bar")).toBe(500);
    expect(qtyAt(milk, "kitchen")).toBe(0);
  });

  it("shows items with no stock rows in the main place only", () => {
    expect(isTrackedAt(cups, store)).toBe(true);
    expect(isTrackedAt(cups, bar)).toBe(false);
    expect(isTrackedAt(sugar, store)).toBe(false);
    expect(isTrackedAt(sugar, bar)).toBe(true);
  });

  it("counts per place", () => {
    const s = placeStats([store, bar], [milk, cups, sugar]);
    expect(s.store).toEqual({ inStock: 1, lowStock: 0, totalItems: 2 });
    expect(s.bar).toEqual({ inStock: 1, lowStock: 2, totalItems: 2 });
  });

  it("counts items low across all places", () => {
    expect(countLowOverall([milk, cups, sugar])).toBe(1);
    expect(isLow(0, 0)).toBe(false);
    expect(isLow(1, "2")).toBe(true);
  });
});

describe("units", () => {
  it("knows the size of one unit in another", () => {
    expect(suggestPiecesPerUnit("kg", "g")).toBe(1000);
    expect(suggestPiecesPerUnit("l", "ml")).toBe(1000);
    expect(suggestPiecesPerUnit("dozen", "piece")).toBe(12);
    expect(suggestPiecesPerUnit("box", "box")).toBe(1);
    expect(suggestPiecesPerUnit("box", "piece")).toBeNull();
    expect(suggestPiecesPerUnit("kg", "ml")).toBeNull();
  });

  it("fills in the size only when it is known", () => {
    const f = { unit: "box", base_unit: "piece", pieces_per_unit: "24" };
    expect(withUnits(f, { unit: "kg", base_unit: "g" }).pieces_per_unit).toBe("1000");
    expect(withUnits(f, { unit: "carton" }).pieces_per_unit).toBe("24");
  });
});

describe("adjustBody", () => {
  const base = { piecesPerUnit: 12 };
  it("sets an exact amount, in small units", () => {
    expect(adjustBody("bar", { ...base, mode: "set", value: "3", unit: "purchase" })).toEqual({
      ok: true,
      body: { location_id: "bar", quantity: 36 },
    });
  });

  it("adds or takes away", () => {
    expect(adjustBody("bar", { ...base, mode: "delta", value: "-2", unit: "base" })).toEqual({
      ok: true,
      body: { location_id: "bar", delta: -2 },
    });
  });

  it("refuses an empty, zero or negative amount with plain words", () => {
    expect(adjustBody("bar", { ...base, mode: "set", value: "", unit: "base" })).toEqual({
      ok: false,
      error: "Enter an amount.",
    });
    expect(adjustBody("bar", { ...base, mode: "delta", value: "0", unit: "base" })).toMatchObject({ ok: false });
    expect(adjustBody("bar", { ...base, mode: "set", value: "-1", unit: "base" })).toEqual({
      ok: false,
      error: "The amount can't be below zero.",
    });
  });
});
