// GENERATED FILE — do not edit. Edit shared/i18n/engine.ts and run `node scripts/sync-shared.mjs`.
// Amharic for the whole system. The English text IS the key: the screens keep
// their English, and each word list maps English → Amharic. A missing entry
// just shows the English, so nothing breaks while the lists grow.
//
// Write Amharic the way café staff talk (see docs/AMHARIC.md), never word for
// word. Keys may hold {name} holes: t("Table {n}", { n: 5 }) → "ጠረጴዛ 5".

export type Lang = "am" | "en";
export type Dict = Record<string, string>;
export type Vars = Record<string, string | number | null | undefined>;

export const LANG_COOKIE = "qr_lang";
export const DEFAULT_LANG: Lang = "am";

export const isLang = (v: unknown): v is Lang => v === "am" || v === "en";

const norm = (s: string) => s.replace(/\s+/g, " ").trim();

const HOLE = /\{(\w+)\}/g;

export function fill(text: string, vars?: Vars): string {
  if (!vars) return text;
  return text.replace(HOLE, (m, name: string) => {
    const v = vars[name];
    return v === undefined || v === null ? m : String(v);
  });
}

type Pattern = { re: RegExp; names: string[]; out: string; weight: number; loose?: boolean };

// Patterns are filed by the first (or, for "{n} items", the last) three
// letters of their fixed text, so a line of text only tries a handful.
const HEAD = 3;
const headOf = (s: string) => s.slice(0, HEAD).toLowerCase();
const tailOf = (s: string) => s.slice(-HEAD).toLowerCase();

// A lowercase English word of 3+ letters: a sign of a sentence, not a value.
const SENTENCE_BIT = /(?:^|[^A-Za-z])[a-z]{3,}(?![A-Za-z])/;

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function createI18n(dicts: Dict[] = []) {
  const exact = new Map<string, string>();
  const lower = new Map<string, string>();
  const byHead = new Map<string, Pattern[]>();
  const byTail = new Map<string, Pattern[]>();
  const loose: Pattern[] = [];
  const file = (map: Map<string, Pattern[]>, k: string, p: Pattern) => {
    const list = map.get(k) ?? [];
    list.push(p);
    list.sort((a, b) => b.weight - a.weight);
    map.set(k, list);
  };
  let lang: Lang = DEFAULT_LANG;

  function add(d: Dict) {
    for (const [k, v] of Object.entries(d)) {
      if (!v) continue;
      const key = norm(k);
      exact.set(key, v);
      lower.set(key.toLowerCase(), v);
      if (!key.includes("{")) continue;
      const names: string[] = [];
      let source = "";
      let last = 0;
      let literal = 0;
      for (const m of key.matchAll(HOLE)) {
        const at = m.index ?? 0;
        source += escapeRe(key.slice(last, at)) + "(.*?)";
        literal += at - last;
        names.push(m[1]);
        last = at + m[0].length;
      }
      source += escapeRe(key.slice(last));
      literal += key.length - last;
      // A key that is only holes ("{a} {b}") would match anything.
      if (literal < 2) continue;
      const p: Pattern = { re: new RegExp("^" + source + "$", "is"), names, out: v, weight: literal };
      const lead = key.slice(0, key.indexOf("{"));
      const trail = key.slice(key.lastIndexOf("}") + 1);
      if (lead.length >= HEAD) file(byHead, headOf(lead), p);
      else if (trail.length >= HEAD) file(byTail, tailOf(trail), p);
      else {
        p.loose = true;
        loose.push(p);
        loose.sort((a, b) => b.weight - a.weight);
      }
    }
  }
  dicts.forEach(add);

  function find(key: string): string | undefined {
    const k = norm(key);
    const hit = exact.get(k);
    if (hit !== undefined) return hit;
    // "Total:" / "Loading…" / "Name *" reuse the plain entry.
    const m = /^(.*?)(\s*[:：]|…|\.\.\.|\s\*)$/.exec(k);
    if (m && m[1]) {
      const stem = exact.get(m[1]) ?? lower.get(m[1].toLowerCase());
      if (stem !== undefined) return stem + m[2].replace("...", "…");
    }
    return lower.get(k.toLowerCase());
  }

  function matchPattern(text: string): string | undefined {
    const k = norm(text);
    const tries = [...(byHead.get(headOf(k)) ?? []), ...(byTail.get(tailOf(k)) ?? []), ...loose];
    for (const p of tries) {
      const m = p.re.exec(k);
      if (!m) continue;
      // "{amount} to {merchant}" has little fixed text of its own, so it would
      // also match any English sentence with " to " in it. Its parts must look
      // like values (numbers, amounts, names, dates), not pieces of a sentence.
      if (p.loose && m.slice(1).some((part) => SENTENCE_BIT.test(part) && find(part) === undefined)) continue;
      const vars: Vars = {};
      p.names.forEach((n, i) => {
        // A captured part may itself be known English ("Paid", "Cash").
        vars[n] = find(m[i + 1]) ?? m[i + 1];
      });
      return fill(p.out, vars);
    }
    return undefined;
  }

  return {
    add,
    getLang: () => lang,
    setLang: (l: Lang) => {
      lang = l;
    },
    /** Text written in the code: t("Save"), t("Table {n}", { n }). */
    t(key: string, vars?: Vars): string {
      if (lang === "en") return fill(key, vars);
      return fill(find(key) ?? key, vars);
    },
    /** Text that arrives ready-made (a label from a list, a server message):
     * whole-text match first, then the {hole} patterns. Keeps outer spaces. */
    tr(text: string, withPatterns = true): string {
      if (lang === "en" || !text || !/[A-Za-z]/.test(text)) return text;
      const hit = find(text) ?? (withPatterns ? matchPattern(text) : undefined);
      if (hit === undefined) return text;
      const lead = /^\s*/.exec(text)?.[0] ?? "";
      const tail = /\s*$/.exec(text)?.[0] ?? "";
      return lead + hit + tail;
    },
    has: (key: string) => find(key) !== undefined,
    size: () => exact.size,
  };
}

export type I18n = ReturnType<typeof createI18n>;
