/**
 * Imports Fikre's 2019 control books (stores and their stock) into Fikre's
 * branch "22":
 *
 *   bar 2 book 2019 new.pdf   ደረቅ ባር (bar 2)        → new store "bar2 (ደረቅ ባር)"
 *                             wine bar (bar 1) table  → existing "bar1" (switched back on)
 *   bar 3 book 2019 new.pdf   whiskey bar 3            → existing "bar3"
 *   sport bar 2019 new.pdf    Sport bar                → existing "sport bar"
 *   store 2019 new.pdf        የስቶር መጠጥ መቆጣጠሪያ        → existing "sega bet" (the main store)
 *   አላቂ እቃዎች.pdf            consumables, no amounts  → new store "አላቂ እቃዎች (Consumables)"
 *
 *   npx ts-node-dev --transpile-only scripts/importFikreStock.ts           # dry run: prints the plan
 *   npx ts-node-dev --transpile-only scripts/importFikreStock.ts --apply   # writes it, in one transaction
 *
 * - Names are kept exactly as written in the books (spelling included). The
 *   same name in several books is one item with stock in each store, as the app
 *   models it; names are compared ignoring case and extra spaces.
 * - Liquor (whisky, vodka, cognac, gin, tequila, rum/liqueur, and Areke): unit
 *   bottle, counted in shots, 1 bottle = 42 shots (the owner's figure). The
 *   books' "bottles + shots" become bottles × 42 + shots.
 * - Store drinks: unit crate (ሳጥን) of ፍሬ, crate size from the book's own
 *   "በሳጥን" column (pieces ÷ crates); items with nothing in stock stay in ፍሬ.
 * - Prices in the bar 2 book are kept in the item's note.
 * - Writes like the app does: stock rows, an "initial" stock movement for each
 *   amount above 0, and the sync events the desktop app reads.
 * - Re-runnable: an item that already exists is reused, and a store that
 *   already holds it is left alone (reported), so nothing is doubled.
 */
import { and, eq, sql } from "drizzle-orm";
import { db, pool } from "../src/db/drizzle";
import { inventoryItems, inventoryStock, stockLocations, stockMovements } from "../src/db/schema";
import { runWithTenant, tenantInsert } from "../src/common/tenant/tenant-context";
import { emitSyncEvent } from "../src/modules/sync/sync-event.emitter";
import { emitCreated } from "../src/modules/sync/sync-emit.util";

const BUSINESS_ID = "366c3941-4fda-43de-9ae3-955c888a6bcb"; // Fikre
const BRANCH_ID = "b40411e8-e1b5-4dc6-b5e0-4f6e40001cef"; // "22"
const SHOTS_PER_BOTTLE = 42;
const SOURCE = "import-2019-books";

type Units = { unit: string; base_unit: string; pieces_per_unit: number };
const PIECE: Units = { unit: "ፍሬ", base_unit: "ፍሬ", pieces_per_unit: 1 };
const LIQUOR: Units = { unit: "bottle", base_unit: "shot", pieces_per_unit: SHOTS_PER_BOTTLE };
const BOTTLE: Units = { unit: "bottle", base_unit: "bottle", pieces_per_unit: 1 };
const crate = (n: number): Units => ({ unit: "ሳጥን", base_unit: "ፍሬ", pieces_per_unit: n });

/** One line of a book: the item, its amount in base units, and how it is counted. */
interface Line {
  name: string;
  qty: number;
  units: Units;
  note?: string;
}

interface Store {
  /** Existing store's slug, or a new one. */
  slug: string;
  /** For a new store. */
  name?: string;
  description?: string;
  /** Switch an existing, switched-off store back on. */
  reactivate?: boolean;
  file: string;
  lines: Line[];
}

const price = (birr: number) => `Unit price ${birr.toLocaleString("en-US")} Birr (bar book 02/04/2019)`;

