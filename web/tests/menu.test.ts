import { describe, expect, it } from "vitest";
import {
  extractMenuItemsFromResponse,
  matchesSearch,
  normalizeMenuItems,
  searchKey,
} from "@/lib/ordering/menu";
import { splitItemSize } from "@/lib/ordering/item-size";

describe("menu search", () => {
  it("ignores case and accents", () => {
    expect(searchKey("  Café ")).toBe("cafe");
    expect(matchesSearch("cafe", "Café Latte")).toBe(true);
  });
  it("needs every word to match somewhere", () => {
    expect(matchesSearch("hot milk", "Hot drinks", "Milk tea")).toBe(true);
    expect(matchesSearch("hot juice", "Hot drinks", "Milk tea")).toBe(false);
    expect(matchesSearch("   ", "anything")).toBe(true);
  });
  it("finds Amharic names", () => {
    expect(matchesSearch("ቡና", "ቡና በወተት")).toBe(true);
  });
});

describe("normalizeMenuItems", () => {
  it("drops items that are not available and fills the section", () => {
    const out = normalizeMenuItems([
      { id: 1, category: "Hot Drinks", is_available: true },
      { id: 2, category: "x", is_available: false },
      { id: 3, category: "y", available: false },
      { id: 4, meta: { main_category: "kitchen", sub_category: "Meat" } },
    ]);
    expect(out.map((i) => i.id)).toEqual([1, 4]);
    expect(out[0].main_category).toBe("hot drinks");
    expect(out[1]).toMatchObject({ main_category: "kitchen", sub_category: "Meat" });
  });
  it("returns an empty list for bad input", () => {
    expect(normalizeMenuItems(null)).toEqual([]);
  });
});

describe("extractMenuItemsFromResponse", () => {
  it("finds the list in every shape the API has used", () => {
    const list = [{ id: 1 }];
    expect(extractMenuItemsFromResponse({ data: list })).toBe(list);
    expect(extractMenuItemsFromResponse({ data: { menuItems: list } })).toBe(list);
    expect(extractMenuItemsFromResponse({ data: { data: { items: list } } })).toBe(list);
    expect(extractMenuItemsFromResponse({ data: { data: list } })).toBe(list);
    expect(extractMenuItemsFromResponse(null)).toEqual([]);
  });
});

describe("splitItemSize", () => {
  it.each([
    ["Sega 1/2 Kilo", "Sega", "½ kg"],
    ["Sega 1 Kilo", "Sega", "1 kg"],
    ["Water 1/2 Liter", "Water", "½ L"],
    ["Juice (1 Liter)", "Juice", "1 L"],
    ["Amarula (Double)", "Amarula", "Double"],
    ["Tibs 1.5 kg", "Tibs", "1½ kg"],
  ])("%s → %s, %s", (full, name, size) => {
    expect(splitItemSize(full)).toEqual({ name, size });
  });
  it("leaves names without a size alone", () => {
    expect(splitItemSize("Double Black")).toEqual({ name: "Double Black", size: null });
    expect(splitItemSize("")).toEqual({ name: "", size: null });
  });
});
