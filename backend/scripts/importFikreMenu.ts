/**
 * Imports the Fikre price list ("fikre price list.xlsx") into the default branch.
 *
 *   pnpm db:import-fikre            # apply
 *   pnpm db:import-fikre --dry-run  # print the plan only
 *
 * - Prices: the sheet lists prices BEFORE VAT. The menu stores what the guest
 *   pays, so price = round(before_vat * 1.15) — every row lands on whole birr.
 * - Re-runnable: each item is keyed on sku "FIKRE-<code>" (the sheet's Code);
 *   a second run updates instead of duplicating. An existing item with the same
 *   name (e.g. from the demo seed) is adopted rather than duplicated.
 * - Goes through MenuService so category links and POS sync events are the same
 *   as when the owner adds items in the back office.
 * - Items whose sheet price is a 10-birr placeholder are imported but NOT
 *   available (meta.price_needs_review) until the owner sets a real price.
 * - Any other café item not in this list (the demo menu) is retired:
 *   unavailable and hidden from the QR menu. Nothing is deleted — past orders
 *   still reference those rows.
 */
import { and, eq, notInArray, sql } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { menuItems } from "../src/db/tables/menu-items.table";
import { categories } from "../src/db/tables/categories.table";
import { MenuService } from "../src/modules/menu/menu.service";
import { runWithTenant } from "../src/common/tenant/tenant-context";
import { ensureDefaultTenant, DEFAULT_BRANCH_ID, DEFAULT_BUSINESS_ID } from "./seedTenant";

const VAT = 0.15;
const SOURCE = "fikre price list.xlsx";

type Section = "kitchen" | "barista";
type Group = { slug: string; name: string; section: Section };

// Groups in the order guests see them (display_order = position).
const GROUPS: Group[] = [
  { slug: "fikre-specials", name: "Fikre Specials", section: "kitchen" },
  { slug: "raw-meat-sega", name: "Raw Meat (Sega)", section: "kitchen" },
  { slug: "kitfo-dulet", name: "Kitfo & Dulet", section: "kitchen" },
  { slug: "tibs-firfir", name: "Tibs & Firfir", section: "kitchen" },
  { slug: "fasting-dishes", name: "Fasting Dishes", section: "kitchen" },
  { slug: "fish", name: "Fish", section: "kitchen" },
  { slug: "pasta", name: "Pasta", section: "kitchen" },
  { slug: "buffet", name: "Buffet", section: "kitchen" },
  { slug: "small-plates", name: "Small Plates (Kulalit, Gubet…)", section: "kitchen" },
  { slug: "extras-takeaway", name: "Extras & Takeaway", section: "kitchen" },
  { slug: "hot-drinks", name: "Hot Drinks", section: "barista" },
  { slug: "soft-drinks-water", name: "Soft Drinks & Water", section: "barista" },
  { slug: "beer", name: "Beer", section: "barista" },
  { slug: "wine", name: "Wine & Champagne", section: "barista" },
  { slug: "whisky", name: "Whisky", section: "barista" },
  { slug: "vodka-gin-rum", name: "Vodka, Gin & Rum", section: "barista" },
  { slug: "cognac-tequila-liqueurs", name: "Cognac, Tequila & Liqueurs", section: "barista" },
  { slug: "shots", name: "Shots & Half Bottles", section: "barista" },
];

/**
 * [code, menu name, group slug, price before VAT (exact sheet value), sheet name]
 * Names fix obvious spelling of brands; the sheet's own text is kept in meta.source_name.
 */