// ── bar 2 book: ደረቅ ባር (bar 2), closing amounts (ያደረ) and unit prices ──
const bar2: Line[] = [
  { name: "ድራፍት", qty: 359, units: PIECE, note: price(100) },
  { name: "አዋሽ", qty: 13, units: crate(15), note: price(1100) },
  { name: "ኖርማል ቢራ", qty: 817, units: PIECE, note: price(150) },
  { name: "እስፔሻል ቢራ", qty: 384, units: PIECE, note: price(160) },
  { name: "ለስላሳ", qty: 543, units: PIECE, note: price(150) },
  { name: "ትንሹ ውሃ", qty: 30, units: PIECE, note: price(100) },
  { name: "1 ሊትር ውሃ", qty: 19, units: PIECE, note: price(120) },
  { name: "አኬሽያ", qty: 2, units: PIECE, note: price(3000) },
  { name: "አክሱማይት", qty: 2, units: PIECE, note: price(2000) },
];

// ── bar 2 book: wine bar (bar 1) table ──
const bar1: Line[] = [
  { name: "አኬሽያ", qty: 75, units: PIECE, note: price(3000) },
  { name: "ገበታ", qty: 4, units: PIECE, note: price(2500) },
  { name: "አክሱማይት", qty: 3, units: PIECE, note: price(2000) },
];

// Bottles + shots → shots; champagne and wine/soft drinks are counted in bottles.
const liquor = (name: string, btl: number, shot: number): Line => ({ name, qty: btl * SHOTS_PER_BOTTLE + shot, units: LIQUOR });
const bottle = (name: string, btl: number): Line => ({ name, qty: btl, units: BOTTLE });

// ── bar 3 book: whiskey bar 3 control book, Balance (bottles, shots) ──
const bar3: Line[] = [
  liquor("Belu label 1 ltr", 0, 0),
  liquor("platinum Age 18 yer", 0, 0),
  liquor("Gold label 1ltr", 13, 0),
  liquor("Black label 1 ltr", 0, 25),
  liquor("Black label 3 ltr", 1, 0),
  liquor("Double black 1 ltr", 1, 0),
  liquor("red Label", 6, 0),
  liquor("Chivas 18 year 1 ltr", 0, 0),
  liquor("Chivas 12 year 1 ltr", 0, 0),
  liquor("Jack Daniel,s 1 ltr", 1, 0),
  liquor("Jameson irish 1 ltr", 1, 0),
  liquor("Markes Mark", 1, 0),
  liquor("Monnkey Sholder 1 ltr", 1, 0),
  liquor("GlenFedich 18 1ltr", 2, 0),
  liquor("GlenFedich 15 1ltr", 0, 0),
  liquor("GlenFedich 12 1ltr", 3, 0),
  liquor("GlenFedich", 1, 0),
  // VODKA
  liquor("Grey goose Vodka 1 ltr", 3, 0),
  liquor("Absolute Vodka 1ltr", 3, 0),
  liquor("katicala", 4, 0),
  liquor("roberto vodka", 4, 0),
  liquor("Doubel Doch 0.75 ml", 2, 0),
  liquor("Ciroc Vodka 1 ltr", 0, 0),
  liquor("champion coffee", 0, 19),
  liquor("champion vodka", 1, 0),
  liquor("Stolich Vodka 1ltr", 1, 0),
  liquor("Stolich Vodka 500ml", 8, 0),
  liquor("Simrnoff Vodka 750ml", 0, 0),
  // COGNAC
  liquor("Remy Marten XO", 0, 0),
  liquor("Remy Marten vsop", 1, 0),
  liquor("Heennssy XO", 0, 0),
  liquor("Cruviser VSOP 1 ltr", 0, 0),
  liquor("Cruviser vs 1 ltr", 0, 0),
  liquor("Heennsey Vs 1ltr", 0, 0),
  liquor("Heennsey 700ML", 0, 0),
  liquor("Hennessy VsOP 1 ltr", 0, 0),
  // GIN
  liquor("Gordon Gin 1ltr", 0, 16),
  liquor("Gordon Gin 1ltr pink", 5, 0),
  liquor("Tanquery dry Gin 1ltr", 5, 0),
  liquor("Hindrx gin 1 ltr", 2, 0),
  liquor("Hindrx gin 1 ltr", 0, 0), // listed twice in the book (rows 39 and 40)
  liquor("Bombay gin 1 ltr", 0, 0),
  liquor("Beefter gin 1 ltr", 0, 0),
  liquor("Beefter gin 1 ltr pink", 3, 0),
  // TEQUILA
  liquor("Casamigos GOLD 1 ltr", 0, 0),
  liquor("Casamigos SILVER 1 ltr", 0, 0),
  liquor("Casamigos BLACK 1 ltr", 0, 0),
  liquor("Donjilo 1942", 0, 0),
  liquor("Donjilo Blanco", 0, 0),
  liquor("Donjilo Rospo", 0, 0),
  liquor("Donjilo Anejo", 0, 0),
  liquor("Azul Tequila 1 ltr", 0, 0),
  liquor("gilla", 0, 0),
  liquor("Patron silver 1 ltr", 0, 0),
  liquor("Patron Coffee 1 ltr", 0, 0),
  liquor("Camino tequila 0.75ltr", 1, 10),
  liquor("Jose curvo gold 1ltr", 1, 0),
  liquor("tequila 1800", 0, 0),
  // RUM
  liquor("Cap/ Morgan Gold / b", 0, 0),
  liquor("Bacrdi White 1 ltr", 0, 0),
  liquor("Malibo 1 ltr king Go", 0, 0),
  liquor("Balise irish 1ltr", 0, 0),
  liquor("Amarula 1ltr", 0, 17),
  liquor("Countru 1 ltr", 0, 0),
  liquor("Kalua 1 ltr", 0, 0),
  liquor("Sambuca 700ml", 0, 0),
  liquor("Campari 1 ltr", 0, 0),
  liquor("FERENET M1 LTR", 0, 53),
  liquor("MARTEN ROSO 1 LTR", 0, 0),
  liquor("Tripel sick 750ml", 0, 0),
  liquor("Jagermeister 1ltr", 0, 36),
  // CHAMPAGNE
  bottle("piper", 1),
  bottle("GH MUM", 2),
  bottle("Bottega Champagn gold", 1),
  bottle("Zoninz Btl", 2),
  // LOCAL/Wine
  bottle("Acacia Btl Wine", 0),
  bottle("Maraton", 3),
  bottle("zinzulu Wine", 6),
  bottle("Red Bull", 0),
  bottle("Ambo Water", 0),
  bottle("Soft Drink", 0),
  bottle("Small water", 12),
  liquor("Areke", 0, 42),
];

