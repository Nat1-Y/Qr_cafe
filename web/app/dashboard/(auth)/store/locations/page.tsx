"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";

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
import { StoreTile, type PlaceWithNote } from "@/components/store/store-cards";
import { useIsStorekeeper } from "@/components/store/store-shell";
import { placeTones, storeHref } from "@/components/store/store-theme";

// A store needs only its name.
type Form = {
  /** null = a new store */
  id: string | null;
  name: string;
};

const EMPTY: Form = { id: null, name: "" };

// Every store, each in its own colour. Tap one to open it.
export default function StoreLocationsPage() {
  const storekeeper = useIsStorekeeper();
  const [places, setPlaces] = useState<PlaceWithNote[]>([]);
  const [items, setItems] = useState<StockItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState<Form | null>(null);
  const [saving, setSaving] = useState(false);

  // Storekeepers only look; managers add, change and delete stores.
  const manage = !storekeeper && can("stock_locations", "write");
  const canEdit = !storekeeper && can("stock_locations", "update");
  const canDelete = !storekeeper && can("stock_locations", "delete");

  // The page starts as "loading"; later reloads keep the cards on screen.
  async function reload() {
    try {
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
    // eslint-disable-next-line react-hooks/set-state-in-effect -- load when the page opens
    reload();
     
  }, []);

  const stats = useMemo(
    () => (items ? placeStats(places, items, storekeeper) : null),
    [places, items, storekeeper],
  );
  const tones = useMemo(() => placeTones(places), [places]);

  function openEdit(p: PlaceWithNote) {
    setForm({ id: p.id, name: p.name });
  }

  async function save() {
    if (!form) return;
    if (!form.name.trim()) {
      toast.error("Enter a name.");
      return;
    }
    const body = { name: form.name.trim() };
    setSaving(true);
    try {
      if (form.id) {
        await StockLocations.update(form.id, body);
        toast.success("Store saved");
      } else {
        await StockLocations.create(body);
        toast.success("Store added");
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
      toast.success("Store deleted");
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={storekeeper ? "My stores" : "Store locations"}
        description={storekeeper ? "Tap a store to add items." : "Tap a store to see and add its items."}
        action={
          manage ? (
            <Button onClick={() => setForm(EMPTY)}>
              <PlusIcon />
              Add store
            </Button>
          ) : undefined
        }
      />

      {loading && places.length === 0 ? (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {[...Array(3)].map((_, i) => (
            <Skeleton key={i} className="h-52 rounded-card" />
          ))}
        </div>
      ) : places.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-card bg-card px-6 py-14 text-center shadow-soft">
          <span className="grid size-16 place-items-center rounded-2xl bg-[#e0f4f6] text-[#0b7d86]">
            <WarehouseIcon className="size-8" />
          </span>
          <p className="font-semibold text-foreground">{storekeeper ? "No store for you yet" : "No stores yet"}</p>
          <p className="max-w-sm text-sm text-muted-foreground">
            {storekeeper
              ? "Ask your manager to give you a store."
              : "Add your first store, for example Main store, Bar or Kitchen."}
          </p>
          {manage && (
            <Button className="mt-2" onClick={() => setForm(EMPTY)}>
              <PlusIcon />
              Add store
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {places.map((p) => (
            <StoreTile
              key={p.id}
              place={p}
              tone={tones[p.id]}
              stats={stats?.[p.id]}
              href={storeHref(p.id)}
              onEdit={canEdit ? () => openEdit(p) : undefined}
              onDelete={canDelete ? () => remove(p) : undefined}
            />
          ))}
        </div>
      )}

      <Dialog open={form !== null} onOpenChange={(o) => !o && setForm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{form?.id ? "Edit store" : "Add store"}</DialogTitle>
          </DialogHeader>
          {form && (
            <form
              id="store-form"
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault();
                save();
              }}>
              <div className="space-y-2">
                <Label htmlFor="place-name">Name</Label>
                <Input
                  id="place-name"
                  placeholder="For example Bar 1"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  autoFocus
                />
              </div>
            </form>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button type="submit" form="store-form" disabled={saving}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
