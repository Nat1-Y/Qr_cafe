"use client";

import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowLeftRightIcon,
  BoxesIcon,
  CheckCircle2Icon,
  ChefHatIcon,
  ChevronRightIcon,
  CoffeeIcon,
  MapPinIcon,
  MinusIcon,
  PackageIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  UploadIcon,
  WarehouseIcon,
} from "@/components/icons";
import Link from "next/link";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DataTable, type Column } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { StatCard } from "@/components/stat-card";
import { Inventory, StockLocations } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { humanize } from "@/lib/format";

type StockEntry = {
  location_id: string;
  location_name?: string;
  quantity: number;
  min_quantity?: number;
};

type Item = {
  id: string;
  name: string;
  unit: string;
  base_unit: string;
  pieces_per_unit?: number;
  min_quantity: number;
  stock_by_location?: StockEntry[];
};

type AdjustState = {
  item: Item;
  mode: "set" | "delta";
  value: string;
  unit: "base" | "purchase";
};

type EditState = {
  id: string;
  name: string;
  unit: string;
  base_unit: string;
  pieces_per_unit: string;
  min_quantity: string;
};

type Loc = {
  id: string;
  name: string;
  slug: string;
  location_type: string;
  is_default: boolean;
};

type LocStats = { inStock: number; lowStock: number; totalItems: number };

// ── helpers ──────────────────────────────────────────────────────────────

const hasEntries = (item: Item) => (item.stock_by_location?.length ?? 0) > 0;

/** Quantity of an item held at a specific location. */
const qtyAt = (item: Item, locId: string) =>
  Number(item.stock_by_location?.find((s) => s.location_id === locId)?.quantity ?? 0);

/**
 * An item is "tracked" at a location when it has a stock row there, or when it
 * has no stock rows at all and this is the default location (mirrors the desktop
 * admin so untracked items surface in the main store).
 */
const isTrackedAt = (item: Item, loc: Loc) =>
  hasEntries(item)
    ? item.stock_by_location!.some((s) => s.location_id === loc.id)
    : loc.is_default;

const locationIcon = (loc: Pick<Loc, "name" | "slug">) => {
  const term = `${loc.name} ${loc.slug}`.toLowerCase();
  if (/store|warehouse|storage|main/.test(term))
    return <WarehouseIcon className="size-5 text-primary" />;
  if (/barista|bar|coffee|cafe/.test(term))
    return <CoffeeIcon className="size-5 text-warning" />;
  if (/kitchen|chef|food/.test(term))
    return <ChefHatIcon className="size-5 text-success" />;
  return <MapPinIcon className="size-5 text-info" />;
};

// ── measurement units ──────────────────────────────────────────────────────
// Common units grouped by dimension. Units that share a physical dimension
// (weight/volume) carry a `factor` so the conversion between any two of them
// can be derived automatically. Container-style count units (box, carton…)
// have no fixed size, so the user supplies the ratio themselves.

type UnitDef = {
  value: string;
  label: string;
  dim?: "weight" | "volume";
  factor?: number;
};

const UNIT_GROUPS: { group: string; units: UnitDef[] }[] = [
  {
    group: "Count",
    units: [
      { value: "piece", label: "Piece" },
      { value: "dozen", label: "Dozen (12 pieces)" },
      { value: "pack", label: "Pack" },
      { value: "box", label: "Box" },
      { value: "carton", label: "Carton" },
      { value: "case", label: "Case" },
      { value: "crate", label: "Crate" },
      { value: "bag", label: "Bag" },
      { value: "sack", label: "Sack" },
      { value: "bottle", label: "Bottle" },
      { value: "can", label: "Can" },
      { value: "sachet", label: "Sachet" },
      { value: "roll", label: "Roll" },
    ],
  },
  {
    group: "Weight",
    units: [
      { value: "g", label: "Gram (g)", dim: "weight", factor: 1 },
      { value: "kg", label: "Kilogram (kg)", dim: "weight", factor: 1000 },
      { value: "oz", label: "Ounce (oz)", dim: "weight", factor: 28.3495 },
      { value: "lb", label: "Pound (lb)", dim: "weight", factor: 453.592 },
    ],
  },
  {
    group: "Volume",
    units: [
      { value: "ml", label: "Millilitre (ml)", dim: "volume", factor: 1 },
      { value: "l", label: "Litre (L)", dim: "volume", factor: 1000 },
      { value: "gal", label: "Gallon", dim: "volume", factor: 3785.41 },
    ],
  },
];