// ── sport bar book: Sport bar control book, Balance (bottles, shots) ──
const sportBar: Line[] = [
  liquor("Belu label 1 ltr", 3, 0),
  liquor("platinum Age 18 yer", 1, 0),
  liquor("Gold label 1ltr", 0, 0),
  liquor("Gold label Reserve 1ltr", 1, 0),
  liquor("Black label 1 ltr", 0, 0),
  liquor("Double black 1 ltr", 1, 0),
  liquor("Label 5", 1, 0),
  liquor("Disaronno", 1, 0),
  liquor("Sydeny back", 1, 0),
  liquor("pernod", 1, 0),
  liquor("lawsons", 1, 0),
  liquor("100 pipers", 1, 0),
  liquor("royal Salute", 1, 0),
  liquor("Jack Daniel,s 1 ltr", 1, 0),
  liquor("Jack Daniel,s single", 1, 0),
  liquor("Jameson irish 1 ltr", 4, 0),
  liquor("Markes Mark", 2, 0),
  liquor("GlenFiddich 21", 2, 0),
  liquor("GlenFedich 18 1ltr", 1, 0),
  liquor("GlenFedich 12 1ltr", 2, 0),
  liquor("Green Land", 2, 0),
  liquor("Green Label", 5, 0),
  liquor("GRANTS", 1, 0),
  liquor("MONKEY SHOULDER", 1, 0),
  liquor("CHIVAS 4 L", 1, 0),
  liquor("Black label 3 ltr", 1, 0),
  // VODKA
  liquor("Grey goose Vodka 1 ltr", 2, 0),
  liquor("Absolute Vodka 1ltr", 1, 0),
  liquor("Absolute Elyx", 1, 0),
  liquor("katicala", 0, 0),
  liquor("roberto vodka", 6, 0),
  liquor("Doubel Doch mini", 8, 0),
  liquor("Ciroc Vodka 750 ml", 2, 0),
  liquor("champion coffee", 0, 0),
  liquor("champion vodka", 0, 0),
  liquor("Stolich Vodka 1ltr", 2, 0),
  liquor("skyy vodka", 1, 0),
  liquor("Simrnoff Vodka 750ml", 2, 0),
  // COGNAC
  liquor("Remy Marten XO", 1, 0),
  liquor("Remy Marten 1738", 1, 0),
  liquor("Remy Marten V.S.O.P", 4, 0),
  liquor("Marten Laperitivo", 1, 0),
  liquor("Heennssy XO", 1, 0),
  liquor("Heennsey 1ltr", 2, 0),
  // GIN
  liquor("Gordon Gin 1ltr", 1, 0),
  liquor("Gordon Gin 1ltr pink", 5, 0),
  liquor("Tanquery dry Gin 1ltr", 1, 0),
  liquor("Hendric gin 1 ltr", 2, 0),
  liquor("Beefter gin 1 ltr", 1, 0),
  liquor("Beefter gin 1 ltr pink", 2, 0),
  // TEQUILA
  liquor("Casamigos 1 ltr", 2, 0),
  liquor("Donjilo 1942", 1, 0),
  liquor("Donjilo Rospo", 0, 0),
  liquor("Moda pineapple", 1, 0),
  liquor("Azul Tequila 1 ltr", 2, 0),
  liquor("Gila", 1, 0),
  liquor("Patron silver 1 ltr", 1, 0),
  liquor("Patron Coffee 1 ltr", 0, 0),
  liquor("Camino tequila 0.75ltr", 0, 0),
  liquor("Jose gold 1ltr", 0, 0),
  // RUM
  liquor("Amarula 1ltr", 0, 36),
  liquor("Vechi Romagna", 1, 0),
  liquor("Karaken", 2, 0),
  liquor("Sambuca 700ml", 0, 0),
  liquor("Lupini Sambuca 700ml", 2, 0),
  liquor("Campari 1 ltr", 2, 0),
  liquor("FERENET M1 LTR", 0, 0),
  liquor("Jagermeister 1ltr", 0, 0),
  // CHAMPAGNE
  bottle("Moet Ice Champagn", 0),
  bottle("grantin champagn", 1),
  bottle("Zonin Btl", 1),
  bottle("Zion small", 0),
  // LOCAL/Wine
  bottle("Acacia Btl Wine", 0),
  bottle("zinzulu Wine", 6),
  bottle("Berri estates", 2),
  bottle("Red Bull", 0),
  bottle("Ambo Water", 0),
  bottle("Soft Drink", 0),
  bottle("Small water", 0),
  liquor("Areke", 0, 0),
];

