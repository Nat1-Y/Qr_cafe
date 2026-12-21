"use client";

import { useEffect, useMemo, useState } from "react";
import { tn } from "@/lib/i18n";

import { CoffeeIcon, WarehouseIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/page-header";
import { DateFilterBar, todayIso, type DateRange } from "@/components/date-filter-bar";
import { Inventory, StockLocations, type SoldItem } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { amountParts, placeTones, qtyText, unitWord } from "@/components/store/store-theme";
import { PlaceIcon, type PlaceWithNote } from "@/components/store/store-cards";
import { useIsStorekeeper } from "@/components/store/store-shell";

/** One number of a row: what it is, then the amount. */
function Cell({ label, qty, item, cls, big }: { label: string; qty: number; item: SoldItem; cls: string; big?: boolean }) {
  return (
    <div className={cn("min-w-0 rounded-xl px-3 py-2", cls)}>
      <p className="text-sm font-bold">{label}</p>
      <Amount qty={qty} item={item} big={big} />
    </div>
  );
}

/** "5 bottles + 27 shots", with big numbers and small units. */
function Amount({ qty, item, big }: { qty: number; item: SoldItem; big?: boolean }) {
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5 text-base font-bold">
      {amountParts(qty, item).map(([n, unit], i) => (
        <span key={unit} className="whitespace-nowrap">
          {i > 0 && <span className="mr-1.5">+</span>}
          <span className={cn("text-xl tabular-nums", big && "text-2xl leading-none")}>
            {qtyText(n)}
          </span>{" "}
          <span>{unitWord(n, unit)}</span>
        </span>
      ))}
    </span>
  );
}

// What was sold from each store, most sold first, with what came into the
// store in the same days (item requests, transfers, bought) and what is left
// now. Storekeepers see only the stores given to them (the server sends
// nothing else). Amounts only, no money.
export default function StoreSoldPage() {
  const storekeeper = useIsStorekeeper();
  const [range, setRange] = useState<DateRange>(() => ({ from: todayIso(), to: todayIso() }));
  const [places, setPlaces] = useState<PlaceWithNote[] | null>(null);
  const [rows, setRows] = useState<SoldItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    // Only the answer for the days now chosen is shown, not a slower older one.
    let current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- dim the list while the chosen days load
    setBusy(true);
    Promise.all([StockLocations.list(), Inventory.sold({ date_from: range.from, date_to: range.to })])
      .then(([locs, sold]) => {
        if (!current) return;
        setPlaces(locs);
        setRows(sold);
        setError(null);
      })
      .catch((e) => current && setError(friendlyError(e)))
      .finally(() => current && setBusy(false));
    return () => {
      current = false;
    };
  }, [range.from, range.to, attempt]);

  const tones = useMemo(() => placeTones(places ?? []), [places]);
  const byPlace = useMemo(() => {
    const m = new Map<string, SoldItem[]>();
    for (const r of rows) m.set(r.location_id, [...(m.get(r.location_id) ?? []), r]);
    return m;
  }, [rows]);

  return (
    <div className="space-y-6">
      <PageHeader title="Items sold" />
      <DateFilterBar inline onChange={setRange} />

      {error ? (
        <div className="flex flex-col items-center gap-4 rounded-card bg-card px-6 py-14 text-center shadow-soft">
          <p className="font-semibold text-foreground">{error}</p>
          <Button variant="outline" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </Button>
        </div>
      ) : places === null ? (
        <Skeleton className="h-80 rounded-card" />
      ) : places.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-14 text-center shadow-soft">
          <span className="grid size-16 place-items-center rounded-2xl bg-[#e0f4f6] text-[#0b7d86]">
            <WarehouseIcon className="size-8" />
          </span>
          <p className="font-semibold text-foreground">{storekeeper ? "No store for you yet" : "No stores yet"}</p>
          {storekeeper && <p className="text-sm text-muted-foreground">Ask your manager to give you a store.</p>}
        </div>
      ) : (
        <div
          aria-busy={busy}
          className={cn("grid items-start gap-6 transition-opacity", places.length > 1 && "xl:grid-cols-2", busy && "opacity-50")}>
          {places.map((place) => {
            const items = byPlace.get(place.id) ?? [];
            const tone = tones[place.id];
            return (
              <section key={place.id} aria-label={place.name} className="overflow-hidden rounded-card bg-card shadow-soft">
                <header className={cn("flex items-center gap-4 p-5 text-white", tone.bold)}>
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-white/20">
                    <PlaceIcon place={place} className="size-6" />
                  </span>
                  <h2 data-no-translate className="min-w-0 flex-1 text-xl leading-tight font-semibold break-words text-white">
                    {place.name}
                  </h2>
                  {items.length > 0 && (
                    <span className="shrink-0 rounded-full bg-white/20 px-3 py-1 text-sm font-semibold tabular-nums">
                      {tn(items.length, "{n} item", "{n} items")}
                    </span>
                  )}
                </header>

                {items.length === 0 ? (
                  <div className="flex flex-col items-center gap-3 px-6 py-10 text-center">
                    <span className={cn("grid size-12 place-items-center rounded-2xl", tone.tile, tone.ink)}>
                      <CoffeeIcon className="size-6" />
                    </span>
                    <p className="text-muted-foreground">Nothing sold in these dates.</p>
                  </div>
                ) : (
                  <ul className="space-y-1 p-2">
                    {items.map((item) => (
                      <li key={item.inventory_item_id} className="rounded-2xl px-3 py-4 even:bg-muted/40">
                        <p data-no-translate className="text-lg leading-snug font-bold break-words text-foreground">
                          {item.name}
                        </p>
                        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <Cell label="Came in" qty={Number(item.came_in) || 0} item={item} cls="bg-[#e0f4f6] text-[#0b7d86]" />
                          <Cell label="Sold" qty={item.sold} item={item} cls="bg-primary/10 text-primary" big />
                          <Cell label="Left now" qty={item.left} item={item} cls="bg-muted text-foreground" />
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
