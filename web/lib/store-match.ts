// Find the store item that goes with a menu item, by name.
//
// Menu names are often written in two languages, like
// "ስፔሻል ቢራ (Special Beer)", while the store item is just "Special Beer".
// This matches them anyway, but only when the answer is clear: if two store
// items could fit, it gives no answer rather than a wrong one.

/** A name in plain form: small letters, no marks, single spaces. */
export const plainName = (s: unknown) =>
  String(s ?? "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * The ways one name can be written. "ስፔሻል ቢራ (Special Beer)" gives
 * "ስፔሻል ቢራ special beer", "ስፔሻል ቢራ" and "special beer".
 */
export const nameForms = (s: unknown): string[] => {
  const raw = String(s ?? "");
  const forms = new Set<string>();
  const add = (x: string) => {
    const p = plainName(x);
    if (p) forms.add(p);
  };
  add(raw);
  add(raw.replace(/\([^)]*\)/g, " "));
  for (const m of raw.matchAll(/\(([^)]*)\)/g)) add(m[1]);
  return [...forms];
};

export type StoreItemLike = {
  id: unknown;
  name?: unknown;
};

/** `small` sits inside `big` as whole words. */
const inside = (small: string, big: string) =>
  small.length >= 3 && small !== big && ` ${big} `.includes(` ${small} `);

/**
 * Build a finder over the store items. It returns, for a menu item name:
 *  1. the store item with the same name in any of its forms, or
 *  2. the one store item whose name sits inside the menu name as whole words
 *     (or the other way round), e.g. store "Special Beer" for menu
 *     "Special Beer Bottle".
 * Anything unclear gives undefined.
 */
export function makeStoreMatcher<T extends StoreItemLike>(items: T[]) {
  const list = items
    .filter((it) => it?.id != null && plainName(it.name))
    .map((it) => ({ item: it, whole: plainName(it.name), forms: nameForms(it.name) }));

  const byForm = new Map<string, typeof list>();
  for (const entry of list) {
    for (const f of entry.forms) {
      const at = byForm.get(f) ?? [];
      at.push(entry);
      byForm.set(f, at);
    }
  }

  return (menuName: unknown): T | undefined => {
    const forms = nameForms(menuName);
    if (forms.length === 0) return undefined;

    const same = new Map<string, (typeof list)[number]>();
    for (const f of forms) for (const e of byForm.get(f) ?? []) same.set(String(e.item.id), e);
    if (same.size === 1) return [...same.values()][0].item;
    if (same.size > 1) {
      const whole = plainName(menuName);
      const exact = [...same.values()].filter((e) => e.whole === whole);
      return exact.length === 1 ? exact[0].item : undefined;
    }

    const near = list.filter((e) =>
      e.forms.some((s) => forms.some((m) => inside(s, m) || inside(m, s))),
    );
    return near.length === 1 ? near[0].item : undefined;
  };
}