type Row = [number, string, string, number, string];
const ITEMS: Row[] = [
  // Fikre Specials
  [20, "Fikre Special 1/2 Kilo", "fikre-specials", 2173.913043478261, " Fikre Special 1/2 kilo"],
  [142, "Fikre Special 1 Kilo", "fikre-specials", 4347.826086956522, "Fikre Special 1 kilo"],
  [13, "Kitfo Special", "fikre-specials", 1304.3478260869567, "Kitfo special"],
  [24, "Special Dulet", "fikre-specials", 695.6521739130435, "Special Dulet"],
  // Raw Meat (Sega)
  [1, "Sega 1/2 Kilo", "raw-meat-sega", 1304.3478260869567, "Sega 1/2 kilo"],
  [2, "Sega 1 Kilo", "raw-meat-sega", 2608.6956521739135, "Sega 1 kilo"],
  [3, "Sega Lewechi 1/2 Kilo", "raw-meat-sega", 869.5652173913044, "Sega Le wechi 1/2"],
  [4, "Sega Lewechi 1 Kilo", "raw-meat-sega", 1739.1304347826087, "Sega Lewechi 1 kilo"],
  [7, "Wilando", "raw-meat-sega", 1304.3478260869567, "wilando"],
  [8, "Senber 1/2 Kilo", "raw-meat-sega", 434.7826086956522, "Senber 1/2 kilo"],
  [9, "Senber 1 Kilo", "raw-meat-sega", 869.5652173913044, "Senber 1 kilo"],
  [15, "Goden 1/2 Kilo", "raw-meat-sega", 1304.3478260869567, "Goden 1/2 kilo"],
  [16, "Goden 1 Kilo", "raw-meat-sega", 2608.6956521739135, "Goden 1 kilo"],
  [17, "Goden Lewechi 1/2 Kilo", "raw-meat-sega", 869.5652173913044, "Goden lewechi 1/2 kilo"],
  [18, "Goden Lewechi 1 Kilo", "raw-meat-sega", 1739.1304347826087, "Goden lewechi 1 kilo"],
  // Kitfo & Dulet
  [11, "Kitfo Sega Lewechi 1 Kilo", "kitfo-dulet", 2608.6956521739135, "Kitfo Sega le wechi 1 kilo"],
  [12, "Kitfo Sega Lewechi 1/2 Kilo", "kitfo-dulet", 1304.3478260869567, "Kitfo Sega lewechi 1/2 kilo"],
  [19, "Areza Kitfo", "kitfo-dulet", 608.6956521739131, "Areza kitfo"],
  [124, "Gomen Kitfo", "kitfo-dulet", 434.7826086956522, "Gomen Kitfo"],
  [10, "Dulet", "kitfo-dulet", 347.82608695652175, "Dulete"],
  // Tibs & Firfir
  [25, "Chekena Tibs", "tibs-firfir", 521.7391304347826, "Chekena Tibs"],
  [27, "Tibs Firfir", "tibs-firfir", 434.7826086956522, "Tibs Firfer"],
  [125, "Gomen Tibs", "tibs-firfir", 434.7826086956522, "Gomen tibse"],
  [126, "Firfir", "tibs-firfir", 260.8695652173913, "Firfir"],
  [26, "Bozena Shiro", "tibs-firfir", 434.7826086956522, "Bozena shiro"],
  // Fasting Dishes
  [119, "Beyaynetu", "fasting-dishes", 260.8695652173913, "Beyaynet"],
  [120, "Shiro", "fasting-dishes", 260.8695652173913, "Shiro"],
  [121, "Tegabino", "fasting-dishes", 260.8695652173913, " Tegabino"],
  [127, "Telba Fitfit", "fasting-dishes", 260.8695652173913, "Telba fitfit"],
  [128, "Suf Fitfit", "fasting-dishes", 260.8695652173913, "Sufe fitfit"],
  // Fish
  [129, "Fish Goulash", "fish", 434.7826086956522, "Fish Gulash"],
  [130, "Fish Lebleb", "fish", 434.7826086956522, "Fish Lebleb"],
  [131, "Fish Dulet", "fish", 434.7826086956522, " Fish Dulat"],
  [132, "Fish Cutlet", "fish", 434.7826086956522, "Fish cotelet"],
  // Pasta
  [122, "Pasta be Siga", "pasta", 260.8695652173913, "Pasta besego"],
  [123, "Pasta be Atkilt", "pasta", 260.8695652173913, "Pasta batekelet"],
  // Buffet
  [118, "Buffet", "buffet", 434.7826086956522, "Bufe"],
  // Small Plates
  [14, "Kulalit", "small-plates", 260.8695652173913, "Kulalit"],
  [21, "Gubet", "small-plates", 260.8695652173913, "Gubet"],
  [22, "Samba", "small-plates", 173.91304347826087, "Samba"],
  [23, "Kentebtabi", "small-plates", 86.95652173913044, "Kentebtabi"],
  // Extras & Takeaway
  [133, "Kocho Extra", "extras-takeaway", 43.47826086956522, " Kocho extera"],
  [134, "Dabo Extra", "extras-takeaway", 14.782608695652176, "Dabo extera"],
  [137, "Injera Extra", "extras-takeaway", 17.39130434782609, "Injera Extera"],
  [135, "Takeaway Box (Small)", "extras-takeaway", 86.95652173913044, " Takeaway small"],
  [136, "Takeaway Box (Big)", "extras-takeaway", 86.95652173913044, " takeaway big"],
  // Hot Drinks
  [28, "Tea", "hot-drinks", 26.086956521739133, "tea"],
  [29, "Coffee", "hot-drinks", 43.47826086956522, "coffee"],
  // Soft Drinks & Water
  [31, "Soft Drink", "soft-drinks-water", 86.95652173913044, "Soft drink"],
  [32, "Ambo Water", "soft-drinks-water", 86.95652173913044, "Ambo weha"],
  [37, "Water 1/2 Liter", "soft-drinks-water", 60.86956521739131, "1/2 liter water"],
  [38, "Water 1 Liter", "soft-drinks-water", 69.56521739130436, "1 litter water"],
  [39, "Red Bull", "soft-drinks-water", 478.26086956521743, "Red bull"],
  // Beer
  [30, "Beer", "beer", 104.34782608695653, "Beer"],
  [33, "Special Beer", "beer", 121.73913043478262, "Special Beer"],
  [34, "Arada Beer", "beer", 121.73913043478262, "Arada Beer"],
  [35, "Draft", "beer", 60.86956521739131, "Draft"],
  [36, "Sofi Beer", "beer", 104.34782608695653, "Sofi Beer"],
  // Wine & Champagne
  [89, "Glass of Wine", "wine", 217.3913043478261, "Glass wine"],
  [48, "Awash Wine", "wine", 617.3913043478261, "Awash"],
  [40, "Awash Tekeshino", "wine", 826.0869565217392, "Awash tekesheno"],
  [42, "Gebeta", "wine", 1304.3478260869567, "Gebeta"],
  [43, "Kemila", "wine", 1304.3478260869567, "Kmila"],
  [44, "Axumawit", "wine", 1304.3478260869567, "Axumawit"],
  [41, "Acacia", "wine", 1739.1304347826087, "Acacia"],
  [45, "Zonin (Small)", "wine", 869.5652173913044, "Zonin small"],
  [46, "Zonin (Big)", "wine", 1304.3478260869567, "Zonin big"],
  [92, "Imported Wine (Yewechi)", "wine", 3043.4782608695655, "Yewechi wine"],
  [93, "Imported Wine Mognet", "wine", 8695.652173913044, "Yewechi Wine mognet"],
  [47, "Champagne", "wine", 2608.6956521739135, "Shampagn"],
  // Whisky
  [67, "Red Label", "whisky", 6086.956521739131, "Red lable"],
  [69, "Jameson", "whisky", 6956.521739130435, " Janesun"],
  [63, "Jack Daniel's", "whisky", 8695.652173913044, "Jack daniel"],
  [62, "Monkey Shoulder", "whisky", 9130.426086956522, "Monkey shulder"],
  [65, "White Horse", "whisky", 9130.426086956522, "White horse"],
  [52, "Black Label", "whisky", 9565.217391304348, "Black lable"],
  [64, "Double Black", "whisky", 11304.347826086958, "Double black"],
  [94, "Green Label", "whisky", 8.695652173913045, "Green Lable"],
  [51, "Platinum Label", "whisky", 16521.739130434784, "Platinium"],
  [53, "Gold Label", "whisky", 18260.869565217392, "gold lable"],
  [49, "Blue Label", "whisky", 65217.39130434783, "Bluelable"],
  [56, "Chivas Regal 12", "whisky", 7826.08695652174, "Civas Regal 12"],
  [55, "Chivas Regal 15", "whisky", 13043.478260869566, "Civias Regal 15"],
  [54, "Chivas Regal 18", "whisky", 26086.956521739132, "Civias regal 18"],
  [57, "Chivas Regal 21", "whisky", 34782.608695652176, "Civas Regal 21"],
  [60, "Glenfiddich 12", "whisky", 17391.304347826088, "Green fidich 12"],
  [59, "Glenfiddich 15", "whisky", 23478.26086956522, "Green fidich 15"],
  [58, "Glenfiddich 18", "whisky", 30434.782608695656, "Green fidich 18"],
  [61, "Glenfiddich 21", "whisky", 34782.608695652176, "Green fidich 21"],
  // Vodka, Gin & Rum
  [74, "Winter Palace (Small)", "vodka-gin-rum", 1739.1304347826087, "Winte palace Small"],
  [73, "Winter Palace (Big)", "vodka-gin-rum", 3739.130434782609, "Winter palace big"],
  [76, "Stolichnaya 0.75 L", "vodka-gin-rum", 3913.04347826087, " Stochiniya 0.75 MI"],
  [75, "Stolichnaya 1 L", "vodka-gin-rum", 4347.826086956522, "Stochiniya 1 liter"],
  [71, "Roberto Cavalli Vodka", "vodka-gin-rum", 5217.391304347827, "Roberto cavali vodka"],
  [72, "Absolut Vodka", "vodka-gin-rum", 5217.391304347827, "Absolite Vodka"],
  [91, "Cîroc", "vodka-gin-rum", 10434.782608695654, "Ciroc"],
  [70, "Grey Goose", "vodka-gin-rum", 11304.347826086958, "Gray kos"],
  [95, "Belvedere", "vodka-gin-rum", 8.695652173913045, "Belve dere"],
  [88, "Beefeater Gin", "vodka-gin-rum", 4347.826086956522, "Befiter Jin"],
  [86, "Gordon's Gin", "vodka-gin-rum", 6086.956521739131, "Gorden Jin"],
  [87, "Tanqueray Gin", "vodka-gin-rum", 8695.652173913044, "Tankuari Jin"],
  [90, "Hendrick's Gin", "vodka-gin-rum", 14782.608695652176, "Hendric jin"],
  [68, "Captain Morgan", "vodka-gin-rum", 6086.956521739131, "Capitan morgan"],
  // Cognac, Tequila & Liqueurs
  [78, "Pastis 51", "cognac-tequila-liqueurs", 4347.826086956522, "Pastist 51"],
  [80, "Kahlúa", "cognac-tequila-liqueurs", 4347.826086956522, "Kalewa"],
  [84, "Baileys Irish Cream", "cognac-tequila-liqueurs", 4347.826086956522, "Balesivory cream"],
  [81, "Sambuca", "cognac-tequila-liqueurs", 5217.391304347827, "Sambuka"],
  [82, "Tequila Camino", "cognac-tequila-liqueurs", 5217.391304347827, "Tekila Kamino"],
  [85, "Malibu", "cognac-tequila-liqueurs", 5217.391304347827, "Malirou"],
  [77, "Amarula", "cognac-tequila-liqueurs", 8695.652173913044, "Amarula"],
  [79, "Fernet", "cognac-tequila-liqueurs", 8695.652173913044, "Farnit"],
  [83, "Jägermeister", "cognac-tequila-liqueurs", 8695.652173913044, "Jacka master"],
  [112, "Patrón Silver", "cognac-tequila-liqueurs", 21739.13043478261, "Patrol Silver"],
  [50, "Patrón XO Café", "cognac-tequila-liqueurs", 26086.956521739132, "Xo (Patrol covi)"],
  [100, "Rémy Martin XO", "cognac-tequila-liqueurs", 86956.52173913045, "Ranimartinixo"],
  [96, "Rémy Martin (1 Liter)", "cognac-tequila-liqueurs", 8.695652173913045, "Rami Mortini liter"],
  [101, "Hennessy", "cognac-tequila-liqueurs", 8.695652173913045, " Henei"],
  [98, "Dongelion (1 Liter)", "cognac-tequila-liqueurs", 8.695652173913045, "Dongelion Liter"],
  [99, "Dongelion", "cognac-tequila-liqueurs", 8.695652173913045, "Donglion"],
  [103, "Patrón Coffee (Bottle)", "cognac-tequila-liqueurs", 8.695652173913045, "Patrol Coffee"],
  [105, "Patrón Whisky", "cognac-tequila-liqueurs", 8.695652173913045, "Patrol Wiskey"],
  [106, "Cuervo Silver", "cognac-tequila-liqueurs", 8.695652173913045, "Kurlou silver"],
  [107, "Cuervo Gold", "cognac-tequila-liqueurs", 8.695652173913045, "Kurbo Gold"],
  // Shots & Half Bottles
  [117, "Amarula (Single)", "shots", 217.3913043478261, "Amarula Single"],
  [116, "Amarula (Double)", "shots", 434.7826086956522, "Amarula Dobule"],
  [114, "B52", "shots", 260.8695652173913, "B52"],
  [110, "Jägermeister Shot", "shots", 260.8695652173913, "Jack master"],
  [115, "Malibu Shot", "shots", 260.8695652173913, "Malibu"],
  [111, "Patrón Coffee Shot", "shots", 260.8695652173913, "Patrol Coffee"],
  [113, "Sambuca Shot", "shots", 260.8695652173913, "Smabuka"],
  [109, "Tequila Shot", "shots", 260.8695652173913, "Takila"],
  [138, "Katikala", "shots", 260.8695652173913, "Katikala"],
  [108, "Fernet Shot", "shots", 347.82608695652175, "Furnit shut"],
  [141, "Gordon's CC", "shots", 434.7826086956522, " Gorden CC"],
  [140, "Gordon's 1/2 Bottle", "shots", 3130.434782608696, " Gorden 1/2"],
  [139, "Black Label 1/2 Bottle", "shots", 4782.608695652174, "Black 1/2"],
];

