// The one rule for "which store location does a recipe take its stock from".
//
// Orders (that use stock up), the stock check before an order, the "how many
// can we still make" numbers and the recipe screen all call this, so they
// always agree.
//
//   fixed_location   → the location picked on the recipe, while it is still
//                      in use. If it was turned off, fall back like below.
//   default_location → the main location.
//   by_menu_category → the location linked to the item's section (for
//                      example Bar ↔ Barista); with no link, the main location.
//
// "Main location" = the active location marked main; if none is marked, the
// first active one. Locations that are turned off are never used.

export const RECIPE_STRATEGIES = [
  "by_menu_category",
  "fixed_location",
  "default_location",
] as const;

export type RecipeStrategy = (typeof RECIPE_STRATEGIES)[number];

export type LocationLike = {
  id: string;
  name?: string | null;
  is_default?: boolean | null;
  is_active?: boolean | null;
  deleted_at?: Date | string | null;
  display_order?: number | null;
  linked_main_category_slug?: string | null;
};

type RecipeLike = {
  deduct_strategy?: string | null;
  deduct_from_location_id?: string | null;
};

type MenuItemLike = { main_category?: string | null } | null | undefined;

const norm = (value: unknown) =>
  String(value ?? "")
    .trim()
    .toLowerCase();

export const isRecipeStrategy = (value: unknown): value is RecipeStrategy =>
  (RECIPE_STRATEGIES as readonly string[]).includes(String(value));

/** Locations that may be used: turned on and not deleted, in display order. */
export function usableLocations<T extends LocationLike>(locations: T[]): T[] {
  return locations
    .filter((l) => l.is_active !== false && !l.deleted_at)
    .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0));
}

/** Why this location was chosen, in plain words for the recipe screen. */
export type LocationReason = "picked" | "section" | "main";

export function resolveRecipeLocation<T extends LocationLike>(
  recipe: RecipeLike,
  menuItem: MenuItemLike,
  locations: T[],
): { location: T; reason: LocationReason } | null {
  const usable = usableLocations(locations);
  if (usable.length === 0) return null;
  const main = usable.find((l) => l.is_default) ?? usable[0];
  const strategy = isRecipeStrategy(recipe.deduct_strategy)
    ? recipe.deduct_strategy
    : "by_menu_category";

  if (strategy === "fixed_location" && recipe.deduct_from_location_id) {
    const picked = usable.find((l) => l.id === recipe.deduct_from_location_id);
    if (picked) return { location: picked, reason: "picked" };
  }

  if (strategy === "default_location") {
    return { location: main, reason: "main" };
  }

  const section = norm(menuItem?.main_category);
  if (section) {
    const linked = usable.find((l) => norm(l.linked_main_category_slug) === section);
    if (linked) return { location: linked, reason: "section" };
  }

  return { location: main, reason: "main" };
}

/** How much of one ingredient `qty` sold items use, in its small unit. */
export function ingredientNeed(
  soldQty: number,
  ingredient: { quantity: unknown; waste_factor?: unknown },
  yieldQty: unknown,
): number {
  const servings = Math.max(1, Number(yieldQty) || 1);
  const waste = Number(ingredient.waste_factor ?? 1) || 1;
  const amount = Number(ingredient.quantity) || 0;
  return Math.ceil((soldQty * amount * waste) / servings);
}
