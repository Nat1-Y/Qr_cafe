// How a dish looks on the guest menu when the café hasn't uploaded a photo:
// an icon that matches what it is (a cup for coffee, a lemon for juice, a
// bowl for stews…) on one of a few warm tints, so the grid reads like a
// picture menu instead of a wall of grey boxes. Pure: no React.
import {
  BeefIcon,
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
  UtensilsCrossedIcon,
  WineIcon,
  type LucideIcon,
} from "lucide-react";

// First match wins, so the more specific words come first.
const RULES: Array<[RegExp, LucideIcon]> = [
  [/juice|smoothie|ጭማቂ/i, CitrusIcon],
  [/ice ?cream|gelato|አይስክሬም/i, IceCreamConeIcon],
  [/\bcold\b|\biced\b|\bsoda\b|soft drink|ቀዝቃዛ|ለስላሳ/i, CupSodaIcon],
  [/whisk(e)?y|vodka|\bgin\b|\brum\b|cognac|tequila|liqueur|\bshots?\b|label|chivas|glenfiddich|araqe|katikala|ውስኪ|አረቄ/i, MartiniIcon],
  [/\bwater\b|ውሃ/i, GlassWaterIcon],
  [/beer|draft|ቢራ/i, BeerIcon],
  [/wine|champagne|cocktail|\bbar\b|ወይን/i, WineIcon],
  [/coffee|\btea\b|hot drink|barista|\bbuna\b|\bshai\b|\bspris\b|macchiato|latte|espresso|ቡና|ሻይ|ማኪያቶ/i, CoffeeIcon],
  [/breakfast|\beggs?\b|\bful\b|ቁርስ|እንቁላል|ፉል/i, EggFriedIcon],
  [/pastr|bakery|bread|croissant|ዳቦ/i, CroissantIcon],
  [/dessert|cake|sweet|ኬክ|ጣፋጭ/i, CakeSliceIcon],
  [/salad|vegan|fasting|beyaynetu|ሰላጣ|ጾም|በየዓይነቱ/i, SaladIcon],
  [/soup|shiro|stew|\bwot\b|ሾርባ|ሽሮ|ወጥ/i, SoupIcon],
  [/burger|sandwich|ሳንድዊች|በርገር/i, SandwichIcon],
  [/pizza|ፒዛ/i, PizzaIcon],
  [/fish|ዓሣ|አሳ/i, FishIcon],
  [/meat|beef|steak|tibs|grill|kitfo|\bsega\b|goden|senber|dulet|ጥብስ|ስጋ|ክትፎ/i, BeefIcon],
];

function iconFor(text: string): LucideIcon | null {
  for (const [re, icon] of RULES) if (re.test(text)) return icon;
  return null;
}

/** The icon for a dish: from its name, else its menu section, else its description. */
export function dishIcon(item: { name: string; description?: string | null }, groupName: string, drink: boolean): LucideIcon {
  return (
    iconFor(item.name) ??
    iconFor(groupName) ??
    (item.description ? iconFor(item.description) : null) ??
    (drink ? CoffeeIcon : UtensilsCrossedIcon)
  );
}

/** The icon for a menu section tab and heading. */
export function sectionIcon(groupName: string, drink: boolean): LucideIcon {
  return iconFor(groupName) ?? (drink ? CoffeeIcon : UtensilsCrossedIcon);
}

// Warm tints built from the theme's own colours, so they follow the brand.
const TINTS = [
  "from-highlight to-secondary",
  "from-accent/25 to-secondary",
  "from-warning-soft to-secondary",
  "from-primary/20 to-secondary",
];

/** A stable tint per dish (same dish, same colour, every visit). */
export function dishTint(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return TINTS[h % TINTS.length];
}
