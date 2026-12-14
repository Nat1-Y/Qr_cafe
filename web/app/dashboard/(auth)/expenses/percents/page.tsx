"use client";

import { t } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { BanknoteIcon, InfoIcon, Loader2, PlusIcon, RefreshCwIcon, Trash2Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { tones } from "@/components/layout/sidebar/nav-data";
import { Profit, SERVER_TOO_OLD, isServerTooOld, type CostPercents, type PercentRule } from "@/lib/profit";
import { formatETB } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import { isAllAccessRole } from "@/lib/permissions";
import { getUser } from "@/lib/auth";
import { cn } from "@/lib/utils";
import { useIsClient } from "@/hooks/use-is-client";

/** A row on screen: percent is what was typed, so it can be empty. */
type Row = { key: string; id?: string; name: string; percent: string };

const EXAMPLE_SALES = 100_000;

let nextKey = 0;
const toRows = (rules: PercentRule[]): Row[] =>
  rules.map((r) => ({ key: `r${nextKey++}`, id: r.id, name: r.name, percent: String(r.percent) }));

const num = (s: string) => {
  const v = Number(s);
  return s.trim() === "" || !Number.isFinite(v) ? 0 : v;
};
const pct = (n: number) => `${Math.round(n * 100) / 100}%`;

/** "9 Dec 2026" */
const niceDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
};