// ── store book: የስቶር መጠጥ መቆጣጠሪያ (ቀን 11/01/2018), ቀሪ in ፍሬ; crate size = ፍሬ ÷ በሳጥን ──
const store = (name: string, qty: number, crates: number): Line => ({
  name,
  qty,
  units: qty > 0 && crates > 0 ? crate(Math.round(qty / crates)) : PIECE,
});
const mainStore: Line[] = [
  store("አምቦ ዉሃ", 80, 4),
  store("አዋሽ", 30, 2),
  store("ውሃ 1ሊትር", 0, 0),
  store("ውሃ 0.5 ሊትር", 1368, 114),
  store("ኮካ", 408, 17),
  store("እስፕራይት", 312, 13),
  store("ኖቪዳ", 0, 0),
  store("ሽዌፕስ", 0, 0),
  store("ፋንታ ኦሬንጅ", 0, 0),
  store("ፋንታ አናናስ", 408, 17),
  store("አራዳ ቢራ", 288, 12),
  store("ጊዮርጊስ ቢራ", 240, 10),
  store("በደሌ ቢራ", 20, 1),
  store("ዳሽን ቢራ", 0, 0),
  store("ሄንከን ቢራ", 408, 17),
  store("ሃረር ቢራ", 312, 13),
  store("ካስትል ትልቁ", 60, 3),
  store("ካስትል ትንሹ", 72, 3),
  store("ሜታ ቢራ", 60, 2.5),
  store("ስንቅ ቢራ", 0, 0),
  store("ሃበሻ ቢራ", 360, 15),
  store("ንጉስ", 48, 2),
  store("ሶፊ", 24, 1),
  store("ካሚላ", 0, 0),
  store("አክሱማይት", 0, 0),
  store("አኬሽያ", 0, 0),
  { name: "ድራፍት", qty: 0, units: PIECE, note: "The store counts it by the barrel (በርሜል)." },
];

