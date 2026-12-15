import {
  BeerIcon,
  CakeSliceIcon,
  CitrusIcon,
  CoffeeIcon,
  CroissantIcon,
  CupSodaIcon,
  ChefHatIcon,
  FishIcon,
  GlassWaterIcon,
  IceCreamConeIcon,
  MartiniIcon,
  PizzaIcon,
  SaladIcon,
  SandwichIcon,
  UtensilsIcon,
  WineIcon,
  BeefIcon,
  type IconType,
} from "@/components/icons";

// Shapes and little pictures for the owner's Menu page. Colours and the rules
// for sections are in lib/menu-sections.ts.

export type MenuItem = {
  id: string;
  name: string;
  price: string | number | null;
  /** Which group guests see it in. The owner never picks this by hand. */
  category: string | null;
  /** The section that makes and prints it (for example "bar1"). */
  main_category: string | null;
  type: string | null;
  is_available: boolean;
  predefined_notes?: string[];
};

/** Short summary of an item's recipe. */
export type RecipeInfo = { ingredients: number; active: boolean };

const PICTURES: Array<[RegExp, IconType]> = [
  [/coffee|barista|cafe|café|espresso|buna|ቡና|tea|ሻይ|hot/, CoffeeIcon],
  [/butcher|meat|beef|grill|ስጋ|ሥጋ|ጥብስ|ክትፎ/, BeefIcon],
  [/kitchen|main|food|ኩሽና|ኪችን|ምግብ/, ChefHatIcon],
  [/juice|smoothie|shake|ጁስ|fruit/, CitrusIcon],
  [/soda|soft|cola|drink|መጠጥ/, CupSodaIcon],
  [/water|ውሃ/, GlassWaterIcon],
  [/beer|ቢራ|sport/, BeerIcon],
  [/wine|ወይን/, WineIcon],
  [/bar|ባር|cocktail|spirit|whisk|liquor/, MartiniIcon],
  [/cake|dessert|sweet|pastr|ኬክ/, CakeSliceIcon],
  [/ice ?cream/, IceCreamConeIcon],
  [/bread|bakery|croissant|ዳቦ/, CroissantIcon],
  [/burger|sandwich|toast/, SandwichIcon],
  [/pizza|pasta/, PizzaIcon],
  [/salad|vegan|veg|ጾም|fasting/, SaladIcon],
  [/fish|ዓሳ|አሳ/, FishIcon],
];

/** A little picture that fits the section's name; a plate when nothing fits. */
export function sectionPicture(name: string | null | undefined): IconType {
  const term = (name || "").toLowerCase();
  for (const [test, icon] of PICTURES) if (test.test(term)) return icon;
  return UtensilsIcon;
}