// Expense percents: the list taken from each day's sales to show profit.
// Example on the right shows what the list means for 100,000 birr of sales.
export default function CostPercentsPage() {
  const isClient = useIsClient();
  // Profit and its percents are for the owner only.
  const canEdit = isClient && isAllAccessRole(getUser()?.role);

  const [saved, setSaved] = useState<CostPercents | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAllAccessRole(getUser()?.role)) return;
    Profit.percents()
      .then((p) => {
        setSaved(p);
        setRows(toRows(p.rules));
      })
      .catch((e) => {
        if (isServerTooOld(e)) setLoadError(SERVER_TOO_OLD);
        else {
          setLoadError("We couldn't load the percents. Refresh the page to try again.");
          toast.error(friendlyError(e, "Couldn't load the percents. Please try again."));
        }
      });
  }, []);

  const total = useMemo(() => Math.round(rows.reduce((s, r) => s + num(r.percent), 0) * 100) / 100, [rows]);
  const over = total > 100;

  // Something typed that isn't saved yet.
  const changed = useMemo(() => {
    if (!saved) return false;
    const now = rows.map((r) => `${r.name.trim()}|${num(r.percent)}`).join(";");
    const before = saved.rules.map((r) => `${r.name}|${r.percent}`).join(";");
    return now !== before;
  }, [rows, saved]);

  // Ask before leaving with unsaved changes.
  useEffect(() => {
    if (!changed) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [changed]);

  const problem = useMemo(() => {
    const names = new Set<string>();
    for (const r of rows) {
      const name = r.name.trim();
      if (!name) return "Every cost needs a name.";
      if (names.has(name.toLowerCase())) return `"${name}" is in the list two times.`;
      names.add(name.toLowerCase());
      const v = Number(r.percent);
      if (r.percent.trim() === "" || !Number.isFinite(v)) return `Enter a percent for "${name}".`;
      if (v < 0 || v > 100) return `The percent for "${name}" must be from 0 to 100.`;
    }
    if (over) return "All the percents together are more than 100%. Make some smaller.";
    return null;
  }, [rows, over]);

  const update = (key: string, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  function addRow() {
    const key = `r${nextKey++}`;
    setRows((rs) => [...rs, { key, name: "", percent: "" }]);
    // Put the cursor in the new name box.
    setTimeout(() => document.getElementById(`name-${key}`)?.focus(), 0);
  }

  async function save() {
    if (problem) {
      toast.error(problem);
      return;
    }
    setSaving(true);
    try {
      const p = await Profit.savePercents(rows.map((r) => ({ id: r.id, name: r.name.trim(), percent: num(r.percent) })));
      setSaved(p);
      setRows(toRows(p.rules));
      toast.success("Percents saved. They count from today.");
    } catch (e) {
      toast.error(isServerTooOld(e) ? SERVER_TOO_OLD : friendlyError(e, "Couldn't save the percents. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pt-2">
      <PageHeader
        title="Expense percents"
        description="Each day, these percents are taken from that day's total sales. What is left is your profit."
        action={
          <Button variant="outline" asChild>
            <Link href="/dashboard/expenses/profit">
              <BanknoteIcon />
              See profit
            </Link>
          </Button>
        }
      />

      {isClient && !canEdit ? (
        <p className="rounded-card bg-card px-6 py-14 text-center text-muted-foreground shadow-soft">
          Only the owner can see and change the expense percents.
        </p>
      ) : !saved && loadError ? (
        <p className="rounded-card bg-card px-6 py-14 text-center text-muted-foreground shadow-soft">{loadError}</p>
      ) : !saved ? (
        <Skeleton className="h-96 rounded-card" />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[1fr_20rem]">
          {/* The list */}
          <div className="rounded-card bg-card p-5 shadow-soft sm:p-6">
            <div className="mb-1 grid grid-cols-[1fr_6.5rem_2.5rem] gap-2 px-1 text-sm font-semibold text-muted-foreground">
              <span>Expense type</span>
              <span>Percent</span>
              <span />
            </div>

            {rows.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No expenses. Your profit will be the same as your total sales.
              </p>
            ) : (
              <ul className="space-y-2">
                {rows.map((r) => (
                  <li key={r.key} className="grid grid-cols-[1fr_6.5rem_2.5rem] items-center gap-2">
                    <Input
                      id={`name-${r.key}`}
                      aria-label="Cost name"
                      value={r.name}
                      maxLength={60}
                      placeholder="Example: Rent"
                      disabled={!canEdit}
                      onChange={(e) => update(r.key, { name: e.target.value })}
                    />
                    <div className="relative">
                      <Input
                        aria-label={t("Percent for {value}", { value: r.name || "this cost" })}
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={100}
                        step="0.5"
                        value={r.percent}
                        placeholder="0"
                        disabled={!canEdit}
                        onChange={(e) => update(r.key, { percent: e.target.value })}
                        className="pr-7 text-right font-semibold tabular-nums"
                      />
                      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">
                        %
                      </span>
                    </div>
                    {canEdit ? (
                      <Button
                        variant="ghost"
                        size="icon"
                        title={t("Remove {value}", { value: r.name || "this cost" })}
                        onClick={() => setRows((rs) => rs.filter((x) => x.key !== r.key))}>
                        <Trash2Icon className="text-destructive" />
                      </Button>
                    ) : (
                      <span />
                    )}
                  </li>
                ))}
              </ul>
            )}

            {canEdit && (
              <Button variant="ghost" className="mt-3 text-primary" onClick={addRow} disabled={rows.length >= 30}>
                <PlusIcon />
                Add an expense
              </Button>
            )}

            <div
              className={cn(
                "mt-4 flex items-center justify-between rounded-card px-4 py-3",
                over ? tones.rose.tile : tones.sky.tile,
              )}>
              <span className={cn("text-sm font-semibold", over ? tones.rose.ink : tones.sky.ink)}>All expenses together</span>
              <span className={cn("text-xl font-bold tabular-nums", over ? tones.rose.ink : tones.sky.ink)}>{pct(total)}</span>
            </div>
            <p className="mt-2 px-1 text-sm text-muted-foreground">
              Your profit margin: <b className="text-foreground">{pct(Math.max(100 - total, 0))}</b> of every sale.
            </p>

            {canEdit && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <Button
                  variant="ghost"
                  className="text-muted-foreground"
                  onClick={() => setRows(toRows(saved.starting_list))}>
                  <RefreshCwIcon />
                  Use the starting list
                </Button>
                <Button onClick={save} disabled={saving || !changed || !!problem}>
                  {saving && <Loader2 className="animate-spin" />}
                  Save percents
                </Button>
              </div>
            )}
            {canEdit && problem && changed && <p className="mt-2 text-right text-sm text-destructive">{problem}</p>}
            {isClient && !canEdit && (
              <p className="mt-4 text-sm text-muted-foreground">Only the owner can change the percents.</p>
            )}
          </div>

          {/* Example: what this list means for 100,000 birr */}
          <aside className="space-y-4">
            <div className="rounded-card bg-card p-5 shadow-soft">
              <p className="text-sm font-medium text-muted-foreground">Example: a day with total sales of</p>
              <p className="text-2xl font-bold text-primary tabular-nums">{formatETB(EXAMPLE_SALES)}</p>
              <ul className="mt-3 space-y-1.5 text-sm">
                {rows
                  .filter((r) => r.name.trim() || num(r.percent) > 0)
                  .map((r) => (
                    <li key={r.key} className="flex justify-between gap-3">
                      <span className="truncate text-muted-foreground">
                        {r.name.trim() || "New expense"} {pct(num(r.percent))}
                      </span>
                      <span className="shrink-0 tabular-nums">− {formatETB((EXAMPLE_SALES * num(r.percent)) / 100)}</span>
                    </li>
                  ))}
              </ul>
              <div className={cn("mt-3 flex justify-between rounded-xl px-3 py-2.5", over ? tones.rose.tile : tones.mint.tile)}>
                <span className={cn("text-sm font-semibold", over ? tones.rose.ink : tones.mint.ink)}>Profit</span>
                <span className={cn("font-bold tabular-nums", over ? tones.rose.ink : tones.mint.ink)}>
                  {formatETB((EXAMPLE_SALES * (100 - total)) / 100)}
                </span>
              </div>
            </div>

            <p className={cn("flex items-start gap-2.5 rounded-card px-4 py-3 text-sm", tones.sun.tile)}>
              <InfoIcon className={cn("mt-0.5 size-4 shrink-0", tones.sun.ink)} />
              <span>
                {saved.is_starting_list
                  ? "These are the starting percents. Change them to fit your business, then save."
                  : `This list counts from ${niceDay(saved.since ?? saved.today)}.`}{" "}
                A change counts from today. Past days keep the percents they had.
              </span>
            </p>
          </aside>
        </div>
      )}
    </div>
  );
}
