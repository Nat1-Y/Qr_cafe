"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";

import { PlusIcon, SearchIcon, WarehouseIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Inventory, StockLocations } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { isTrackedAt, qtyAt, type StockItem, type StockPlace } from "@/lib/inventory/stock";
import { ItemCard, PlaceIcon, type PlaceWithNote } from "@/components/store/store-cards";
import { AddMoreDialog, EditItemDialog, NewItemDialog } from "@/components/store/store-item-dialogs";
import { PrintButton } from "@/components/requests/print-button";
import { useIsStorekeeper } from "@/components/store/store-shell";
import { locationsSection, placeTones, statusTone, stockStatus, toneFor } from "@/components/store/store-theme";

const PAGE = 48;

type Filter = "all" | "low" | "empty";

// One store: its items, and "New item" on top. Each item has two buttons:
// Add, and Edit (name, amount and delete are all in there). Storekeepers get
// none of these: their items come in through Item and Purchase requests.
export default function StorePlacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const storekeeper = useIsStorekeeper();

  const [places, setPlaces] = useState<PlaceWithNote[]>([]);
  const [items, setItems] = useState<StockItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [shown, setShown] = useState(PAGE);

  const [newOpen, setNewOpen] = useState(false);
  // A fresh, empty New item form each time it opens.
  const [newKey, setNewKey] = useState(0);
  const openNew = () => {
    setNewKey((k) => k + 1);
    setNewOpen(true);
  };
  const [adding, setAdding] = useState<StockItem | null>(null);
  const [editing, setEditing] = useState<StockItem | null>(null);

  async function reload() {
    try {
      const [locs, its] = await Promise.all([StockLocations.list(), Inventory.list()]);
      setPlaces(locs);
      setItems(its);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load when the page opens
    reload();
     
  }, []);

  const place = places.find((p) => p.id === id) ?? null;
  const tone = useMemo(() => placeTones(places)[id] ?? toneFor(id), [places, id]);

  // Managers may add and change things; storekeepers only look.
  const canChange = !storekeeper && can("inventory", "update");
  const canDelete = !storekeeper && can("inventory", "delete");
  const canAdd = !storekeeper && can("inventory", "write");

  const storeItems = useMemo(
    () => (place ? items.filter((i) => isTrackedAt(i, place, storekeeper)) : []),
    [items, place, storekeeper],
  );

  const counts = useMemo(() => {
    let low = 0;
    let empty = 0;
    for (const i of storeItems) {
      const s = stockStatus(qtyAt(i, id), i.min_quantity);
      if (s === "low") low++;
      if (s === "empty") empty++;
    }
    return { all: storeItems.length, low, empty };
  }, [storeItems, id]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return storeItems
      .filter((i) => !q || i.name.toLowerCase().includes(q))
      .filter((i) => filter === "all" || stockStatus(qtyAt(i, id), i.min_quantity) === filter)
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [storeItems, search, filter, id]);

  async function removeItem(item: StockItem) {
    if (!window.confirm(t("Delete {name} from every store?", { name: item.name }))) return;
    try {
      await Inventory.remove(item.id);
      toast.success("Item deleted");
      setEditing(null);
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  if (loading && !place) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-44 rounded-card" />
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-56 rounded-card" />
          ))}
        </div>
      </div>
    );
  }

  if (!place) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-14 text-center shadow-soft">
        <span className="grid size-16 place-items-center rounded-2xl bg-[#e0f4f6] text-[#0b7d86]">
          <WarehouseIcon className="size-8" />
        </span>
        <p className="font-semibold text-foreground">We couldn&apos;t find this store.</p>
        <Button variant="outline" asChild>
          <Link href={locationsSection.href}>See all stores</Link>
        </Button>
      </div>
    );
  }

  // "Running low" and "Empty" show only when there is something in them.
  const filters: { key: Filter; label: string; count: number; pill: string }[] = [
    { key: "all", label: "All", count: counts.all, pill: cn(tone.bold, "text-white") },
    { key: "low", label: statusTone.low.label, count: counts.low, pill: "bg-[#e09a10] text-white" },
    { key: "empty", label: statusTone.empty.label, count: counts.empty, pill: "bg-[#c23a5b] text-white" },
  ];
  const shownFilters = filters.filter((f) => f.key === "all" || f.count > 0 || f.key === filter);

  return (
    <div className="space-y-6">
      {/* The store, in its own colour, with "New item" on top */}
      <header className={cn("relative overflow-hidden rounded-card p-6 text-white shadow-soft sm:p-8", tone.bold)}>
        <span aria-hidden className="pointer-events-none absolute -top-16 -right-16 size-56 rounded-full bg-white/10" />
        <span aria-hidden className="pointer-events-none absolute -bottom-24 left-1/4 size-48 rounded-full bg-white/5" />
        <div className="relative flex flex-wrap items-center gap-5">
          <span className="grid size-16 shrink-0 place-items-center rounded-3xl bg-white/20">
            <PlaceIcon place={place} className="size-8" />
          </span>
          <h1
            data-no-translate
            className="min-w-0 flex-1 text-2xl leading-tight font-semibold break-words text-white sm:text-3xl">
            {place.name}
          </h1>
          {canAdd && (
            <Button
              onClick={openNew}
              className={cn(
                "h-14 w-full bg-white px-8 text-lg font-semibold shadow-soft hover:bg-white/90 sm:w-auto [&_svg]:size-5",
                tone.ink,
              )}>
              <PlusIcon />
              New item
            </Button>
          )}
        </div>
      </header>

      {/* Search + filter */}
      {storeItems.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-56 flex-1 sm:max-w-md">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setShown(PAGE);
              }}
              placeholder="Search items…"
              aria-label="Search items"
              className="h-12 rounded-full pl-12 text-base"
            />
          </div>
          {shownFilters.length > 1 && (
            <div role="tablist" aria-label="Show" className="flex flex-wrap gap-2">
              {shownFilters.map((f) => {
                const active = filter === f.key;
                return (
                  <button
                    key={f.key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setFilter(f.key);
                      setShown(PAGE);
                    }}
                    className={cn(
                      "inline-flex h-12 items-center gap-2 rounded-full px-4 text-sm font-semibold outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring",
                      active ? cn(f.pill, "shadow-soft") : "bg-card text-muted-foreground shadow-soft hover:text-foreground",
                    )}>
                    {f.label}
                    <span className={cn("rounded-full px-2 py-0.5 text-xs tabular-nums", active ? "bg-white/25" : "bg-muted")}>
                      {f.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
          <PrintButton ask={{ store_id: id }} label="Print list" className="h-12 px-6 text-base" />
        </div>
      )}

      {/* Items */}
      {storeItems.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-14 text-center shadow-soft">
          <span className={cn("grid size-16 place-items-center rounded-2xl", tone.tile, tone.ink)}>
            <PlaceIcon place={place} className="size-8" />
          </span>
          <p className="text-lg font-semibold text-foreground">No items yet</p>
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-card bg-card px-6 py-12 text-center text-sm text-muted-foreground shadow-soft">
          {search ? "No items found." : "Nothing here."}
        </div>
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {visible.slice(0, shown).map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                tone={tone}
                qty={qtyAt(item, id)}
                onAdd={canAdd ? () => setAdding(item) : undefined}
                onEdit={canChange ? () => setEditing(item) : undefined}
                onDelete={canDelete && !canChange ? () => removeItem(item) : undefined}
              />
            ))}
          </div>
          {visible.length > shown && (
            <div className="flex justify-center">
              <Button variant="outline" className="h-12 px-8 text-base" onClick={() => setShown((n) => n + PAGE)}>
                Show more
              </Button>
            </div>
          )}
        </>
      )}

      {canAdd && (
        <>
          <NewItemDialog
            key={`new-${newKey}`}
            open={newOpen}
            onOpenChange={setNewOpen}
            place={place as StockPlace}
            tone={tone}
            storeItems={storeItems}
            allItems={items}
            onSaved={reload}
          />
          <AddMoreDialog
            key={`add-${adding?.id ?? ""}`}
            item={adding}
            place={place}
            tone={tone}
            current={adding ? qtyAt(adding, id) : 0}
            onClose={() => setAdding(null)}
            onSaved={reload}
          />
        </>
      )}
      {canChange && (
        <EditItemDialog
          key={`edit-${editing?.id ?? ""}`}
          item={editing}
          place={place}
          tone={tone}
          current={editing ? qtyAt(editing, id) : 0}
          onClose={() => setEditing(null)}
          onSaved={reload}
          onDelete={canDelete && editing ? () => removeItem(editing) : undefined}
        />
      )}
    </div>
  );
}
