"use client";

import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/segmented";

/**
 * Date choices on every page: today, yesterday, this week (from Monday),
 * this month, one day you pick (Custom), or a date range.
 */
export type DateFilterPreset = "today" | "yesterday" | "week" | "month" | "all" | "custom" | "range";
export type DateRange = { from?: string; to?: string };

const QUICK_PRESETS: { value: DateFilterPreset; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "yesterday", label: "Yesterday" },
  { value: "week", label: "This week" },
  { value: "month", label: "This month" },
  { value: "custom", label: "Custom" },
  { value: "range", label: "Date range" },
];

// Only on pages that pass `allTime`. The server needs a start day, so "All
// time" starts long before any business joined.
const ALL_TIME_FROM = "2000-01-01";
const QUICK_PRESETS_ALL: typeof QUICK_PRESETS = [
  ...QUICK_PRESETS.slice(0, 4),
  { value: "all", label: "All time" },
  ...QUICK_PRESETS.slice(4),
];

export const DATE_PRESETS = QUICK_PRESETS;

/** yyyy-mm-dd in local time. */
export const isoDay = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export const todayIso = () => isoDay(new Date());

const ALL_PRESETS = QUICK_PRESETS.map((p) => p.value);
const isDay = (v: string | null) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** The chosen dates as link text, e.g. "date=week" or "date=range&from=…&to=…". */
export function periodQuery(preset: DateFilterPreset, range: DateRange) {
  const q = new URLSearchParams({ date: preset });
  if ((preset === "custom" || preset === "range") && range.from && range.to) {
    q.set("from", range.from);
    q.set("to", range.to);
  }
  return q.toString();
}

/** Read the dates back from a link (unknown values fall back to Today). */
export function periodFromParams(sp: { get: (k: string) => string | null }) {
  const raw = sp.get("date") as DateFilterPreset | null;
  const preset: DateFilterPreset = raw && ALL_PRESETS.includes(raw) ? raw : "today";
  const from = sp.get("from");
  const to = sp.get("to");
  return {
    defaultPreset: preset,
    defaultFrom: isDay(from) ? from! : undefined,
    defaultTo: isDay(to) ? to! : undefined,
  };
}

/** The from/to days of the quick choices, counted from `now` (week starts Monday). */
function quickRange(preset: DateFilterPreset, now: Date): DateRange | null {
  const day = (d: Date) => isoDay(d);
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  if (preset === "today") return { from: day(now), to: day(now) };
  if (preset === "yesterday") {
    const t = day(new Date(y, m, d - 1));
    return { from: t, to: t };
  }
  if (preset === "week") {
    const back = (now.getDay() + 6) % 7; // days since Monday
    return { from: day(new Date(y, m, d - back)), to: day(now) };
  }
  if (preset === "month") return { from: day(new Date(y, m, 1)), to: day(now) };
  if (preset === "all") return { from: ALL_TIME_FROM, to: day(now) };
  return null;
}

const niceDay = (iso: string) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "...";

const shortDay = (iso: string) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "...";

/** Text for a resolved range: "Today", "3 Nov 2026" or "1 Nov 2026 to 7 Nov 2026". */
export function rangeLabel(preset: DateFilterPreset, from?: string, to?: string) {
  if (preset === "today") return "Today";
  if (preset === "yesterday") return `Yesterday, ${shortDay(from ?? "")}`;
  if (preset === "week") return `This week, ${shortDay(from ?? "")} to ${shortDay(to ?? "")}`;
  if (preset === "month") return `This month, ${shortDay(from ?? "")} to ${shortDay(to ?? "")}`;
  if (preset === "all") return "All time";
  if (preset === "custom" || from === to) return niceDay(from ?? "");
  return `${niceDay(from ?? "")} to ${niceDay(to ?? "")}`;
}

/**
 * Today / Yesterday / This week / This month / Custom / Date range filter
 * shared across the app. "Custom" picks one day; "Date range" picks a start
 * and end day.
 * Manages its own state and reports the resolved {from, to}
 * (yyyy-mm-dd, inclusive) up via onChange, including on mount.
 */