/** Sheet rows deliberately not imported, and why. */
export const SKIPPED: Array<[number, string]> = [
  [5, "duplicate of code 3 (Sega Lewechi 1/2, same price)"],
  [6, "duplicate of code 4 (Sega Lewechi 1 kilo, same price)"],
  [66, "second 'Black lable' at 10,500 — conflicts with code 52 (11,000); code 52 kept"],
  [97, "duplicate of code 96 (Rami Mortini liter)"],
  [102, "duplicate of code 86 (Gordon's Gin) with a 10-birr placeholder price"],
  [104, "Patrol Silver at 10-birr placeholder; code 112 (25,000) kept"],
];

/**
 * Photo for each item, by sheet code. Files live in web/public/menu/ and are
 * served by the web app at /menu/<file>. Each one was checked by eye against
 * the item (bottle label / dish); items with no matching photo get none rather
 * than a look-alike (e.g. the Black Label photo is NOT reused for Red Label).
 */
const PHOTOS: Record<number, string> = {
  // Fikre Specials
  20: "dish-feast-platter", 142: "dish-feast-platter",
  13: "dish-kitfo-clay",
  24: "menu-dulet",
  // Raw Meat (Sega)
  1: "raw-kurt-awaze", 2: "raw-kurt-overhead", 3: "raw-kurt-wood", 4: "raw-kurt-tej",
  7: "dish-welando",
  8: "menu-senber", 9: "menu-senber",
  15: "raw-marbled-closeup", 16: "raw-on-scale", 17: "raw-marbled-dof", 18: "raw-marbled-portrait",
  // Kitfo & Dulet
  11: "dish-kitfo", 12: "dish-kitfo",
  10: "menu-dulet",
  // Tibs & Firfir
  25: "dish-chiqna-tibs",
  27: "menu-siga-firfir",
  126: "menu-fasting-firfir",
  26: "menu-bozena-shiro",
  // Fasting Dishes
  119: "menu-beyaynetu", 120: "menu-shiro", 121: "menu-tegabino",
  // Fish
  129: "menu-fish-goulash", 130: "menu-fish-lebleb", 132: "menu-fish-cutlet",
  // Pasta
  122: "menu-macaroni", 123: "menu-pasta",
  // Extras
  133: "menu-kocho", 134: "menu-bread",
  // Hot drinks
  29: "menu-coffee",
  // Soft drinks & water
  31: "menu-soft-drinks", 32: "menu-ambo", 37: "menu-water", 38: "menu-water", 39: "bar-red-bull",
  // Beer
  30: "menu-beer", 33: "menu-special-beer", 35: "menu-draft",
  // Wine
  89: "menu-wine", 48: "drink-awash",
  // Whisky
  52: "bar-black-label", 139: "bar-black-label",
  64: "menu-double-black", 51: "menu-platinum", 49: "menu-blue-label",
  56: "bar-chivas", 57: "menu-chivas21", 60: "bar-glenfiddich",
  // Cognac, tequila, shots
  100: "menu-remy", 112: "bar-patron", 109: "bar-tequila-shot", 138: "bar-araqe",
};
const photoOf = (code: number) => (PHOTOS[code] ? `/menu/${PHOTOS[code]}.webp` : undefined);

