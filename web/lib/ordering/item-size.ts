// Menu items carry their size in the name ("Sega 1/2 Kilo", "Water 1/2 Liter",
// "Amarula (Double)"). The waiter's "Check your order" page shows the size on
// its own, big, so ½ kg and 1 kg can't be mixed up. This splits a name into
// the dish and a short, plain size label ("½ kg"). Names without a size come
// back unchanged with size null.

export interface ItemSize {
  /** The dish without its size, e.g. "Sega". */
  name: string;
  /** e.g. "½ kg", "1 kg", "1 L", "½ bottle", "Double"; null when there is none. */
  size: string | null;
}

const FRACTIONS: Record<string, string> = {
  "1/2": "½",
  "1/4": "¼",
  "3/4": "¾",
  "1/3": "⅓",
  "2/3": "⅔",
  "0.5": "½",
  ".5": "½",
  "0.25": "¼",
  "0.75": "¾",
};

const UNITS: Array<[RegExp, string]> = [
  [/^(kilo|kilos|kilogram|kilograms|kg|kgs)$/i, "kg"],
  [/^(gram|grams|gr|gm|g)$/i, "g"],
  [/^(liter|liters|litre|litres|ltr|l)$/i, "L"],
  [/^(ml)$/i, "ml"],
  [/^(bottle|bottles)$/i, "bottle"],
  [/^(glass|glasses)$/i, "glass"],
  [/^(cup|cups)$/i, "cup"],
  [/^(piece|pieces|pcs|pc)$/i, "pcs"],
];

const UNIT_WORDS = "kilos?|kilograms?|kgs?|grams?|gr|gm|g|liters?|litres?|ltr|l|ml|bottles?|glass(?:es)?|cups?|pieces?|pcs|pc";
// "1/2", "1 1/2", "1.5", "½", "2" — then a unit word.
const AMOUNT = String.raw`(\d+\s+\d\/\d|\d\/\d|\d*\.\d+|\d+|[½¼¾⅓⅔])`;
const AMOUNT_RE = new RegExp(String.raw`(?:^|[\s(\-–,])${AMOUNT}\s*(${UNIT_WORDS})\.?(?=$|[\s)\-–,])`, "i");
// "(Single)", "(Double)", "(Bottle)", "(Large)" … only in brackets, so a dish
// called "Double Black" keeps its name.
const WORD_RE = /\(\s*(single|double|triple|small|medium|large|half|full|bottle|glass|shot|cup)\s*\)/i;
// "(1 Liter)" — an amount in brackets.
const BRACKETED_AMOUNT_RE = new RegExp(String.raw`\(\s*${AMOUNT}\s*(${UNIT_WORDS})\.?\s*\)`, "i");

function prettyAmount(raw: string): string {
  const v = raw.trim().replace(/\s+/g, " ");
  if (FRACTIONS[v]) return FRACTIONS[v];
  const mixed = v.match(/^(\d+) (\d\/\d)$/);
  if (mixed && FRACTIONS[mixed[2]]) return `${mixed[1]}${FRACTIONS[mixed[2]]}`;
  const dec = v.match(/^(\d+)(\.\d+)$/);
  if (dec && FRACTIONS[dec[2]]) return `${dec[1]}${FRACTIONS[dec[2]]}`;
  return v;
}

function prettyUnit(raw: string): string {
  for (const [re, label] of UNITS) if (re.test(raw)) return label;
  return raw.toLowerCase();
}

function tidy(name: string): string {
  return name
    .replace(/\(\s*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/[\s\-–,]+$/, "")
    .replace(/^[\s\-–,]+/, "")
    .trim();
}

/** "Sega 1/2 Kilo" → { name: "Sega", size: "½ kg" }. */
export function splitItemSize(fullName: string): ItemSize {
  const original = String(fullName ?? "").trim();
  if (!original) return { name: original, size: null };

  const bracketed = original.match(BRACKETED_AMOUNT_RE);
  if (bracketed) {
    const name = tidy(original.replace(bracketed[0], " "));
    return { name: name || original, size: `${prettyAmount(bracketed[1])} ${prettyUnit(bracketed[2])}` };
  }

  const amount = original.match(AMOUNT_RE);
  if (amount) {
    const name = tidy(original.replace(amount[0], " "));
    if (name) return { name, size: `${prettyAmount(amount[1])} ${prettyUnit(amount[2])}` };
  }

  const word = original.match(WORD_RE);
  if (word) {
    const name = tidy(original.replace(word[0], " "));
    const w = word[1].toLowerCase();
    if (name) return { name, size: w.charAt(0).toUpperCase() + w.slice(1) };
  }

  return { name: original, size: null };
}
