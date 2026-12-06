"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AlertTriangleIcon,
  ArrowLeftRightIcon,
  BoxesIcon,
  CheckCircle2Icon,
  PlusIcon,
  SearchIcon,
  UploadIcon,
  WarehouseIcon,
  XCircleIcon,
} from "@/components/icons";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/page-header";
import { Inventory, StockLocations } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import {
  adjustBody,
  countLowOverall,
  isTrackedAt,
  placeStats,
  qtyAt,
  withUnits,
  type StockItem,
  type StockPlace,
} from "@/lib/inventory/stock";
import { ItemUnitFields } from "@/components/inventory/ItemUnitFields";
import { AdjustStockDialog, type AdjustState } from "@/components/inventory/AdjustStockDialog";
import { tones, type Tone } from "@/components/layout/sidebar/nav-data";
import { ItemCard, StoreStat } from "@/components/store/store-cards";
import { placeTones, toneFor } from "@/components/store/store-theme";

type EditState = {
  id: string;
  name: string;
  unit: string;
  base_unit: string;
  pieces_per_unit: string;
  min_quantity: string;
};

const EMPTY_FORM = {
  name: "",
  unit: "box",
  base_unit: "piece",
  pieces_per_unit: "1",
  min_quantity: "0",
  quantity: "0",
  location_id: "",
};

const PAGE = 48;

const selectClass =
  "h-10 w-full rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring";

/** Total of an item in every place it is counted in. */
const totalQty = (item: StockItem) =>
  (item.stock_by_location ?? []).reduce((s, x) => s + Number(x.quantity || 0), 0);

// Reading ?place= needs a Suspense boundary around the page.
export default function InventoryPage() {
  return (
    <Suspense>
      <InventoryView />
    </Suspense>
  );
}

