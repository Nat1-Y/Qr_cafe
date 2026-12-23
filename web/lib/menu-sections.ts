// The owner's Menu page is sorted by SECTION only (Kitchen, Bar 1, Coffee…).
// The owner never sees a second list of "categories". Guests' phones still
// group the dishes by the item's category, so that value is looked after here,
// quietly, when an item is added or moved to another section.
// Pure functions only, so they are easy to test.

import { departmentColors } from "@/lib/ordering/department-colors";

export type MenuSection = {
  id?: string;
  name: string;
  slug: string;
  is_active?: boolean;
  display_order?: number;
};

export type GuestGroup = { id: string; name: string };

type SectionedItem = {
  main_category: string | null;
  category?: string | null;
  is_available?: boolean;
  type?: string | null;
};

/** Key of the group for items that have no section yet. */
export const NO_SECTION = "_none";

/** Grey, for items without a section: every real section has a real colour. */
export const NO_SECTION_COLOR = "#64748b";

/** New guest groups go after the ones the café already put in order. */
const LAST = 900;

const key = (value: unknown) => String(value ?? "").trim().toLowerCase();

/** "Hot_drinks" and "hot-drinks" are the same section. */
const looseKey = (value: unknown) => key(value).replace(/[^\p{L}\p{N}]+/gu, "-").replace(/(^-|-$)/g, "");

/** The section's slug for an item, or NO_SECTION. */
export function sectionKeyOf(item: Pick<SectionedItem, "main_category">, sections: MenuSection[]): string {
  const value = looseKey(item.main_category);
  if (!value) return NO_SECTION;
  const found = sections.find((s) => looseKey(s.slug) === value) ?? sections.find((s) => looseKey(s.name) === value);
  return found?.slug ?? NO_SECTION;
}

/** Sections to show: the ones in use, and any old one that still has items. */
export function visibleSections(sections: MenuSection[], items: SectionedItem[]): MenuSection[] {
  const used = new Set(items.map((it) => sectionKeyOf(it, sections)));
  return sections.filter((s) => s.is_active !== false || used.has(s.slug));
}

/**
 * One bold colour per section, from the owner's section list alone, so the
 * owner's Menu page, the waiter's section buttons and the tablets page always
 * show the same colour for the same section.
 */
export function sectionColors(sections: MenuSection[]): Record<string, string> {
  const colors = departmentColors(sections.map((s) => key(s.slug)));
  const out: Record<string, string> = { [NO_SECTION]: NO_SECTION_COLOR };
  for (const s of sections) out[s.slug] = colors[key(s.slug)];
  return out;
}

/** Sections made from the items alone, for when the section list can't be loaded. */
export function sectionsFromItems(items: SectionedItem[]): MenuSection[] {
  const out: MenuSection[] = [];
  for (const it of items) {
    const slug = looseKey(it.main_category);
    if (!slug || out.some((s) => s.slug === slug)) continue;
    const name = String(it.main_category).trim().replace(/[-_]+/g, " ");
    out.push({ name: name.charAt(0).toUpperCase() + name.slice(1), slug });
  }
  return out;
}

export type WaiterSection = { id: string; label: string; count: number; color: string };

/**
 * The waiter's section buttons: the same sections as the owner's Menu page,
 * with the same names, in the same order, in the same colours. Items with no
 * section go last under "No section".
 */
export function waiterSections(sections: MenuSection[], items: SectionedItem[], noSectionLabel = "No section"): WaiterSection[] {
  const colors = sectionColors(sections);
  const count: Record<string, number> = {};
  for (const it of items) {
    const k = sectionKeyOf(it, sections);
    count[k] = (count[k] ?? 0) + 1;
  }
  const out = visibleSections(sections, items).map((s) => ({
    id: s.slug,
    label: s.name,
    count: count[s.slug] ?? 0,
    color: colors[s.slug],
  }));
  if (count[NO_SECTION]) out.push({ id: NO_SECTION, label: noSectionLabel, count: count[NO_SECTION], color: NO_SECTION_COLOR });
  return out;
}

/** What to send to the server for the guest group ({} = leave it as it is). */
export type GroupPatch = { category?: string; categories?: Array<{ id: string } | { name: string; display_order: number }> };

/**
 * The guest group for an item that is new in `section`.
 * - A dish that already has a group of its own ("Breakfast") keeps it.
 * - Otherwise it joins the section's guest group when the section has exactly
 *   one; if not, its group is named after the section.
 */
export function groupForSection(
  section: MenuSection,
  currentCategory: string | null | undefined,
  items: SectionedItem[],
  sections: MenuSection[],
  groups: GuestGroup[],
): GroupPatch {
  const isSectionName = (name: unknown) =>
    sections.some((s) => looseKey(s.name) === looseKey(name) || looseKey(s.slug) === looseKey(name));
  // Items loaded by script hold "soft-drinks" for the group "Soft Drinks".
  const listed = (name: unknown) => (looseKey(name) ? groups.find((g) => looseKey(g.name) === looseKey(name)) : undefined);

  if (listed(currentCategory) && !isSectionName(currentCategory)) return {};

  const inSection = new Set<string>();
  for (const it of items) {
    if (sectionKeyOf(it, sections) !== section.slug) continue;
    const group = listed(it.category);
    if (group) inSection.add(group.name);
  }
  const only = inSection.size === 1 ? listed([...inSection][0]) : undefined;
  const group = (only && !isSectionName(only.name) ? only : undefined) ?? listed(section.name);
  return group
    ? // By id: the group keeps its name and its place on the guest menu.
      { category: group.name, categories: [{ id: group.id }] }
    : { category: section.name, categories: [{ name: section.name, display_order: LAST }] };
}
