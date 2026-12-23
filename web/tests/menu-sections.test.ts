import { describe, expect, it } from "vitest";
import {
  NO_SECTION,
  groupForSection,
  sectionColors,
  sectionsFromItems,
  waiterSections,
  sectionKeyOf,
  visibleSections,
  type MenuSection,
} from "@/lib/menu-sections";

const sections: MenuSection[] = [
  { name: "Kitchen1", slug: "kitchen1" },
  { name: "Bar1", slug: "bar1" },
  { name: "Coffee", slug: "coffee" },
  { name: "Hot drinks", slug: "hot-drinks" },
  { name: "Old bar", slug: "old-bar", is_active: false },
];
const groups = [
  { id: "g1", name: "Breakfast" },
  { id: "g2", name: "Lunch" },
  { id: "g3", name: "Beer" },
];
const item = (main_category: string | null, category: string | null = null, is_available = true) => ({
  main_category,
  category,
  is_available,
  type: "cafe",
});

describe("sectionKeyOf", () => {
  it("matches slugs and names in any case", () => {
    expect(sectionKeyOf(item("BAR1"), sections)).toBe("bar1");
    expect(sectionKeyOf(item("hot_drinks"), sections)).toBe("hot-drinks");
  });
  it("puts items with no known section together", () => {
    expect(sectionKeyOf(item(null), sections)).toBe(NO_SECTION);
    expect(sectionKeyOf(item("gone"), sections)).toBe(NO_SECTION);
  });
});

describe("visibleSections", () => {
  it("hides a turned-off section unless items are still in it", () => {
    expect(visibleSections(sections, []).map((s) => s.slug)).not.toContain("old-bar");
    expect(visibleSections(sections, [item("old-bar")]).map((s) => s.slug)).toContain("old-bar");
  });
});

describe("sectionColors", () => {
  it("gives every section its own colour", () => {
    const owner = sectionColors(sections);
    expect(new Set(Object.values(owner)).size).toBe(sections.length + 1);
  });
  it("does not depend on the items", () => {
    expect(sectionColors(sections)).toEqual(sectionColors([...sections]));
  });
});

describe("waiterSections", () => {
  it("mirrors the owner's sections: names, order, colours", () => {
    const items = [item("coffee"), item("bar1"), item("hot_drinks"), item("coffee")];
    const colors = sectionColors(sections);
    const got = waiterSections(sections, items);
    expect(got.map((s) => s.label)).toEqual(["Kitchen1", "Bar1", "Coffee", "Hot drinks"]);
    expect(got.map((s) => s.count)).toEqual([0, 1, 2, 1]);
    for (const s of got) expect(s.color).toBe(colors[s.id]);
  });
  it("keeps an old section while it still has items", () => {
    const got = waiterSections(sections, [item("old-bar")]);
    expect(got.map((s) => s.id)).toContain("old-bar");
  });
  it("puts items without a section last", () => {
    const got = waiterSections(sections, [item("nowhere")]);
    expect(got.at(-1)).toMatchObject({ id: NO_SECTION, count: 1 });
  });
});

describe("sectionsFromItems", () => {
  it("makes one section per main_category", () => {
    expect(sectionsFromItems([item("bar_2"), item("bar-2"), item("coffee")]).map((s) => s.slug)).toEqual(["bar-2", "coffee"]);
  });
});

describe("groupForSection", () => {
  const [kitchen, bar, coffee] = sections;
  const items = [item("kitchen1", "Breakfast"), item("kitchen1", "Lunch"), item("bar1", "Beer")];

  it("keeps a dish's own guest group when it moves", () => {
    expect(groupForSection(bar, "Breakfast", items, sections, groups)).toEqual({});
  });
  it("knows a group written the short way (soft-drinks = Soft Drinks)", () => {
    const all = [...groups, { id: "g6", name: "Soft Drinks" }];
    expect(groupForSection(kitchen, "soft-drinks", items, sections, all)).toEqual({});
  });
  it("joins the section's only guest group, without renaming or moving it", () => {
    expect(groupForSection(bar, null, items, sections, groups)).toEqual({ category: "Beer", categories: [{ id: "g3" }] });
  });
  it("uses the section's name when the section has many groups or none", () => {
    const own = (name: string) => ({ category: name, categories: [{ name, display_order: 900 }] });
    expect(groupForSection(kitchen, "", items, sections, groups)).toEqual(own("Kitchen1"));
    expect(groupForSection(coffee, undefined, items, sections, groups)).toEqual(own("Coffee"));
  });
  it("follows the section when the group is only an old section's name", () => {
    const all = [...groups, { id: "g4", name: "Coffee" }, { id: "g5", name: "Kitchen1" }];
    expect(groupForSection(kitchen, "Coffee", items, sections, all)).toEqual({
      category: "Kitchen1",
      categories: [{ id: "g5" }],
    });
  });
});