export function DateFilterBar({
  defaultPreset = "today",
  defaultFrom,
  defaultTo,
  onChange,
  viewingPrefix = "Showing:",
  showViewingBadge = true,
  inline = false,
  allTime = false,
  className = "",
}: {
  defaultPreset?: DateFilterPreset;
  /** Start days for Custom / Date range (yyyy-mm-dd). */
  defaultFrom?: string;
  defaultTo?: string;
  onChange: (range: DateRange, meta: { preset: DateFilterPreset; label: string }) => void;
  viewingPrefix?: string;
  showViewingBadge?: boolean;
  /** Quiet look: one pill switch with the day boxes beside it, no card. */
  inline?: boolean;
  /** Also offer "All time". */
  allTime?: boolean;
  className?: string;
}) {
  const [preset, setPreset] = useState<DateFilterPreset>(defaultPreset);
  const today = useMemo(() => todayIso(), []);
  const [customDate, setCustomDate] = useState(defaultFrom ?? today);
  const [rangeFrom, setRangeFrom] = useState(defaultFrom ?? today);
  const [rangeTo, setRangeTo] = useState(defaultTo ?? defaultFrom ?? today);

  const range = useMemo<DateRange>(() => {
    const quick = quickRange(preset, new Date(`${today}T12:00:00`));
    if (quick) return quick;
    if (preset === "custom") return { from: customDate, to: customDate };
    // Swap if the end day is before the start day.
    return rangeFrom && rangeTo && rangeTo < rangeFrom
      ? { from: rangeTo, to: rangeFrom }
      : { from: rangeFrom, to: rangeTo };
  }, [preset, today, customDate, rangeFrom, rangeTo]);

  const label = useMemo(() => rangeLabel(preset, range.from, range.to), [preset, range]);

  useEffect(() => {
    onChange(range, { preset, label });
    // Only the resolved range should retrigger this — `onChange` is expected
    // to be a state setter (or equivalent) rather than a memoized callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, preset, label]);

  if (inline) {
    const box = "h-10 w-auto rounded-full bg-card shadow-soft border-0";
    return (
      <div className={`flex min-w-0 flex-wrap items-center gap-2 ${className}`}>
        <Segmented aria-label="Date" value={preset} onChange={setPreset} options={allTime ? QUICK_PRESETS_ALL : QUICK_PRESETS} />
        {preset === "custom" && (
          <Input type="date" aria-label="Day" max={today} value={customDate} onChange={(e) => setCustomDate(e.target.value)} className={box} />
        )}
        {preset === "range" && (
          <div className="flex flex-wrap items-center gap-2">
            <Input type="date" aria-label="From" max={today} value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} className={box} />
            <span className="text-sm text-muted-foreground">to</span>
            <Input type="date" aria-label="To" max={today} value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} className={box} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap gap-1.5">
        {(allTime ? QUICK_PRESETS_ALL : QUICK_PRESETS).map((p) => (
          <Button
            key={p.value}
            type="button"
            variant={preset === p.value ? "selected" : "outline"}
            size="sm"
            onClick={() => setPreset(p.value)}>
            {p.label}
          </Button>
        ))}
      </div>

      {preset !== "today" && preset !== "custom" && preset !== "range" && showViewingBadge && (
        <Badge variant="muted" className="mt-3">
          {viewingPrefix} {label}
        </Badge>
      )}

      {(preset === "custom" || preset === "range") && (
        <div className="mt-3 space-y-3 rounded-card bg-card p-4 shadow-soft">
          {preset === "custom" ? (
            <Input
              type="date"
              aria-label="Day"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              className="max-w-xs"
            />
          ) : (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <Input
                type="date"
                aria-label="From"
                value={rangeFrom}
                onChange={(e) => setRangeFrom(e.target.value)}
                className="max-w-[12rem]"
              />
              <span className="text-sm text-muted-foreground">to</span>
              <Input
                type="date"
                aria-label="To"
                value={rangeTo}
                onChange={(e) => setRangeTo(e.target.value)}
                className="max-w-[12rem]"
              />
            </div>
          )}
          {showViewingBadge && (
            <Badge variant="muted">
              {viewingPrefix} {label}
            </Badge>
          )}
        </div>
      )}
    </div>
  );
}
