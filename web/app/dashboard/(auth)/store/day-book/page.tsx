"use client";

import { useEffect, useMemo, useState } from "react";
import { t } from "@/lib/i18n";

import { ArrowLeftIcon, ChevronRightIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { DateFilterBar, todayIso, type DateRange } from "@/components/date-filter-bar";
import { Inventory, StockLocations, type DayBookDay, type DayBookItem, type DayBookLine } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { AmountCell } from "@/components/store/amount-cell";
import { amountParts, placeTones, qtyText, unitWord } from "@/components/store/store-theme";
import type { StockPlace } from "@/lib/inventory/stock";

const niceDay = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric" });

/** "2 bottles + 5 shots" in a line of small text. */
function SmallAmount({ qty, item }: { qty: number; item: DayBookItem }) {
  return amountParts(qty, item).map(([n, unit], i) => (
    <span key={unit}>
      {i > 0 && " + "}
      {qtyText(n)} <span>{unitWord(n, unit)}</span>
    </span>
  ));
}

/** The days without the empty ones before the item first came to the store. */
function sinceFirst(list: DayBookDay[]) {
  const empty = (d: DayBookDay) => !d.was && !d.came_in && !d.sold && !d.given && !d.fixed && !d.left;
  let end = list.length;
  while (end > 0 && empty(list[end - 1])) end--;
  return list.slice(0, end);
}

/** Was + Came in − Sold = Left, and under it the rarer changes, only when there are any. */
function Numbers({ line, item, now }: { line: DayBookLine; item: DayBookItem; now: boolean }) {
  return (
    <>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <AmountCell label="Was in store" qty={line.was} item={item} cls="bg-muted text-foreground" big />
        <AmountCell label="Came in" qty={line.came_in} item={item} cls="bg-[#e0f4f6] text-[#0b7d86]" big />
        <AmountCell label="Sold" qty={line.sold} item={item} cls="bg-primary/10 text-primary" big />
        <AmountCell label={now ? "Left now" : "Left"} qty={line.left} item={item} cls="bg-[#e1f6ee] text-[#17855c]" big />
      </div>
      {(line.given !== 0 || line.fixed !== 0) && (
        <p className="flex flex-wrap gap-x-5 gap-y-1 px-1 text-sm font-semibold text-muted-foreground">
          {line.given !== 0 && (
            <span>
              {t("Given to another store")}: <SmallAmount qty={line.given} item={item} />
            </span>
          )}
          {line.fixed !== 0 && (
            <span>
              {t("Corrected by hand")}: {line.fixed > 0 ? "+" : "−"}
              <SmallAmount qty={Math.abs(line.fixed)} item={item} />
            </span>
          )}
        </p>
      )}
    </>
  );
}

// The owner's Store day book: pick days and a store, and see for every item
// how many there were, what came in, what was sold and what was left. Tap an
// item to see only that one, day by day.
export default function StoreDayBookPage() {
  const [range, setRange] = useState<DateRange>(() => ({ from: todayIso(), to: todayIso() }));
  const [label, setLabel] = useState("Today");
  const [places, setPlaces] = useState<StockPlace[] | null>(null);
  const [placeId, setPlaceId] = useState("");
  const [itemId, setItemId] = useState("");
  const [search, setSearch] = useState("");
  const [rows, setRows] = useState<DayBookItem[]>([]);
  const [days, setDays] = useState<{ itemId: string; list: DayBookDay[] }>({ itemId: "", list: [] });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    StockLocations.list()
      .then((list: StockPlace[]) => {
        if (!current) return;
        setPlaces(list);
        setPlaceId((id) => id || list[0]?.id || "");
      })
      .catch((e) => current && setError(friendlyError(e)));
    return () => {
      current = false;
    };
  }, [attempt]);

  useEffect(() => {
    if (!placeId) return;
    // Only the answer for what is now chosen is shown, not a slower older one.
    let current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- dim the list while the chosen days load
    setBusy(true);
    const asked = { date_from: range.from, date_to: range.to, location_id: placeId };
    Promise.all([Inventory.dayBook(asked), itemId ? Inventory.dayBook({ ...asked, item_id: itemId }) : null])
      .then(([all, one]) => {
        if (!current) return;
        setRows(all.items);
        setDays({ itemId, list: sinceFirst(one?.days ?? []) });
        setError(null);
      })
      .catch((e) => current && setError(friendlyError(e)))
      .finally(() => current && setBusy(false));
    return () => {
      current = false;
    };
  }, [range.from, range.to, placeId, itemId, attempt]);

  const tones = useMemo(() => placeTones(places ?? []), [places]);
  // While another store loads, the old store's rows are not shown under its name.
  const here = useMemo(() => rows.filter((r) => r.location_id === placeId), [rows, placeId]);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? here.filter((r) => r.name.toLowerCase().includes(q)) : here;
  }, [here, search]);
  const picked = itemId ? here.find((r) => r.inventory_item_id === itemId) : undefined;
  const now = !range.to || range.to >= todayIso();

  const pickPlace = (id: string) => {
    setPlaceId(id);
    setItemId("");
    setSearch("");
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Store day book" />

      <div className="space-y-4">
        <DateFilterBar
          inline
          onChange={(r, meta) => {
            setRange(r);
            setLabel(meta.label);
          }}
        />
        {places && places.length > 1 && (
          <div role="group" aria-label="Store" className="flex flex-wrap gap-2">
            {places.map((p) => (
              <button
                key={p.id}
                type="button"
                data-no-translate
                aria-pressed={p.id === placeId}
                onClick={() => pickPlace(p.id)}
                className={cn(
                  "h-11 rounded-full px-5 text-base font-bold outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring",
                  p.id === placeId ? cn(tones[p.id].bold, "text-white") : cn(tones[p.id].tile, tones[p.id].ink),
                )}>
                {p.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {error ? (
        <div className="flex flex-col items-center gap-4 rounded-card bg-card px-6 py-14 text-center shadow-soft">
          <p className="font-semibold text-foreground">{error}</p>
          <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : places?.length === 0 ? (
        <p className="rounded-card bg-card px-6 py-14 text-center font-semibold shadow-soft">No stores yet</p>
      ) : places === null || (busy && here.length === 0) ? (
        <Skeleton className="h-80 rounded-card" />
      ) : (
        <section aria-busy={busy} className={cn("space-y-5 transition-opacity", busy && "opacity-50")}>
          {itemId ? (
            <>
              <Button variant="outline" onClick={() => setItemId("")}>
                <ArrowLeftIcon />
                All items
              </Button>
              {picked && (
                <div className="space-y-3 rounded-card bg-card p-5 shadow-soft">
                  <div>
                    <h2 data-no-translate className="text-2xl leading-snug font-bold break-words text-foreground">
                      {picked.name}
                    </h2>
                    <p className="font-semibold text-muted-foreground">{label}</p>
                  </div>
                  <Numbers line={picked} item={picked} now={now} />
                </div>
              )}
              {picked && days.itemId === itemId && days.list.length > 1 && (
                <div className="space-y-4 rounded-card bg-card p-5 shadow-soft">
                  <h3 className="text-lg font-bold">Day by day</h3>
                  <ul className="space-y-6">
                    {days.list.map((d) => (
                      <li key={d.day} className="space-y-2">
                        <p className="text-base font-bold text-foreground">{niceDay(d.day)}</p>
                        <Numbers line={d} item={picked} now={d.day >= todayIso()} />
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : here.length === 0 ? (
            <p className="rounded-card bg-card px-6 py-14 text-center font-semibold shadow-soft">No items in this store yet.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-lg font-bold text-foreground">{label}</p>
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Find an item…"
                  className="h-11 w-full rounded-full border-0 bg-card px-5 shadow-soft sm:w-72"
                />
              </div>
              {shown.length === 0 ? (
                <p className="rounded-card bg-card px-6 py-14 text-center font-semibold shadow-soft">No item matches that name.</p>
              ) : (
                <ul className="grid gap-4 xl:grid-cols-2">
                  {shown.map((r) => (
                    <li key={r.inventory_item_id}>
                      <button
                        type="button"
                        onClick={() => setItemId(r.inventory_item_id)}
                        className="block h-full w-full space-y-3 rounded-card bg-card p-5 text-left shadow-soft outline-none transition-transform focus-visible:ring-4 focus-visible:ring-ring motion-safe:hover:-translate-y-0.5">
                        <span className="flex items-start justify-between gap-3">
                          <span data-no-translate className="min-w-0 text-lg leading-snug font-bold break-words text-foreground">
                            {r.name}
                          </span>
                          <ChevronRightIcon className="mt-1 size-5 shrink-0 text-muted-foreground" />
                        </span>
                        <Numbers line={r} item={r} now={now} />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