// ── አላቂ እቃዎች: the consumables list (no amounts yet) ──
const consumable = (name: string, unit: string): Line => ({ name, qty: 0, units: { unit, base_unit: unit, pieces_per_unit: 1 } });
const consumables: Line[] = [
  ["ሽንኩርት", "ኪሎ"], ["ሽሮ", "ኪሎ"], ["በርበሬ", "ኪሎ"], ["ሚጥሚጣ", "ኪሎ"], ["ሰናፍጭ", "ኪሎ"],
  ["ስኳር", "ኪሎ"], ["ቡና", "ኪሎ"], ["ነጭ ሽንኩርት", "ኪሎ"], ["ኮባ", "እስር"], ["አዝመሪኖ", "እስር"],
  ["ሶፍት", "ፍሬ"], ["ፌስታል", "ፍሬ"], ["ፎይል", "ፍሬ"], ["አጃክስ", "ፍሬ"], ["የጅ ሳሙና", "ሊትር"],
  ["የፅዳት ሳሙና", "ሊትር"], ["በረኪና", "ሊትር"], ["እስፖንጅ", "ፍሬ"], ["የእቃ ሽቦ", "ፍሬ"], ["እርድ", "ኪሎ"],
  ["ቃሪያ", "ኪሎ"], ["ጨዉ", "ኪሎ"], ["ቅመም ጨዉ", "ኪሎ"], ["ጥጥ", "ፍሬ"], ["አልኮል", "ፍሬ"],
  ["የእቃ ሳሙና", "ሊትር"], ["ሃባብ", "ኪሎ"], ["ሎሚ", "ኪሎ"], ["ግሪፕ", "ኪሎ"], ["በረዶ", "ፍሬ"],
  ["እስቲኪኒ", "ፍሬ"], ["ፎጣ", "ፍሬ"], ["የማሽን ወረቀት", "ፍሬ"], ["ወረቀት", "ፍሬ"], ["ፕላስተር", "ፍሬ"],
  ["ዝንጅብል", "ኪሎ"], ["ክኖር", "ፍሬ"], ["መወልወያ", "ፍሬ"], ["መጥረጊያ", "ፍሬ"], ["ማፈሻ", "ፍሬ"],
].map(([n, u]) => consumable(n, u));

const STORES: Store[] = [
  { slug: "bar2", name: "bar2 (ደረቅ ባር)", description: "ደረቅ ባር (bar 2), from the bar 2 book 2019", file: "bar 2 book 2019 new.pdf", lines: bar2 },
  { slug: "bar1", reactivate: true, file: "bar 2 book 2019 new.pdf (wine bar (bar 1))", lines: bar1 },
  { slug: "bar3", file: "bar 3 book 2019 new.pdf", lines: bar3 },
  { slug: "sport-bar", file: "sport bar 2019 new.pdf", lines: sportBar },
  { slug: "sega-bet", file: "store 2019 new.pdf", lines: mainStore },
  { slug: "consumables", name: "አላቂ እቃዎች (Consumables)", description: "አላቂ እቃዎች ዝርዝር", file: "አላቂ እቃዎች.pdf", lines: consumables },
];

const key = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

