"use client";

import { useEffect, useMemo, useState } from "react";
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

type Form = {
  /** null = a new location */
  id: string | null;
  name: string;
  location_type: string;
  description: string;
  is_default: boolean;
  /** It was the main location when the dialog opened. */
  wasDefault: boolean;
};

const EMPTY: Form = {
  id: null,
  name: "",
  location_type: "storage",
  description: "",
  is_default: false,
  wasDefault: false,
};

const selectClass =
  "h-10 w-full rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring";

export default function StoreLocationsPage() {
  const [places, setPlaces] = useState<PlaceWithNote[]>([]);
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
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

  function openEdit(p: PlaceWithNote) {
    setForm({
      id: p.id,
      name: p.name,
      location_type: LOCATION_TYPES.some((t) => t.value === p.location_type) ? p.location_type : "storage",
      description: p.description ?? "",
      is_default: p.is_default,
      wasDefault: p.is_default,
    });
  }

  async function save() {
    if (!form) return;
    if (!form.name.trim()) {
      toast.error("Enter a name.");
      return;
    }
    const body = {
      name: form.name.trim(),
      location_type: form.location_type,
      description: form.description,
      // Only "make this the main one": the old main one then stops being main.
      ...(form.is_default && !form.wasDefault ? { is_default: true } : {}),
    };
    setSaving(true);
    try {
      if (form.id) {
        await StockLocations.update(form.id, body);
        toast.success("Location saved");
      } else {
        await StockLocations.create(body);
        toast.success("Location added");
      }
      setForm(null);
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
      toast.success("Location deleted");
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Store locations"
        action={
          <Button onClick={() => setForm(EMPTY)}>
            <PlusIcon />
            Add location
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
          <p className="text-sm text-muted-foreground">No locations yet.</p>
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
              onEdit={() => openEdit(p)}
              onDelete={() => remove(p)}
            />
          ))}
        </div>
      )}

      <Dialog open={form !== null} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{form?.id ? "Edit location" : "Add location"}</DialogTitle>
          </DialogHeader>
          {form && (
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
              <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-muted/50 px-4 py-3 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={form.is_default}
                  disabled={form.wasDefault}
                  onChange={(e) => setForm({ ...form, is_default: e.target.checked })}
                  className="size-4 accent-[#0b7d86]"
                />
                <span>
                  Main location
                  {form.wasDefault && (
                    <span className="block text-xs font-normal text-muted-foreground">
                      To change it, open another location and make it the main one.
                    </span>
                  )}
                </span>
              </label>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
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
