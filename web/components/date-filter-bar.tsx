"use client";

import { useEffect, useMemo, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/segmented";

/** The only three date choices anywhere in the app: today, one day you pick, or a date range. */
export type DateFilterPreset = "today" | "custom" | "range";
export type DateRange = { from?: string; to?: string };

export const DATE_PRESETS: { value: DateFilterPreset; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "custom", label: "Custom" },
  { value: "range", label: "Date range" },
];

/** yyyy-mm-dd in local time. */
export const isoDay = (d: Date) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

export const todayIso = () => isoDay(new Date());

const niceDay = (iso: string) =>
  iso ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "...";

/** Text for a resolved range: "Today", "3 Nov 2026" or "1 Nov 2026 to 7 Nov 2026". */
export function rangeLabel(preset: DateFilterPreset, from?: string, to?: string) {
  if (preset === "today") return "Today";
  if (preset === "custom") return niceDay(from ?? "");
  return `${niceDay(from ?? "")} to ${niceDay(to ?? "")}`;
}

/**
 * Today / Custom / Date range filter shared across the app.
 * "Custom" picks one day; "Date range" picks a start and end day.
 * Manages its own state and reports the resolved {from, to}
 * (yyyy-mm-dd, inclusive) up via onChange, including on mount.
 */
export function DateFilterBar({
  defaultPreset = "today",
  onChange,
  viewingPrefix = "Showing:",
  showViewingBadge = true,
  inline = false,
  className = "",
}: {
  defaultPreset?: DateFilterPreset;
  onChange: (range: DateRange, meta: { preset: DateFilterPreset; label: string }) => void;
  viewingPrefix?: string;
  showViewingBadge?: boolean;
  /** Quiet look: one pill switch with the day boxes beside it, no card. */
  inline?: boolean;
  className?: string;
}) {
  const [preset, setPreset] = useState<DateFilterPreset>(defaultPreset);
  const today = useMemo(() => todayIso(), []);
  const [customDate, setCustomDate] = useState(today);
  const [rangeFrom, setRangeFrom] = useState(today);
  const [rangeTo, setRangeTo] = useState(today);

  const range = useMemo<DateRange>(() => {
    if (preset === "today") return { from: today, to: today };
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
    const box = "h-10 w-auto rounded-full";
    return (
      <div className={`flex flex-wrap items-center gap-2 ${className}`}>
        <Segmented aria-label="Date" value={preset} onChange={setPreset} options={DATE_PRESETS} />
        {preset === "custom" && (
          <Input type="date" aria-label="Day" value={customDate} onChange={(e) => setCustomDate(e.target.value)} className={box} />
        )}
        {preset === "range" && (
          <div className="flex items-center gap-2">
            <Input type="date" aria-label="From" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} className={box} />
            <span className="text-sm text-muted-foreground">to</span>
            <Input type="date" aria-label="To" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} className={box} />
          </div>
        )}
      </div>
    );
  }

  return (
    <div className={className}>
      <div className="flex flex-wrap gap-1.5">
        {DATE_PRESETS.map((p) => (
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

      {preset !== "today" && (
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