function InventoryView() {
  const [items, setItems] = useState<StockItem[]>([]);
  const [places, setPlaces] = useState<StockPlace[]>([]);
  const [loading, setLoading] = useState(true);
  // null = all places together. "See items" on a store location opens this page on that place.
  const [selectedId, setSelectedId] = useState<string | null>(useSearchParams().get("place"));
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [search, setSearch] = useState("");
  const [shown, setShown] = useState(PAGE);

  // dialogs
  const [adjust, setAdjust] = useState<AdjustState | null>(null);
  const [adjustPlace, setAdjustPlace] = useState<StockPlace | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [edit, setEdit] = useState<EditState | null>(null);

  // The page starts as "loading"; later reloads keep the cards on screen.
  async function reload() {
    try {
      const [its, locs] = await Promise.all([Inventory.list(), StockLocations.list()]);
      setItems(its);
      setPlaces(locs);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    reload();
  }, []);

  const selected = useMemo(() => places.find((l) => l.id === selectedId) ?? null, [places, selectedId]);
  const stats = useMemo(() => placeStats(places, items), [places, items]);
  const totalLowStock = useMemo(() => countLowOverall(items), [items]);
  const placeTone = useMemo(() => placeTones(places), [places]);

  // What the big number on a card shows: this place, or every place together.
  const shownQty = (item: StockItem) => (selected ? qtyAt(item, selected.id) : totalQty(item));

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (selected && !isTrackedAt(item, selected)) return false;
      if (q && !item.name.toLowerCase().includes(q)) return false;
      if (onlyInStock && (selected ? qtyAt(item, selected.id) : totalQty(item)) <= 0) return false;
      return true;
    });
  }, [items, selected, onlyInStock, search]);

  const counts = useMemo(() => {
    if (selected) return stats[selected.id] ?? { inStock: 0, lowStock: 0, totalItems: 0 };
    return { totalItems: items.length, inStock: items.filter((i) => totalQty(i) > 0).length, lowStock: totalLowStock };
  }, [selected, stats, items, totalLowStock]);

  function pickPlace(id: string | null) {
    setSelectedId(id);
    setShown(PAGE);
  }

  // ── actions ──
  function openAdjust(item: StockItem, place: StockPlace) {
    setAdjustPlace(place);
    setAdjust({ item, mode: "set", value: String(qtyAt(item, place.id)), unit: "base" });
  }

  async function submitAdjust() {
    if (!adjust || !adjustPlace) return;
    const result = adjustBody(adjustPlace.id, {
      mode: adjust.mode,
      value: adjust.value,
      unit: adjust.unit,
      piecesPerUnit: adjust.item.pieces_per_unit,
    });
    if (!result.ok) {
      toast.error(result.error);
      return;
    }
    try {
      await Inventory.setQuantity(adjust.item.id, result.body);
      toast.success("Stock saved");
      setAdjust(null);
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  function openCreate() {
    const start = selected ?? places.find((p) => p.is_default) ?? places[0];
    setForm({ ...EMPTY_FORM, location_id: start?.id ?? "" });
    setCreateOpen(true);
  }

  async function submitCreate() {
    if (!form.name.trim()) {
      toast.error("Enter a name.");
      return;
    }
    if (!form.location_id) {
      toast.error("Pick a stock place.");
      return;
    }
    try {
      await Inventory.create({
        name: form.name.trim(),
        unit: form.unit,
        base_unit: form.base_unit,
        pieces_per_unit: Math.max(1, Number(form.pieces_per_unit) || 1),
        min_quantity: Number(form.min_quantity) || 0,
        stock_by_location: [{ location_id: form.location_id, quantity: Number(form.quantity) || 0 }],
      });
      toast.success("Item added");
      setCreateOpen(false);
      setForm(EMPTY_FORM);
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  async function submitEdit() {
    if (!edit) return;
    if (!edit.name.trim()) {
      toast.error("Enter a name.");
      return;
    }
    try {
      await Inventory.update(edit.id, {
        name: edit.name.trim(),
        unit: edit.unit,
        base_unit: edit.base_unit,
        pieces_per_unit: Math.max(1, Number(edit.pieces_per_unit) || 1),
        min_quantity: Number(edit.min_quantity) || 0,
      });
      toast.success("Item saved");
      setEdit(null);
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  async function removeItem(item: StockItem) {
    if (!window.confirm(`Delete "${item.name}"?`)) return;
    try {
      await Inventory.remove(item.id);
      toast.success("Item deleted");
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  const startEdit = (row: StockItem) =>
    setEdit({
      id: row.id,
      name: row.name,
      unit: row.unit,
      base_unit: row.base_unit,
      pieces_per_unit: String(row.pieces_per_unit ?? 1),
      min_quantity: String(row.min_quantity ?? 0),
    });

  const chip = (active: boolean, tone: Tone) =>
    cn(
      "inline-flex h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold whitespace-nowrap outline-none",
      "transition-[background-color,color,filter] duration-200 focus-visible:ring-4 focus-visible:ring-ring",
      active ? cn(tone.bold, "text-white shadow-soft") : cn(tone.tile, tone.ink, "hover:brightness-95"),
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description={
          selected ? `Items kept in ${selected.name}.` : "Every item in this branch and how much is in each place."
        }
        action={
          <>
            <Button variant="outline" asChild>
              <Link href="/dashboard/inventory/bulk-import">
                <UploadIcon />
                Add many
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link href="/dashboard/inventory/transfers">
                <ArrowLeftRightIcon />
                Move stock
              </Link>
            </Button>
            <Button onClick={openCreate} disabled={places.length === 0}>
              <PlusIcon />
              New item
            </Button>
          </>
        }
      />

      {/* numbers for what is picked */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StoreStat label={selected ? "Items in this place" : "Total items"} value={counts.totalItems} icon={BoxesIcon} tone={tones.peach} />
        <StoreStat label="In stock" value={counts.inStock} icon={CheckCircle2Icon} tone={tones.mint} />
        <StoreStat label="Running low" value={counts.lowStock} icon={AlertTriangleIcon} tone={tones.sun} />
        {selected ? (
          <StoreStat
            label="Empty"
            value={Math.max(0, counts.totalItems - counts.inStock)}
            icon={XCircleIcon}
            tone={tones.rose}
          />
        ) : (
          <StoreStat label="Stock places" value={places.length} icon={WarehouseIcon} tone={tones.sea} />
        )}
      </div>

      {/* place picker */}
      <div className="space-y-2">
        <p className="text-sm font-medium text-muted-foreground">Show items in</p>
        <div role="tablist" aria-label="Stock place" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
          <button type="button" role="tab" aria-selected={!selected} className={chip(!selected, tones.sky)} onClick={() => pickPlace(null)}>
            All places
            <span className={cn("rounded-full px-2 py-0.5 text-xs", !selected ? "bg-white/25" : "bg-white")}>
              {items.length}
            </span>
          </button>
          {places.map((p) => {
            const active = selected?.id === p.id;
            const s = stats[p.id];
            return (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={chip(active, placeTone[p.id])}
                onClick={() => pickPlace(p.id)}>
                {p.name}
                {p.is_default && <span className="text-xs font-medium opacity-80">(main)</span>}
                <span className={cn("rounded-full px-2 py-0.5 text-xs", active ? "bg-white/25" : "bg-white")}>
                  {s?.totalItems ?? 0}
                </span>
                {!!s?.lowStock && (
                  <span
                    title={`${s.lowStock} running low`}
                    className={cn("size-2 rounded-full", active ? "bg-white" : "bg-[#e09a10]")}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* search + filter */}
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
        <label className="flex h-10 cursor-pointer items-center gap-2 rounded-full bg-card px-4 text-sm font-semibold shadow-soft">
          <input
            type="checkbox"
            checked={onlyInStock}
            onChange={(e) => setOnlyInStock(e.target.checked)}
            className="size-4 accent-[#17855c]"
          />
          <span>Only in stock</span>
        </label>
        {!selected && places.length > 1 && (
          <p className="text-xs text-muted-foreground">Tap a place on a card to change how much is there.</p>
        )}
      </div>

      {/* items */}
      {loading && items.length === 0 ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[...Array(6)].map((_, i) => (
            <Skeleton key={i} className="h-64 rounded-card" />
          ))}
        </div>
      ) : places.length === 0 ? (
        <div className="rounded-card bg-card px-6 py-12 text-center shadow-soft">
          <p className="text-sm text-muted-foreground">
            No stock places yet.{" "}
            <Link href="/dashboard/inventory/locations" className="font-semibold text-primary underline-offset-4 hover:underline">
              Add one
            </Link>{" "}
            to start counting stock.
          </p>
        </div>
      ) : visible.length === 0 ? (
        <div className="rounded-card bg-card px-6 py-12 text-center text-sm text-muted-foreground shadow-soft">
          {search
            ? "No items match your search."
            : onlyInStock
              ? "Nothing is in stock here right now."
              : "No items in this place yet."}
        </div>
      ) : (
        <>
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {visible.slice(0, shown).map((item) => (
              <ItemCard
                key={item.id}
                item={item}
                tone={toneFor(item.id)}
                qty={shownQty(item)}
                places={
                  selected
                    ? undefined
                    : places
                        .filter((p) => isTrackedAt(item, p))
                        .map((p) => ({ place: p, tone: placeTone[p.id], qty: qtyAt(item, p.id) }))
                }
                onChange={selected ? () => openAdjust(item, selected) : undefined}
                onChangeAt={(p) => openAdjust(item, p)}
                onEdit={() => startEdit(item)}
                onDelete={() => removeItem(item)}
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

      <AdjustStockDialog
        adjust={adjust}
        placeName={adjustPlace?.name}
        current={adjust && adjustPlace ? qtyAt(adjust.item, adjustPlace.id) : 0}
        onChange={setAdjust}
        onClose={() => setAdjust(null)}
        onSave={submitAdjust}
      />

      {/* New item, with its starting amount at one place */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New item</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </div>
            <ItemUnitFields
              value={form}
              onUnitsChange={(patch) => setForm((f) => withUnits(f, patch))}
              onPiecesChange={(v) => setForm({ ...form, pieces_per_unit: v })}
            />
            <div className="space-y-2">
              <Label htmlFor="new-item-place">Stock place</Label>
              <select
                id="new-item-place"
                value={form.location_id}
                onChange={(e) => setForm({ ...form, location_id: e.target.value })}
                className={selectClass}>
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Warn me when below ({form.base_unit})</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.min_quantity}
                  onChange={(e) => setForm({ ...form, min_quantity: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Starting amount ({form.base_unit})</Label>
                <Input
                  type="number"
                  min={0}
                  value={form.quantity}
                  onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submitCreate}>Add item</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit item */}
      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit item</DialogTitle>
          </DialogHeader>
          {edit && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Name</Label>
                <Input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
              </div>
              <ItemUnitFields
                value={edit}
                onUnitsChange={(patch) => setEdit((e) => (e ? withUnits(e, patch) : e))}
                onPiecesChange={(v) => setEdit({ ...edit, pieces_per_unit: v })}
              />
              <div className="space-y-2">
                <Label>Warn me when below ({edit.base_unit})</Label>
                <Input
                  type="number"
                  min={0}
                  value={edit.min_quantity}
                  onChange={(e) => setEdit({ ...edit, min_quantity: e.target.value })}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEdit(null)}>
              Cancel
            </Button>
            <Button onClick={submitEdit}>Save changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