const locationPayload = (row: typeof stockLocations.$inferSelect) => ({
  id: row.id,
  name: row.name,
  slug: row.slug,
  description: row.description,
  location_type: row.location_type,
  is_default: row.is_default,
  is_active: row.is_active,
  display_order: row.display_order,
  linked_main_category_slug: row.linked_main_category_slug,
  meta: row.meta,
  version: row.version,
  created_at: row.created_at,
  updated_at: row.updated_at,
  deleted_at: row.deleted_at,
});

async function run(apply: boolean) {
  // Merge each store's lines by name (the bar 3 book lists Hindrx gin twice).
  const perStore = STORES.map((s) => {
    const merged = new Map<string, Line>();
    for (const l of s.lines) {
      const k = key(l.name);
      const prev = merged.get(k);
      merged.set(k, prev ? { ...prev, qty: prev.qty + l.qty } : { ...l, name: l.name.trim().replace(/\s+/g, " ") });
    }
    return { store: s, lines: [...merged.values()] };
  });

  // One item per name across all books; its units come from the first book that has an amount for it.
  const items = new Map<string, { name: string; units: Units; notes: string[] }>();
  for (const { lines } of perStore) {
    for (const l of lines) {
      const k = key(l.name);
      const it = items.get(k);
      if (!it) items.set(k, { name: l.name, units: l.units, notes: l.note ? [l.note] : [] });
      else {
        if (it.units === PIECE && l.units !== PIECE && l.qty > 0) it.units = l.units;
        if (l.note && !it.notes.includes(l.note)) it.notes.push(l.note);
      }
    }
  }

  const existingItems = await db
    .select({ id: inventoryItems.id, name: inventoryItems.name })
    .from(inventoryItems)
    .where(eq(inventoryItems.branch_id, BRANCH_ID));
  const itemIds = new Map(existingItems.map((i) => [key(i.name), i.id]));
  const existingLocs = await db.select().from(stockLocations).where(eq(stockLocations.branch_id, BRANCH_ID));
  const locBySlug = new Map(existingLocs.map((l) => [l.slug, l]));

  console.log(`${apply ? "APPLYING" : "DRY RUN"}: Fikre, branch 22 — ${items.size} distinct items, ${STORES.length} stores`);
  for (const { store: s, lines } of perStore) {
    const loc = locBySlug.get(s.slug);
    const what = loc ? `existing "${loc.name}"${s.reactivate && !loc.is_active ? " (switching back on)" : ""}` : `NEW "${s.name}"`;
    const withQty = lines.filter((l) => l.qty > 0).length;
    console.log(`  ${s.file} → ${what}: ${lines.length} items, ${withQty} with stock`);
  }
  const newItems = [...items.keys()].filter((k) => !itemIds.has(k));
  console.log(`  items: ${newItems.length} new, ${items.size - newItems.length} already exist (reused)`);
  if (!apply) {
    for (const { store: s, lines } of perStore) {
      console.log(`\n  [${s.slug}]`);
      for (const l of lines) {
        const u = items.get(key(l.name))!.units;
        const shown = u.pieces_per_unit > 1 ? ` (= ${Math.floor(l.qty / u.pieces_per_unit)} ${u.unit} + ${l.qty % u.pieces_per_unit} ${u.base_unit})` : "";
        console.log(`    ${l.name}: ${l.qty} ${u.base_unit}${shown}`);
      }
    }
    return;
  }

  await db.transaction(async (tx) => {
    // Stores
    const locIds = new Map<string, string>();
    for (const s of STORES) {
      let loc = locBySlug.get(s.slug);
      if (!loc) {
        const maxOrder = await tx
          .select({ n: sql<number>`coalesce(max(${stockLocations.display_order}), 0)::int` })
          .from(stockLocations)
          .where(eq(stockLocations.branch_id, BRANCH_ID));
        [loc] = await tx
          .insert(stockLocations)
          .values({
            ...tenantInsert(),
            name: s.name!,
            slug: s.slug,
            description: s.description ?? null,
            location_type: "storage",
            is_default: false,
            is_active: true,
            display_order: (maxOrder[0]?.n ?? 0) + 1,
            linked_main_category_slug: null,
            meta: { source: SOURCE },
          })
          .returning();
        await emitSyncEvent(tx, {
          eventType: "STOCK_LOCATION_CREATED",
          entityType: "stock_location",
          entityId: loc.id,
          operation: "create",
          payload: locationPayload(loc),
          version: loc.version,
        });
        console.log(`  + store "${loc.name}"`);
      } else if (s.reactivate && !loc.is_active) {
        [loc] = await tx
          .update(stockLocations)
          .set({ is_active: true, updated_at: new Date() })
          .where(and(eq(stockLocations.id, loc.id), eq(stockLocations.branch_id, BRANCH_ID)))
          .returning();
        await emitSyncEvent(tx, {
          eventType: "STOCK_LOCATION_UPDATED",
          entityType: "stock_location",
          entityId: loc.id,
          operation: "update",
          payload: locationPayload(loc),
          version: loc.version,
        });
        console.log(`  ~ store "${loc.name}" switched back on`);
      }
      locIds.set(s.slug, loc.id);
    }

    // Items
    for (const [k, it] of items) {
      if (itemIds.has(k)) continue;
      const [created] = await tx
        .insert(inventoryItems)
        .values({
          ...tenantInsert(),
          name: it.name,
          unit: it.units.unit,
          base_unit: it.units.base_unit,
          pieces_per_unit: it.units.pieces_per_unit,
          min_quantity: 0,
          min_quantity_mode: "global",
          notes: it.notes.join("\n") || null,
          meta: { source: SOURCE },
        })
        .returning();
      itemIds.set(k, created.id);
    }

    // Stock, store by store
    let rows = 0;
    let skipped = 0;
    const touched = new Set<string>();
    for (const { store: s, lines } of perStore) {
      const locationId = locIds.get(s.slug)!;
      for (const l of lines) {
        const itemId = itemIds.get(key(l.name))!;
        const [has] = await tx
          .select({ id: inventoryStock.id })
          .from(inventoryStock)
          .where(and(eq(inventoryStock.branch_id, BRANCH_ID), eq(inventoryStock.inventory_item_id, itemId), eq(inventoryStock.location_id, locationId)))
          .limit(1);
        if (has) {
          skipped++;
          console.log(`  = "${l.name}" is already in ${s.slug}: left as it is`);
          continue;
        }
        await tx.insert(inventoryStock).values({ ...tenantInsert(), inventory_item_id: itemId, location_id: locationId, quantity: l.qty, min_quantity: 0 });
        if (l.qty > 0) {
          await tx.insert(stockMovements).values({
            ...tenantInsert(),
            inventory_item_id: itemId,
            movement_type: "initial",
            location_id: locationId,
            quantity_delta: l.qty,
            quantity_after: l.qty,
            notes: `Imported from ${s.file}`,
            meta: { source: SOURCE },
          });
        }
        rows++;
        touched.add(itemId);
      }
    }

    // One sync event per new or changed item, with its full stock, as the app sends.
    for (const itemId of touched) {
      const [full] = await tx.select().from(inventoryItems).where(eq(inventoryItems.id, itemId)).limit(1);
      const stocks = await tx
        .select({ location_id: inventoryStock.location_id, location_name: stockLocations.name, quantity: inventoryStock.quantity, min_quantity: inventoryStock.min_quantity })
        .from(inventoryStock)
        .innerJoin(stockLocations, eq(inventoryStock.location_id, stockLocations.id))
        .where(eq(inventoryStock.inventory_item_id, itemId));
      await emitCreated(tx, "inventory_item", "INVENTORY_ITEM_CREATED", { ...full, stock_by_location: stocks } as any);
    }
    console.log(`  stock rows added: ${rows}, already there: ${skipped}`);
  });
  console.log("Done.");
}

const apply = process.argv.includes("--apply");
runWithTenant({ businessId: BUSINESS_ID, branchId: BRANCH_ID, scope: "branch", userId: null, username: SOURCE, role: null }, () => run(apply))
  .catch((e) => {
    console.error("FAILED — nothing was written:", e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
