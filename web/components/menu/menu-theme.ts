import {
  BeerIcon,
  CakeSliceIcon,
  CitrusIcon,
  CoffeeIcon,
  CroissantIcon,
  CupSodaIcon,
  EggFriedIcon,
  FishIcon,
  GlassWaterIcon,
  IceCreamConeIcon,
  MartiniIcon,
  PizzaIcon,
  SaladIcon,
  SandwichIcon,
  SoupIcon,
  UtensilsIcon,
  WineIcon,
  BeefIcon,
  type IconType,
} from "@/components/icons";
import { toneFor } from "@/components/store/store-theme";
import type { Tone } from "@/components/layout/sidebar/nav-data";

// Look of the owner's Menu page: one steady colour and one little picture per
// category, so a long menu is easy to scan by eye.

export type MenuItem = {
  id: string;
  name: string;
  price: string | number | null;
  /** The menu category (for example "Hot drinks"). */
  category: string | null;
  /** The section that makes and prints it (for example "barista"). */
  main_category: string | null;
  type: string | null;
  is_available: boolean;
  predefined_notes?: string[];
};

export type MenuSection = { id: string; name: string; slug: string };
export type MenuCategory = { id: string; name: string; slug: string };

/** Short summary of an item's recipe, for its card. */
export type RecipeInfo = { ingredients: number; active: boolean };

export const NO_CATEGORY = "No category";

/**
 * The item's category as written in the owner's Categories list, or null when
 * the name is not in that list. The menu only uses the listed categories.
 */
export function listedCategory(
  name: string | null | undefined,
  categories: Pick<MenuCategory, "name">[],
): string | null {
  const key = (name ?? "").trim().toLowerCase();
  if (!key) return null;
  return categories.find((c) => c.name.trim().toLowerCase() === key)?.name ?? null;
}

/** A steady colour for a category (same name → same colour everywhere). */
export const categoryTone = (name: string | null | undefined): Tone =>
  toneFor((name || NO_CATEGORY).trim().toLowerCase());

const PICTURES: Array<[RegExp, IconType]> = [
  [/coffee|espresso|macchiato|latte|cappuccino|buna|ቡና|hot drink/, CoffeeIcon],
  [/tea|ሻይ/, CoffeeIcon],
  [/juice|smoothie|shake|ጁስ|fruit/, CitrusIcon],
  [/soda|soft|cola|cold drink|drink/, CupSodaIcon],
  [/water|ውሃ/, GlassWaterIcon],
  [/beer|ቢራ/, BeerIcon],
  [/wine|ወይን/, WineIcon],
  [/cocktail|spirit|whisk|liquor|bar/, MartiniIcon],
  [/cake|dessert|sweet|pastr|ኬክ/, CakeSliceIcon],
  [/ice ?cream/, IceCreamConeIcon],
  [/bread|bakery|croissant|ዳቦ/, CroissantIcon],
  [/breakfast|egg|ቁርስ|firfir|ፍርፍር/, EggFriedIcon],
  [/burger|sandwich|toast/, SandwichIcon],
  [/pizza|pasta/, PizzaIcon],
  [/salad|vegan|veg|ጾም|fasting/, SaladIcon],
  [/soup|ሾርባ/, SoupIcon],
  [/fish|ዓሳ|አሳ/, FishIcon],
  [/meat|beef|tibs|ጥብስ|kitfo|ክትፎ|chicken|ዶሮ|grill/, BeefIcon],
];

/** A little picture that fits the category name; a plate when nothing fits. */
export function categoryPicture(name: string | null | undefined): IconType {
  const term = (name || "").toLowerCase();
  for (const [test, icon] of PICTURES) if (test.test(term)) return icon;
  return UtensilsIcon;
}

/** Same letters, any case, no extra spaces: for search. */
export const searchText = (s: string | null | undefined) =>
  (s || "").toLowerCase().replace(/\s+/g, " ").trim();