const PLACEHOLDER_BEFORE_VAT = 8.695652173913045; // = 10 birr with VAT

const skuOf = (code: number) => `FIKRE-${String(code).padStart(3, "0")}`;
const priceOf = (beforeVat: number) => Math.round(beforeVat * (1 + VAT));

function validate() {
  const groupSlugs = new Set(GROUPS.map((g) => g.slug));
  const codes = new Set<number>();
  const names = new Set<string>();
  for (const [code, name, group, beforeVat] of ITEMS) {
    if (!groupSlugs.has(group)) throw new Error(`code ${code}: unknown group ${group}`);
    if (codes.has(code)) throw new Error(`code ${code} listed twice`);
    if (names.has(name.toLowerCase())) throw new Error(`name "${name}" listed twice`);
    const exact = beforeVat * (1 + VAT);
    if (Math.abs(exact - Math.round(exact)) > 0.05) {
      throw new Error(`code ${code}: ${exact} is not whole birr after VAT`);
    }
    codes.add(code);
    names.add(name.toLowerCase());
  }
  for (const code of Object.keys(PHOTOS).map(Number)) {
    if (!codes.has(code)) throw new Error(`photo for code ${code}, which is not an imported item`);
  }
  for (const [code] of SKIPPED) {
    if (codes.has(code)) throw new Error(`code ${code} is both imported and skipped`);
    codes.add(code);
  }
  for (let c = 1; c <= 142; c++) if (!codes.has(c)) throw new Error(`sheet code ${c} not accounted for`);
}

