// Language for the till app. Amharic first; the choice is kept on this
// computer (localStorage `qr_lang`). Changing it reloads the app.
// The word lists are shared with the web app: see shared/i18n and docs/AMHARIC.md.
import { createI18n, DEFAULT_LANG, isLang, LANG_COOKIE, type Lang, type Vars } from "@/lib/shared/i18n-engine";
import { amharic } from "./am";
import { patchDates } from "./dates";

export type { Lang, Vars };

export const i18n = createI18n(amharic);

function savedLang(): Lang {
  try {
    const v = localStorage.getItem(LANG_COOKIE);
    return v && isLang(v) ? v : DEFAULT_LANG;
  } catch {
    return DEFAULT_LANG;
  }
}

i18n.setLang(savedLang());
patchDates(() => i18n.getLang());

/** Text written in the code: t("Save"), t("Table {n}", { n }). */
export const t = (key: string, vars?: Vars) => i18n.t(key, vars);
/** Ready-made text (a label from a list, a message from the server). */
export const tr = (text: string) => i18n.tr(text);
export const getLang = () => i18n.getLang();

/** Same as tr, but leaves anything that is not a string alone. */
export function trAny<T>(v: T): T {
  return (typeof v === "string" ? i18n.tr(v) : v) as T;
}

export function switchLang(lang: Lang) {
  if (lang === i18n.getLang()) return;
  try {
    localStorage.setItem(LANG_COOKIE, lang);
  } catch {
    /* private mode: the choice lasts until the app closes */
  }
  window.location.reload();
}

/** Locale tag for dates and numbers. */
export const locale = () => (i18n.getLang() === "am" ? "am-ET" : "en-US");

/** One or many: tn(n, "{n} item", "{n} items", vars). Both keys go in the word lists. */
export const tn = (n: number, one: string, many: string, vars?: Vars) => i18n.t(n === 1 ? one : many, { n, ...vars });
