"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowLeftRightIcon,
  BoxesIcon,
  PencilIcon,
  PlusIcon,
  UploadIcon,
  WarehouseIcon,
} from "@/components/icons";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DataTable, type Column } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Inventory, StockLocations } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import {
  adjustBody,
  countLowOverall,
  isLow,
  isTrackedAt,
  placeStats,
  qtyAt,
  withUnits,
  type StockItem,
  type StockPlace,
} from "@/lib/inventory/stock";
import { LocationCard, LocationIcon } from "@/components/inventory/LocationCard";
import { ItemUnitFields } from "@/components/inventory/ItemUnitFields";
import { AdjustStockDialog, type AdjustState } from "@/components/inventory/AdjustStockDialog";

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
};

export default function InventoryPage() {
  const [items, setItems] = useState<StockItem[]>([]);
  const [places, setPlaces] = useState<StockPlace[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [onlyInStock, setOnlyInStock] = useState(false);

  // dialogs
  const [adjust, setAdjust] = useState<AdjustState | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [edit, setEdit] = useState<EditState | null>(null);

  async function reload() {
    setLoading(true);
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

  const placeItems = useMemo(() => {
    if (!selected) return [];
    return items.filter(
      (item) => isTrackedAt(item, selected) && !(onlyInStock && qtyAt(item, selected.id) <= 0),
    );
  }, [items, selected, onlyInStock]);

  // ── actions ──
  async function submitAdjust() {
    if (!adjust || !selected) return;
    const result = adjustBody(selected.id, {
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

  async function submitCreate() {
    if (!selected) return;
    if (!form.name.trim()) {
      toast.error("Enter a name.");
      return;
    }
    try {
      await Inventory.create({
        name: form.name.trim(),
        unit: form.unit,
        base_unit: form.base_unit,
        pieces_per_unit: Math.max(1, Number(form.pieces_per_unit) || 1),
        min_quantity: Number(form.min_quantity) || 0,
        stock_by_location: [{ location_id: selected.id, quantity: Number(form.quantity) || 0 }],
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

  // ── item table (for the picked place) ──
  const columns: Column<StockItem>[] = [
    { key: "name", label: "Item", render: (r) => <span className="font-medium">{r.name}</span> },
    { key: "unit", label: "Unit", className: "text-muted-foreground" },
    {
      key: "quantity",
      label: "In stock in this place",
      sortable: true,
      sortValue: (r) => (selected ? qtyAt(r, selected.id) : 0),
      render: (r) => {
        const qty = selected ? qtyAt(r, selected.id) : 0;
        const low = isLow(qty, r.min_quantity);
        return (
          <span className={low ? "font-semibold text-warning" : ""}>
            {qty} {r.base_unit ?? ""}
            {low && (
              <Badge variant="warning" className="ml-2">
                Low
              </Badge>
            )}
          </span>
        );
      },
    },
    {
      key: "min_quantity",
      label: "Warn below",
      sortable: true,
      sortValue: (r) => r.min_quantity ?? 0,
      render: (r) => r.min_quantity ?? 0,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Stock"
        description="What this branch has in each stock place."
        action={
          <div className="flex items-center gap-2">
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
          </div>
        }
      />

      {selected === null ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard title="Total items" value={items.length} icon={<BoxesIcon className="size-5" />} />
            <StatCard
              title="Stock places"
              value={places.length}
              icon={<WarehouseIcon className="size-5" />}
              variant="info"
            />
            <StatCard
              title="Running low"
              value={totalLowStock}
              subtitle="below the warning level"
              icon={<AlertTriangleIcon className="size-5" />}
              variant={totalLowStock > 0 ? "warning" : "success"}
            />
          </div>

          <div>
            <h3 className="text-lg font-semibold">Pick a stock place</h3>
            <p className="text-sm text-muted-foreground">Tap a place to see its items and change how much is there.</p>
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : places.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No stock places yet.{" "}
                <Link href="/dashboard/inventory/locations" className="text-primary underline-offset-4 hover:underline">
                  Add one
                </Link>{" "}
                to start counting stock.
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {places.map((place) => (
                <LocationCard
                  key={place.id}
                  place={place}
                  stats={stats[place.id] ?? { inStock: 0, lowStock: 0, totalItems: 0 }}
                  onClick={() => setSelectedId(place.id)}
                />
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-muted/40 p-4">
            <div className="flex items-center gap-3">
              <Button variant="outline" size="sm" onClick={() => setSelectedId(null)}>
                <ArrowLeftIcon />
                Back to stock places
              </Button>
              <div className="hidden h-5 w-px bg-border sm:block" />
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg border bg-background p-2">
                  <LocationIcon place={selected} />
                </div>
                <div>
                  <h3 className="text-base font-semibold">{selected.name}</h3>
                  <p className="text-xs text-muted-foreground">Items kept in this place.</p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-2 text-xs font-semibold hover:bg-muted/50">
                <input
                  type="checkbox"
                  checked={onlyInStock}
                  onChange={(e) => setOnlyInStock(e.target.checked)}
                  className="size-3.5 rounded border-border"
                />
                <span>Only in stock</span>
              </label>
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <PlusIcon />
                New item
              </Button>
            </div>
          </div>

          <DataTable<StockItem>
            columns={columns}
            rows={placeItems}
            loading={loading}
            searchKeys={["name"]}
            searchPlaceholder="Search items…"
            emptyMessage={onlyInStock ? "Nothing is in stock in this place right now." : "No items in this place yet."}
            rowActions={(row) => (
              <div className="flex justify-end gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setAdjust({ item: row, mode: "set", value: String(qtyAt(row, selected.id)), unit: "base" })
                  }>
                  Change
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setEdit({
                      id: row.id,
                      name: row.name,
                      unit: row.unit,
                      base_unit: row.base_unit,
                      pieces_per_unit: String(row.pieces_per_unit ?? 1),
                      min_quantity: String(row.min_quantity ?? 0),
                    })
                  }>
                  <PencilIcon className="size-3.5" />
                  Edit
                </Button>
                <Button variant="ghost" size="sm" className="text-destructive" onClick={() => removeItem(row)}>
                  Delete
                </Button>
              </div>
            )}
          />
        </>
      )}

      <AdjustStockDialog
        adjust={adjust}
        placeName={selected?.name}
        current={adjust && selected ? qtyAt(adjust.item, selected.id) : 0}
        onChange={setAdjust}
        onClose={() => setAdjust(null)}
        onSave={submitAdjust}
      />

      {/* New item, with its starting amount at this place */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New item — {selected?.name}</DialogTitle>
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