const UNIT_DEFS: Record<string, UnitDef> = Object.fromEntries(
  UNIT_GROUPS.flatMap((g) => g.units).map((u) => [u.value, u]),
);

// Count units with a known number of pieces.
const COUNT_FACTORS: Record<string, number> = { piece: 1, dozen: 12 };

/** Best-guess number of `base` units in one `purchase` unit, or null if unknown. */
function suggestPiecesPerUnit(purchase: string, base: string): number | null {
  if (!purchase || !base) return null;
  if (purchase === base) return 1;
  const p = UNIT_DEFS[purchase];
  const b = UNIT_DEFS[base];
  // Same physical dimension → ratio of their factors (e.g. kg→g = 1000).
  if (p?.dim && b?.dim && p.dim === b.dim && p.factor && b.factor) {
    return p.factor / b.factor;
  }
  // Count units with a fixed piece size (e.g. dozen→piece = 12).
  const pc = COUNT_FACTORS[purchase];
  const bc = COUNT_FACTORS[base];
  if (pc && bc) return pc / bc;
  return null;
}

/**
 * Dropdown of common measurement units with a "Custom…" escape hatch for
 * anything not in the list. Keeps existing custom values editable when reopened.
 */
function UnitSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (v: string) => void;
}) {
  const [customMode, setCustomMode] = useState(value !== "" && !(value in UNIT_DEFS));

  if (customMode) {
    return (
      <div className="flex gap-2">
        <Input
          value={value}
          placeholder="Other unit"
          onChange={(e) => onChange(e.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => {
            setCustomMode(false);
            onChange("piece");
          }}>
          List
        </Button>
      </div>
    );
  }

  return (
    <select
      value={value}
      onChange={(e) => {
        if (e.target.value === "__custom__") {
          setCustomMode(true);
          onChange("");
        } else {
          onChange(e.target.value);
        }
      }}
      className="h-10 rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50 w-full">
      {UNIT_GROUPS.map((g) => (
        <optgroup key={g.group} label={g.group}>
          {g.units.map((u) => (
            <option key={u.value} value={u.value}>
              {u.label}
            </option>
          ))}
        </optgroup>
      ))}
      <option value="__custom__">Other…</option>
    </select>
  );
}

// ── location card ────────────────────────────────────────────────────────

function LocationCard({
  loc,
  stats,
  onClick,
}: {
  loc: Loc;
  stats: LocStats;
  onClick: () => void;
}) {
  return (
    <Card
      onClick={onClick}
      className={`group cursor-pointer transition-all hover:ring-primary/40 ${
        loc.is_default ? "ring-primary/25" : ""
      }`}>
      <CardHeader className="border-b [.border-b]:pb-3">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="text-muted-foreground">
              {locationIcon(loc)}
            </div>
            <div>
              <CardTitle className="transition-colors group-hover:text-primary">
                {loc.name}
              </CardTitle>
              <span className="text-xs font-semibold text-muted-foreground">
                {humanize(loc.location_type)}
              </span>
            </div>
          </div>
          {loc.is_default && (
            <Badge variant="success">
              Main
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-md border bg-background p-2 text-center">
            <span className="block text-xs font-medium text-muted-foreground">
              In stock
            </span>
            <span className="text-lg font-semibold">{stats.inStock}</span>
          </div>
          <div className="rounded-md border bg-background p-2 text-center">
            <span className="block text-xs font-medium text-muted-foreground">
              Items counted
            </span>
            <span className="text-lg font-semibold">{stats.totalItems}</span>
          </div>
        </div>

        {stats.lowStock > 0 ? (
          <div className="flex items-center gap-2 rounded-md bg-warning/10 p-2 text-xs font-medium text-warning">
            <AlertTriangleIcon className="size-4 shrink-0" />
            <span>{stats.lowStock} item(s) running low</span>
          </div>
        ) : (
          <div className="flex items-center gap-2 rounded-md bg-success/10 p-2 text-xs font-medium text-success">
            <CheckCircle2Icon className="size-4 shrink-0" />
            <span>All items have enough stock</span>
          </div>
        )}

        <div className="flex items-center justify-end pt-1 text-xs font-semibold text-primary transition-transform group-hover:translate-x-1">
          <span>See stock</span>
          <ChevronRightIcon className="ml-1 size-3.5" />
        </div>
      </CardContent>
    </Card>
  );
}

// ── page ─────────────────────────────────────────────────────────────────

export default function InventoryPage() {
  const [items, setItems] = useState<Item[]>([]);
  const [locations, setLocations] = useState<Loc[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedLocId, setSelectedLocId] = useState<string | null>(null);
  const [onlyInStock, setOnlyInStock] = useState(false);

  // dialogs
  const [adjust, setAdjust] = useState<AdjustState | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    name: "",
    unit: "box",
    base_unit: "piece",
    pieces_per_unit: "1",
    min_quantity: "0",
    quantity: "0",
  });
  const [edit, setEdit] = useState<EditState | null>(null);

  // Apply a unit change and, when the pairing is known, auto-fill the ratio.
  function setUnits(patch: { unit?: string; base_unit?: string }) {
    setForm((f) => {
      const merged = { ...f, ...patch };
      const suggested = suggestPiecesPerUnit(merged.unit, merged.base_unit);
      if (suggested != null) merged.pieces_per_unit = String(suggested);
      return merged;
    });
  }

  function openEdit(item: Item) {
    setEdit({
      id: item.id,
      name: item.name,
      unit: item.unit,
      base_unit: item.base_unit,
      pieces_per_unit: String(item.pieces_per_unit ?? 1),
      min_quantity: String(item.min_quantity ?? 0),
    });
  }

  // Apply a unit change in the edit dialog, auto-filling the ratio when known.
  function setEditUnits(patch: { unit?: string; base_unit?: string }) {
    setEdit((e) => {
      if (!e) return e;
      const merged = { ...e, ...patch };
      const suggested = suggestPiecesPerUnit(merged.unit, merged.base_unit);
      if (suggested != null) merged.pieces_per_unit = String(suggested);
      return merged;
    });
  }

  async function reload() {
    setLoading(true);
    try {
      const [its, locs] = await Promise.all([Inventory.list(), StockLocations.list()]);
      setItems(its);
      setLocations(locs);
    } catch (e: any) {
      toast.error(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    reload();
  }, []);

  const selectedLoc = useMemo(
    () => locations.find((l) => l.id === selectedLocId) ?? null,
    [locations, selectedLocId],
  );

  const locationStats = useMemo(() => {
    const stats: Record<string, LocStats> = {};
    for (const loc of locations) {
      let inStock = 0;
      let lowStock = 0;
      let totalItems = 0;
      for (const item of items) {
        if (!isTrackedAt(item, loc)) continue;
        totalItems++;
        const qty = qtyAt(item, loc.id);
        if (qty > 0) inStock++;
        const min = Number(item.min_quantity || 0);
        if (min > 0 && qty < min) lowStock++;
      }
      stats[loc.id] = { inStock, lowStock, totalItems };
    }
    return stats;
  }, [locations, items]);

  const totalItems = items.length;
  const totalLowStock = useMemo(
    () =>
      items.filter((i) => {
        const min = Number(i.min_quantity || 0);
        if (min <= 0) return false;
        const total = (i.stock_by_location ?? []).reduce(
          (s, x) => s + Number(x.quantity || 0),
          0,
        );
        return total < min;
      }).length,
    [items],
  );

  const locationItems = useMemo(() => {
    if (!selectedLoc) return [];
    return items.filter((item) => {
      if (!isTrackedAt(item, selectedLoc)) return false;
      if (onlyInStock && qtyAt(item, selectedLoc.id) <= 0) return false;
      return true;
    });
  }, [items, selectedLoc, onlyInStock]);

  // ── actions ──
  async function submitAdjust() {
    if (!adjust || !selectedLoc) return;
    const piecesPerUnit = Math.max(1, Number(adjust.item.pieces_per_unit || 1));
    const entered = Number(adjust.value);
    if (Number.isNaN(entered)) {
      toast.error("Enter an amount.");
      return;
    }
    // Always send base units to the API; convert from purchase units when needed.
    const baseValue = adjust.unit === "purchase" ? entered * piecesPerUnit : entered;
    const body: { location_id: string; quantity?: number; delta?: number } = {
      location_id: selectedLoc.id,
    };
    if (adjust.mode === "delta") {
      if (baseValue === 0) {
        toast.error("Enter an amount to add or take away.");
        return;
      }
      body.delta = baseValue;
    } else {
      if (baseValue < 0) {
        toast.error("The amount can't be below zero.");
        return;
      }
      body.quantity = baseValue;
    }
    try {
      await Inventory.setQuantity(adjust.item.id, body);
      toast.success("Stock saved");
      setAdjust(null);
      await reload();
    } catch (e: any) {
      toast.error(friendlyError(e));
    }
  }

  async function submitCreate() {
    if (!selectedLoc) return;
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
        stock_by_location: [
          { location_id: selectedLoc.id, quantity: Number(form.quantity) || 0 },
        ],
      });
      toast.success("Item added");
      setCreateOpen(false);
      setForm({
        name: "",
        unit: "box",
        base_unit: "piece",
        pieces_per_unit: "1",
        min_quantity: "0",
        quantity: "0",
      });
      await reload();
    } catch (e: any) {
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
    } catch (e: any) {
      toast.error(friendlyError(e));
    }
  }

  async function removeItem(item: Item) {
    if (!window.confirm(`Delete "${item.name}"?`)) return;
    try {
      await Inventory.remove(item.id);
      toast.success("Item deleted");
      await reload();
    } catch (e: any) {
      toast.error(friendlyError(e));
    }
  }

  // ── item table columns (scoped to selected location) ──
  const columns: Column<Item>[] = [
    {
      key: "name",
      label: "Item",
      render: (r) => <span className="font-medium">{r.name}</span>,
    },
    { key: "unit", label: "Unit", className: "text-muted-foreground" },
    {
      key: "quantity",
      label: "In stock in this place",
      sortable: true,
      sortValue: (r) => (selectedLoc ? qtyAt(r, selectedLoc.id) : 0),
      render: (r) => {
        const qty = selectedLoc ? qtyAt(r, selectedLoc.id) : 0;
        const min = Number(r.min_quantity || 0);
        const low = min > 0 && qty < min;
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

  // ── derived values for the adjust dialog ──
  const adjPieces = Math.max(1, Number(adjust?.item.pieces_per_unit || 1));
  const adjCurrent = adjust && selectedLoc ? qtyAt(adjust.item, selectedLoc.id) : 0;
  const adjEntered = Number(adjust?.value || 0) || 0;
  const adjBase = adjust?.unit === "purchase" ? adjEntered * adjPieces : adjEntered;
  const adjBaseUnit = adjust?.item.base_unit || "pieces";
  const adjPurchaseUnit = adjust?.item.unit || "box";

  // ── render ──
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

      {selectedLoc === null ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              title="Total items"
              value={totalItems}
              icon={<BoxesIcon className="size-5" />}
            />
            <StatCard
              title="Stock places"
              value={locations.length}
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
            <p className="text-sm text-muted-foreground">
              Tap a place to see its items and change how much is there.
            </p>
          </div>

          {loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : locations.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No stock places yet.{" "}
                <Link
                  href="/dashboard/inventory/locations"
                  className="text-primary underline-offset-4 hover:underline">
                  Add one
                </Link>{" "}
                to start counting stock.
              </CardContent>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
              {locations.map((loc) => (
                <LocationCard
                  key={loc.id}
                  loc={loc}
                  stats={locationStats[loc.id] ?? { inStock: 0, lowStock: 0, totalItems: 0 }}
                  onClick={() => setSelectedLocId(loc.id)}
                />
              ))}
            </div>
          )}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-muted/40 p-4">
            <div className="flex items-center gap-3">
              <Button variant="outline" size="sm" onClick={() => setSelectedLocId(null)}>
                <ArrowLeftIcon />
                Back to stock places
              </Button>
              <div className="hidden h-5 w-px bg-border sm:block" />
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg border bg-background p-2">
                  {locationIcon(selectedLoc)}
                </div>
                <div>
                  <h3 className="text-base font-semibold">{selectedLoc.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    Items kept in this place.
                  </p>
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

          <DataTable<Item>
            columns={columns}
            rows={locationItems}
            loading={loading}
            searchKeys={["name"]}
            searchPlaceholder="Search items…"
            emptyMessage={
              onlyInStock
                ? "Nothing is in stock in this place right now."
                : "No items in this place yet."
            }
            rowActions={(row) => (
              <div className="flex justify-end gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setAdjust({
                      item: row,
                      mode: "set",
                      value: String(qtyAt(row, selectedLoc.id)),
                      unit: "base",
                    })
                  }>
                  Change
                </Button>
                <Button variant="ghost" size="sm" onClick={() => openEdit(row)}>
                  <PencilIcon className="size-3.5" />
                  Edit
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  onClick={() => removeItem(row)}>
                  Delete
                </Button>
              </div>
            )}
          />
        </>
      )}

      {/* Adjust quantity dialog (per location) */}
      <Dialog open={adjust !== null} onOpenChange={(o) => !o && setAdjust(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change stock amount</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-lg bg-muted/50 p-3 text-sm">
              <p>
                <span className="text-muted-foreground">Item:</span>{" "}
                <span className="font-semibold">{adjust?.item.name}</span>
              </p>
              <p className="mt-1 flex items-center gap-1.5">
                <PackageIcon className="size-4 text-muted-foreground" />
                <span className="text-muted-foreground">{selectedLoc?.name} —</span>{" "}
                <span className="font-semibold">
                  {adjCurrent} {adjBaseUnit}
                </span>{" "}
                <span className="text-muted-foreground">in stock</span>
              </p>
            </div>

            <div className="space-y-2">
              <Label>What do you want to do?</Label>
              <div className="grid grid-cols-2 gap-3">
                {([
                  {
                    value: "set" as const,
                    icon: RefreshCwIcon,
                    title: "Set the exact amount",
                    description: "Type how much you have now",
                  },
                  {
                    value: "delta" as const,
                    icon: PlusIcon,
                    title: "Add or take away",
                    description: "Add more, or take some away",
                  },
                ]).map((opt) => {
                  const Icon = opt.icon;
                  const active = adjust?.mode === opt.value;
                  return (
                    <button
                      type="button"
                      key={opt.value}
                      onClick={() =>
                        setAdjust((a) => (a ? { ...a, mode: opt.value } : a))
                      }
                      className={`flex flex-col items-center gap-2 rounded-lg border-2 p-3 text-center transition-colors ${
                        active
                          ? "border-primary bg-primary/10"
                          : "border-muted bg-muted/30 hover:bg-muted/50"
                      }`}>
                      <Icon className="size-5" />
                      <div>
                        <div className="text-sm font-medium">{opt.title}</div>
                        <div className="text-xs text-muted-foreground">
                          {opt.description}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <Label>
                {adjust?.mode === "delta"
                  ? "Amount to add or take away"
                  : "New amount"}
              </Label>
              <div className="flex items-center gap-2">
                <Input
                  type="number"
                  step="1"
                  min={adjust?.mode === "delta" ? undefined : 0}
                  value={adjust?.value ?? ""}
                  placeholder={
                    adjust?.mode === "delta" ? "e.g. 5 to add, -2 to take away" : ""
                  }
                  onChange={(e) =>
                    setAdjust((a) => (a ? { ...a, value: e.target.value } : a))
                  }
                  autoFocus
                />
                <select
                  value={adjust?.unit ?? "base"}
                  onChange={(e) =>
                    setAdjust((a) =>
                      a ? { ...a, unit: e.target.value as "base" | "purchase" } : a,
                    )
                  }
                  className="h-10 rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50">
                  <option value="base">{adjBaseUnit}</option>
                  <option value="purchase">{adjPurchaseUnit}</option>
                </select>
              </div>

              {adjust?.mode === "delta" ? (
                <div className="flex gap-4 text-xs">
                  <span className="flex items-center text-success">
                    <PlusIcon className="mr-1 size-3" />
                    a number adds
                  </span>
                  <span className="flex items-center text-destructive">
                    <MinusIcon className="mr-1 size-3" />
                    a minus (-) takes away
                  </span>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  This replaces the current amount of {adjCurrent} {adjBaseUnit}.
                </p>
              )}

              {adjust?.unit === "purchase" && adjPieces > 1 && (
                <div className="rounded bg-muted/50 p-2 text-xs text-muted-foreground">
                  We will save:{" "}
                  <strong>
                    {adjBase} {adjBaseUnit}
                  </strong>
                  <br />
                  (1 {adjPurchaseUnit} = {adjPieces} {adjBaseUnit})
                </div>
              )}

              {adjust?.mode === "delta" && adjBase !== 0 && (
                <div className="rounded bg-muted/50 p-2 text-sm">
                  New amount will be:{" "}
                  <strong>
                    {adjCurrent + adjBase} {adjBaseUnit}
                  </strong>
                </div>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdjust(null)}>
              Cancel
            </Button>
            <Button onClick={submitAdjust}>
              {adjust?.mode === "delta" ? "Save stock" : "Save amount"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New item dialog (opening stock at this location) */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New item — {selectedLoc?.name}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Name</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoFocus
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Small unit (for example gram)</Label>
                <UnitSelect
                  value={form.base_unit}
                  onChange={(v) => setUnits({ base_unit: v })}
                />
                <p className="text-xs text-muted-foreground">
                  The smallest amount you count and use.
                </p>
              </div>
              <div className="space-y-2">
                <Label>Buying unit (for example kg bag)</Label>
                <UnitSelect
                  value={form.unit}
                  onChange={(v) => setUnits({ unit: v })}
                />
                <p className="text-xs text-muted-foreground">
                  How you buy it.
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <Label>
                {form.base_unit && form.unit
                  ? `How many ${form.base_unit} in 1 ${form.unit}?`
                  : "How many small units in one buying unit"}
              </Label>
              <Input
                type="number"
                min={1}
                step="any"
                value={form.pieces_per_unit}
                onChange={(e) =>
                  setForm({ ...form, pieces_per_unit: e.target.value })
                }
              />
              {Number(form.pieces_per_unit) > 0 &&
                form.unit !== form.base_unit && (
                  <div className="rounded bg-muted/50 p-2 text-xs text-muted-foreground">
                    1 {form.unit} ={" "}
                    <strong>
                      {Number(form.pieces_per_unit)} {form.base_unit}
                    </strong>
                  </div>
                )}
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

      {/* Edit item dialog */}
      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit item</DialogTitle>
          </DialogHeader>
          {edit && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label>Name</Label>
                <Input
                  value={edit.name}
                  onChange={(e) => setEdit({ ...edit, name: e.target.value })}
                  autoFocus
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label>Small unit (for example gram)</Label>
                  <UnitSelect
                    value={edit.base_unit}
                    onChange={(v) => setEditUnits({ base_unit: v })}
                  />
                  <p className="text-xs text-muted-foreground">
                    The smallest amount you count and use.
                  </p>
                </div>
                <div className="space-y-2">
                  <Label>Buying unit (for example kg bag)</Label>
                  <UnitSelect
                    value={edit.unit}
                    onChange={(v) => setEditUnits({ unit: v })}
                  />
                  <p className="text-xs text-muted-foreground">
                    How you buy it.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <Label>
                  {edit.base_unit && edit.unit
                    ? `How many ${edit.base_unit} in 1 ${edit.unit}?`
                    : "How many small units in one buying unit"}
                </Label>
                <Input
                  type="number"
                  min={1}
                  step="any"
                  value={edit.pieces_per_unit}
                  onChange={(e) =>
                    setEdit({ ...edit, pieces_per_unit: e.target.value })
                  }
                />
                {Number(edit.pieces_per_unit) > 0 &&
                  edit.unit !== edit.base_unit && (
                    <div className="rounded bg-muted/50 p-2 text-xs text-muted-foreground">
                      1 {edit.unit} ={" "}
                      <strong>
                        {Number(edit.pieces_per_unit)} {edit.base_unit}
                      </strong>
                    </div>
                  )}
              </div>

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
