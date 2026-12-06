"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";

import { PlusIcon, WarehouseIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PageHeader } from "@/components/page-header";
import { Inventory, StockLocations } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { can } from "@/lib/permissions";
import { placeStats, type StockItem } from "@/lib/inventory/stock";
import { PlaceCard, type PlaceWithNote } from "@/components/store/store-cards";
import { LOCATION_TYPES, placeTones } from "@/components/store/store-theme";

const EMPTY = { name: "", location_type: "storage", description: "" };

const selectClass =
  "h-10 w-full rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring";

export default function StockLocationsPage() {
  const [places, setPlaces] = useState<PlaceWithNote[]>([]);
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  // The page starts as "loading"; later reloads keep the cards on screen.
  async function reload() {
    try {
      // Item numbers only for people who may see the inventory.
      const [locs, its] = await Promise.all([
        StockLocations.list(),
        can("inventory", "read") ? Inventory.list().catch(() => null) : Promise.resolve(null),
      ]);
      setPlaces(locs);
      setItems(its);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    reload();
  }, []);

  const stats = useMemo(() => (items ? placeStats(places, items) : null), [places, items]);
  const tones = useMemo(() => placeTones(places), [places]);

  async function save() {
    if (!form.name.trim()) {
      toast.error("Enter a name.");
      return;
    }
    setSaving(true);
    try {
      await StockLocations.create({ ...form, name: form.name.trim() });
      toast.success("Added");
      setOpen(false);
      setForm(EMPTY);
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  async function remove(place: PlaceWithNote) {
    if (!window.confirm(`Delete "${place.name}"?`)) return;
    try {
      await StockLocations.remove(place.id);
      toast.success("Deleted");
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Store locations"
        description="Where this branch keeps its stock. Tap a place to see its items."
        action={
          <Button
            onClick={() => {
              setForm(EMPTY);
              setOpen(true);
            }}>
            <PlusIcon />
            Add stock place
          </Button>
        }
      />

      {loading && places.length === 0 ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-56 rounded-card" />
          ))}
        </div>
      ) : places.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-12 text-center shadow-soft">
          <span className="grid size-14 place-items-center rounded-2xl bg-[#e0f4f6] text-[#0b7d86]">
            <WarehouseIcon className="size-7" />
          </span>
          <p className="text-sm text-muted-foreground">No stock places yet. Add your first one to start counting stock.</p>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {places.map((p) => (
            <PlaceCard
              key={p.id}
              place={p}
              tone={tones[p.id]}
              stats={stats?.[p.id]}
              href={items ? `/dashboard/inventory?place=${p.id}` : undefined}
              onDelete={() => remove(p)}
            />
          ))}
        </div>
      )}

      {items && places.length > 0 && (
        <p className="text-center text-xs text-muted-foreground">
          Want to send stock from one place to another?{" "}
          <Link href="/dashboard/inventory/transfers" className="font-semibold text-primary underline-offset-4 hover:underline">
            Move stock
          </Link>
        </p>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add stock place</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="place-name">Name</Label>
              <Input
                id="place-name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="place-type">Type</Label>
              <select
                id="place-type"
                value={form.location_type}
                onChange={(e) => setForm({ ...form, location_type: e.target.value })}
                className={selectClass}>
                {LOCATION_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="place-note">Description</Label>
              <Input
                id="place-note"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
