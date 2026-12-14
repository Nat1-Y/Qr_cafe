// Language for the whole web app (staff and guests). Amharic first; the
// choice lives in the `qr_lang` cookie so the server draws the same language
// the phone shows. Changing it reloads the page. See docs/AMHARIC.md.
import { createI18n, DEFAULT_LANG, isLang, LANG_COOKIE, type Lang, type Vars } from "@/lib/shared/i18n-engine";
import { amharic } from "./am";
import { patchDates } from "./dates";

export type { Lang, Vars };
export { LANG_COOKIE, DEFAULT_LANG };

export const i18n = createI18n(amharic);

export function langFromCookie(cookie: string | undefined | null): Lang {
  const m = cookie ? new RegExp(`(?:^|;\\s*)${LANG_COOKIE}=(\\w+)`).exec(cookie) : null;
  return m && isLang(m[1]) ? m[1] : DEFAULT_LANG;
}

patchDates(() => i18n.getLang());

if (typeof document !== "undefined") i18n.setLang(langFromCookie(document.cookie));

/** Text written in the code: t("Save"), t("Table {n}", { n }). */
export const t = (key: string, vars?: Vars) => i18n.t(key, vars);
/** Ready-made text (a label from a list, a message from the server). */
export const tr = (text: string) => i18n.tr(text);
export const getLang = () => i18n.getLang();

/** Same as tr, but leaves anything that is not a string alone. */
export function trAny<T>(v: T): T {
  return (typeof v === "string" ? i18n.tr(v) : v) as T;
}

export function saveLang(lang: Lang) {
  document.cookie = `${LANG_COOKIE}=${lang}; path=/; max-age=31536000; samesite=lax`;
}

export function switchLang(lang: Lang) {
  if (lang === i18n.getLang()) return;
  saveLang(lang);
  window.location.reload();
}

/** Locale tag for dates and numbers. */
export const locale = () => (i18n.getLang() === "am" ? "am-ET" : "en-US");

/** One or many: tn(n, "{n} item", "{n} items", vars). Both keys go in the word lists. */
export const tn = (n: number, one: string, many: string, vars?: Vars) => i18n.t(n === 1 ? one : many, { n, ...vars });
