// GENERATED FILE — do not edit. Edit shared/i18n/react/dates.ts and run `node scripts/sync-shared.mjs`.
// Dates in Amharic. Across the app, date and time text is made with
// toLocaleDateString / toLocaleTimeString / toLocaleString, usually with "en-GB",
// "en-US" or no locale. In Amharic those calls get the Amharic month names
// (ዲሴም 14 2026) instead. Times always use the 24-hour clock (19:41): the
// Amharic ጥዋት/ከሰዓት words would be read as Ethiopian time and confuse people.
// A call that names any other locale is left alone. English is not touched.
import type { Lang } from "@/lib/shared/i18n-engine";

type Fmt = (this: Date, locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) => string;

const PLAIN = new Set(["en-GB", "en-US", "en"]);

function isPlain(locales: Intl.LocalesArgument): boolean {
  if (locales === undefined) return true;
  if (Array.isArray(locales)) return locales.length === 0 || locales.every((l) => PLAIN.has(String(l)));
  return PLAIN.has(String(locales));
}

const PATCHED = Symbol.for("qr.i18n.dates");

export function patchDates(getLang: () => Lang) {
  const proto = Date.prototype as unknown as Record<string | symbol, unknown>;
  if (proto[PATCHED]) return;
  proto[PATCHED] = true;

  const wrap = (name: "toLocaleString" | "toLocaleDateString" | "toLocaleTimeString", showsTime: boolean) => {
    const orig = proto[name] as Fmt;
    proto[name] = function (this: Date, locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions) {
      if (getLang() !== "am" || !isPlain(locales)) return orig.call(this, locales, options);
      const o: Intl.DateTimeFormatOptions = { ...options };
      const time = showsTime ? !(o.dateStyle && !o.timeStyle) : o.hour !== undefined || o.timeStyle !== undefined;
      if (time && o.hour12 === undefined && o.hourCycle === undefined) o.hourCycle = "h23";
      try {
        return orig.call(this, "am-ET", o);
      } catch {
        return orig.call(this, locales, options);
      }
    } as Fmt;
  };
  // toLocaleString with no time options shows the time too.
  wrap("toLocaleString", true);
  wrap("toLocaleDateString", false);
  wrap("toLocaleTimeString", true);
}
