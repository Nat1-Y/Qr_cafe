"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "@/lib/i18n/toast";

import { PlusIcon, SearchIcon, WarehouseIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Inventory, StockLocations } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { adjustBody, isTrackedAt, qtyAt, type StockItem, type StockPlace } from "@/lib/inventory/stock";
import { AdjustStockDialog, type AdjustState } from "@/components/inventory/AdjustStockDialog";
import { ItemCard, PlaceIcon, type PlaceWithNote } from "@/components/store/store-cards";
import { AddMoreDialog, EditItemDialog, NewItemDialog } from "@/components/store/store-item-dialogs";
import { useIsStorekeeper } from "@/components/store/store-shell";
import { locationsSection, placeTones, statusTone, stockStatus, storeTools, toneFor } from "@/components/store/store-theme";

const PAGE = 48;

type Filter = "all" | "low" | "empty";

// One store: its items, and "New item" on top. Managers also change, edit
// and delete items here; storekeepers only add.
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
  const [adjust, setAdjust] = useState<AdjustState | null>(null);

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

  // Managers may change things; storekeepers only add.
  const canChange = !storekeeper && can("inventory", "update");
  const canDelete = !storekeeper && can("inventory", "delete");
  const canAdd = can("inventory", "write");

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

  async function saveAdjust() {
    if (!adjust || !place) return;
    const result = adjustBody(place.id, {
      mode: adjust.mode,
      value: adjust.value,
      unit: adjust.unit,
      piecesPerUnit: adjust.item.pieces_per_unit,
    });
    if (!result.ok) return toast.error(result.error);
    try {
      await Inventory.setQuantity(adjust.item.id, result.body);
      toast.success("Amount saved");
      setAdjust(null);
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  async function removeItem(item: StockItem) {
    if (!window.confirm(`Delete "${item.name}" from every store?`)) return;
    try {
      await Inventory.remove(item.id);
      toast.success("Item deleted");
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

  const tools = storekeeper ? [] : storeTools.filter((t) => !t.resource || can(t.resource, "read"));
  const filters: { key: Filter; label: string; count: number; pill: string }[] = [
    { key: "all", label: "All", count: counts.all, pill: cn(tone.bold, "text-white") },
    { key: "low", label: statusTone.low.label, count: counts.low, pill: "bg-[#e09a10] text-white" },
    { key: "empty", label: statusTone.empty.label, count: counts.empty, pill: "bg-[#c23a5b] text-white" },
  ];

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
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-3xl leading-tight font-semibold text-white">{place.name}</h1>
            {(place.description || place.is_default) && (
              <p className="text-sm text-white/85">
                {[place.description, place.is_default && "Main store"].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          {canAdd && (
            <Button
              size="lg"
              onClick={openNew}
              className={cn("bg-white font-semibold shadow-soft hover:bg-white/90", tone.ink)}>
              <PlusIcon />
              New item
            </Button>
          )}
        </div>
        <div className="relative mt-6 flex flex-wrap gap-2 text-sm font-semibold">
          <span className="rounded-full bg-white/20 px-3.5 py-1.5 tabular-nums">
            {counts.all} {counts.all === 1 ? "item" : "items"}
          </span>
          {counts.low > 0 && (
            <span className="rounded-full bg-white px-3.5 py-1.5 text-[#a46800] tabular-nums">{counts.low} running low</span>
          )}
          {counts.empty > 0 && (
            <span className="rounded-full bg-white px-3.5 py-1.5 text-[#c23a5b] tabular-nums">{counts.empty} empty</span>
          )}
        </div>
      </header>

      {/* Manager tools for this store */}
      {tools.length > 0 && (
        <nav aria-label="Store tools" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          {tools.map((t) => (
            <Link
              key={t.key}
              href={t.withPlace ? `${t.href}?place=${place.id}` : t.href}
              className={cn(
                "inline-flex h-10 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap outline-none",
                "transition-[filter] hover:brightness-95 focus-visible:ring-4 focus-visible:ring-ring",
                t.tone.tile,
                t.tone.ink,
              )}>
              <t.icon className="size-4" />
              {t.title}
            </Link>
          ))}
        </nav>
      )}

      {/* Search + filter */}
      {storeItems.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-56 flex-1 sm:max-w-sm">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setShown(PAGE);
              }}
              placeholder="Search items…"
              aria-label="Search items"
              className="rounded-full pl-10"
            />
          </div>
          <div role="tablist" aria-label="Show" className="flex gap-2">
            {filters.map((f) => {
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
                    "inline-flex h-10 items-center gap-2 rounded-full px-4 text-sm font-semibold outline-none transition-colors focus-visible:ring-4 focus-visible:ring-ring",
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
        </div>
      )}

      {/* Items */}
      {storeItems.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-14 text-center shadow-soft">
          <span className={cn("grid size-16 place-items-center rounded-2xl", tone.tile, tone.ink)}>
            <PlaceIcon place={place} className="size-8" />
          </span>
          <p className="font-semibold text-foreground">No items in {place.name} yet</p>
          {canAdd && (
            <Button className={cn("mt-1 text-white", tone.bold)} onClick={openNew}>
              <PlusIcon />
              New item
            </Button>
          )}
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
                tone={toneFor(item.id)}
                qty={qtyAt(item, id)}
                onAdd={canAdd ? () => setAdding(item) : undefined}
                onChange={
                  canChange
                    ? () => setAdjust({ item, mode: "set", value: String(qtyAt(item, id)), unit: "base" })
                    : undefined
                }
                onEdit={canChange ? () => setEditing(item) : undefined}
                onDelete={canDelete ? () => removeItem(item) : undefined}
              />
            ))}
          </div>
          {visible.length > shown && (
            <div className="flex justify-center">
              <Button variant="outline" onClick={() => setShown((n) => n + PAGE)}>
                Show more ({visible.length - shown} left)
              </Button>
            </div>
          )}
        </>
      )}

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
      {canChange && (
        <>
          <EditItemDialog key={`edit-${editing?.id ?? ""}`} item={editing} onClose={() => setEditing(null)} onSaved={reload} />
          <AdjustStockDialog
            adjust={adjust}
            placeName={place.name}
            current={adjust ? qtyAt(adjust.item, id) : 0}
            onChange={setAdjust}
            onClose={() => setAdjust(null)}
            onSave={saveAdjust}
          />
        </>
      )}
    </div>
  );
}
