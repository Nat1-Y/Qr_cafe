import { createElement } from 'react';
import {
  BeefIcon,
  BeerIcon,
  CakeSliceIcon,
  CitrusIcon,
  Coffee,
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
  Utensils,
  WineIcon,
  type IconType,
} from '@/components/icons';
import { toneFor, type Tone } from '@/components/store/store-theme';

// Look of the Menu page, the same as the web owner Menu page: one steady
// colour and one little picture per category, so a long menu is easy to scan.

export const NO_CATEGORY = 'No category';

/** The category an item is shown under. */
export const categoryOf = (item: { category?: string | null }) => String(item.category || '').trim() || NO_CATEGORY;

/** A steady colour for a category (same name → same colour as on the web). */
export const categoryTone = (name: string | null | undefined): Tone =>
  toneFor((name || NO_CATEGORY).trim().toLowerCase());

const PICTURES: Array<[RegExp, IconType]> = [
  [/coffee|espresso|macchiato|latte|cappuccino|buna|ቡና|hot drink/, Coffee],
  [/tea|ሻይ/, Coffee],
  [/juice|smoothie|shake|ጁስ|fruit/, CitrusIcon],
  [/soda|soft|cola|cold drink|drink/, CupSodaIcon],
  [/water|ውሃ/, GlassWaterIcon],
  [/beer|ቢራ/, BeerIcon],
  [/wine|ወይን/, WineIcon],
  [/cocktail|spirit|whisk|liquor|bar/, MartiniIcon],
  [/cake|dessert|sweet|pastr|ኬክ/, CakeSliceIcon],
  [/ice ?cream/, IceCreamConeIcon],
  [/bread|bakery|croissant|ዳቦ/, CroissantIcon],
  [/breakfast|break fast|egg|ቁርስ|firfir|ፍርፍር/, EggFriedIcon],
  [/burger|sandwich|toast/, SandwichIcon],
  [/pizza|pasta/, PizzaIcon],
  [/salad|vegan|veg|ጾም|fasting/, SaladIcon],
  [/soup|ሾርባ/, SoupIcon],
  [/fish|ዓሳ|አሳ/, FishIcon],
  [/meat|beef|tibs|ጥብስ|kitfo|ክትፎ|chicken|ዶሮ|grill/, BeefIcon],
];

/** A little picture that fits the category name; a plate when nothing fits. */
export function categoryPicture(name: string | null | undefined): IconType {
  const term = (name || '').toLowerCase();
  for (const [test, icon] of PICTURES) if (test.test(term)) return icon;
  return Utensils;
}

/** The little picture for a category, drawn at the size given. */
export function CategoryPicture({ name, className }: { name: string | null | undefined; className?: string }) {
  return createElement(categoryPicture(name), { className });
}

/** Same letters, any case, no extra spaces: for search. */
export const searchText = (s: string | null | undefined) =>
  (s || '').toLowerCase().replace(/\s+/g, ' ').trim();
