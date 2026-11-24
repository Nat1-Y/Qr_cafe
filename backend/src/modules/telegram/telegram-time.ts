// Branch-local days and times for reports and schedules. The server runs in
// UTC; each branch has its own zone (Africa/Addis_Ababa today).

import { zonedDayBoundaryToUtc } from "../../common/time/branch-timezone";
import type { Lang } from "./telegram-types";

export interface LocalParts {
  /** "YYYY-MM-DD" in the branch's zone. */
  date: string;
  /** Minutes since local midnight. */
  minute: number;
  /** 1 = Monday … 7 = Sunday. */
  weekday: number;
}

const WEEKDAYS: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

export function localParts(at: Date, timeZone: string): LocalParts {
  const parts: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
  }).formatToParts(at)) {
    parts[p.type] = p.value;
  }
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    weekday: WEEKDAYS[parts.weekday] ?? 1,
  };
}

/** "2026-11-24" + n days. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
}

/** First and last instant of a local day (or of several days). */
export function dayRange(fromDate: string, toDate: string, timeZone: string): { from: Date; to: Date } {
  return {
    from: zonedDayBoundaryToUtc(fromDate, timeZone, false),
    to: zonedDayBoundaryToUtc(toDate, timeZone, true),
  };
}

/** Monday of the week that holds `date`. */
export function mondayOf(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = Sunday
  return addDays(date, wd === 0 ? -6 : 1 - wd);
}

function localeFor(lang: Lang) {
  // Amharic readers get the Ethiopian calendar (ኅዳር 15 2019).
  return lang === "am" ? "am-ET-u-ca-ethiopic" : "en-GB";
}

/** A local day as words: "Tue, 24 Nov 2026" / "ማክሰኞ፣ ኅዳር 15 2019". */
export function dayLabel(lang: Lang, date: string, timeZone: string, withWeekday = true): string {
  // Noon local time is safely inside the day in every zone.
  const at = new Date(zonedDayBoundaryToUtc(date, timeZone, false).getTime() + 12 * 3600_000);
  try {
    return new Intl.DateTimeFormat(localeFor(lang), {
      timeZone,
      ...(withWeekday ? { weekday: lang === "am" ? "long" : "short" } : {}),
      day: "numeric",
      month: lang === "am" ? "long" : "short",
      year: "numeric",
    }).format(at);
  } catch {
    return date;
  }
}

/** "17 Nov – 23 Nov 2026". */
export function rangeLabel(lang: Lang, fromDate: string, toDate: string, timeZone: string): string {
  if (fromDate === toDate) return dayLabel(lang, fromDate, timeZone);
  const at = (d: string) => new Date(zonedDayBoundaryToUtc(d, timeZone, false).getTime() + 12 * 3600_000);
  try {
    const short = new Intl.DateTimeFormat(localeFor(lang), {
      timeZone,
      day: "numeric",
      month: lang === "am" ? "long" : "short",
    });
    return `${short.format(at(fromDate))} – ${dayLabel(lang, toDate, timeZone, false)}`;
  } catch {
    return `${fromDate} – ${toDate}`;
  }
}

/** Weekday name for a local date ("Saturday" / "ቅዳሜ"). */
export function weekdayName(lang: Lang, date: string, timeZone: string): string {
  const at = new Date(zonedDayBoundaryToUtc(date, timeZone, false).getTime() + 12 * 3600_000);
  try {
    return new Intl.DateTimeFormat(lang === "am" ? "am-ET" : "en-GB", { timeZone, weekday: "long" }).format(at);
  } catch {
    return date;
  }
}

export type PeriodKind = "today" | "yesterday" | "week" | "month";

/** Local dates and instants for /today, /yesterday, /week (from Monday), /month (from the 1st). */
export function periodRange(kind: PeriodKind, timeZone: string, now = new Date()) {
  const today = localParts(now, timeZone).date;
  let fromDate = today;
  let toDate = today;
  if (kind === "yesterday") fromDate = toDate = addDays(today, -1);
  if (kind === "week") fromDate = mondayOf(today);
  if (kind === "month") fromDate = `${today.slice(0, 7)}-01`;
  const { from, to } = dayRange(fromDate, toDate, timeZone);
  // "So far": never count past now.
  return { fromDate, toDate, from, to: kind === "yesterday" ? to : new Date(Math.min(to.getTime(), now.getTime())) };
}