async function importFikre(dryRun: boolean) {
  validate();
  const groupBySlug = new Map(GROUPS.map((g) => [g.slug, g]));
  const plan = ITEMS.map(([code, name, group, beforeVat, sourceName]) => {
    const placeholder = beforeVat === PLACEHOLDER_BEFORE_VAT;
    return {
      code,
      sku: skuOf(code),
      name,
      group: groupBySlug.get(group)!,
      price: priceOf(beforeVat),
      image_url: photoOf(code),
      available: !placeholder,
      meta: {
        source: SOURCE,
        source_code: code,
        source_name: sourceName.trim(),
        price_before_vat: Math.round(beforeVat * 100) / 100,
        ...(placeholder ? { price_needs_review: true } : {}),
      },
    };
  });

  if (dryRun) {
    for (const g of GROUPS) {
      console.log(`\n[${g.section}] ${g.name}`);
      for (const p of plan.filter((x) => x.group === g)) {
        console.log(`  ${p.sku}  ${p.name.padEnd(30)} ${String(p.price).padStart(6)} br  ${(p.image_url ?? "-").padEnd(32)}${p.available ? "" : "  (unavailable: price needs review)"}`);
      }
    }
    console.log(`\n${plan.length} items, ${SKIPPED.length} sheet rows skipped.`);
    return;
  }

  await ensureDefaultTenant();
  const service = new MenuService();

  // Sections: food first, then drinks. Fresh juice stays as it was (no items now).
  await service.createMainCategory({ slug: "kitchen", name: "Food", display_order: 1 });
  await service.createMainCategory({ slug: "barista", name: "Drinks", display_order: 2 });
  await service.createMainCategory({ slug: "juice", name: "Fresh juice", display_order: 3 });

  // Old groups not in this menu are deactivated; ours are (re)activated in order.
  const ourSlugs = GROUPS.map((g) => g.slug);
  await db
    .update(categories)
    .set({ is_active: false, updated_at: new Date() })
    .where(and(eq(categories.branch_id, DEFAULT_BRANCH_ID), notInArray(categories.slug, ourSlugs)));
  const groupId = new Map<string, string>();
  for (const [i, g] of GROUPS.entries()) {
    const row = await service.createCategory({ slug: g.slug, name: g.name, display_order: i + 1, type: "main", is_active: true });
    groupId.set(g.slug, row.id);
  }

  const existing = await db
    .select({ id: menuItems.id, name: menuItems.name, sku: menuItems.sku })
    .from(menuItems)
    .where(eq(menuItems.branch_id, DEFAULT_BRANCH_ID));
  const bySku = new Map(existing.filter((e) => e.sku).map((e) => [e.sku!, e.id]));
  const byName = new Map(existing.map((e) => [e.name.trim().toLowerCase(), e.id]));

  let created = 0;
  let updated = 0;
  const keepIds: string[] = [];
  for (const p of plan) {
    const fields = {
      name: p.name,
      price: String(p.price),
      main_category: p.group.section,
      category: p.group.slug,
      type: "cafe",
      is_available: p.available,
      ...(p.image_url ? { image_url: p.image_url } : {}),
      sku: p.sku,
      categories: [{ id: groupId.get(p.group.slug) }],
    };
    const id = bySku.get(p.sku) ?? byName.get(p.name.toLowerCase());
    if (id) {
      await service.update(id, { ...fields, qr_hidden: false });
      // update() only patches note/QR flags in meta; merge the source info too.
      await db
        .update(menuItems)
        .set({ meta: sql`coalesce(${menuItems.meta}, '{}'::jsonb) - 'price_needs_review' || ${JSON.stringify(p.meta)}::jsonb` })
        .where(eq(menuItems.id, id));
      keepIds.push(id);
      updated++;
    } else {
      const row = await service.create({ ...fields, meta: p.meta, predefined_notes: [] });
      keepIds.push(row.id);
      created++;
    }
  }

  // Retire every other café item (the demo menu). Kept for order history.
  const retire = await db
    .select({ id: menuItems.id, name: menuItems.name })
    .from(menuItems)
    .where(
      and(
        eq(menuItems.branch_id, DEFAULT_BRANCH_ID),
        eq(menuItems.type, "cafe"),
        notInArray(menuItems.id, keepIds),
        eq(menuItems.is_available, true),
      ),
    );
  for (const r of retire) {
    await service.update(r.id, { is_available: false, qr_hidden: true });
  }

  const placeholders = plan.filter((p) => !p.available).length;
  console.log(`✅ Fikre menu: ${created} created, ${updated} updated, ${placeholders} left unavailable (price needs review).`);
  if (retire.length) console.log(`   Retired ${retire.length} old item(s): ${retire.map((r) => r.name).join(", ")}`);
  console.log(`   Skipped sheet rows: ${SKIPPED.map(([c]) => c).join(", ")}`);
}

async function run() {
  const dryRun = process.argv.includes("--dry-run");
  try {
    await runWithTenant(
      { businessId: DEFAULT_BUSINESS_ID, branchId: DEFAULT_BRANCH_ID, scope: "branch", userId: null, username: "import-fikre", role: null },
      () => importFikre(dryRun),
    );
  } catch (err) {
    console.error("❌ Fikre import failed:", err);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

if (require.main === module) {
  void run();
}
