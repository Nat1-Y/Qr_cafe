"use client";

import { useEffect, useMemo, useState } from "react";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";

import { PlusIcon, Trash2Icon, WarehouseIcon } from "@/components/icons";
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

  // The store open in the form (null when adding a new one).
  const editing = form?.id ? (places.find((p) => p.id === form.id) ?? null) : null;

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

  async function remove(id: string, name: string) {
    if (!window.confirm(t("Delete {name}?", { name }))) return;
    try {
      await StockLocations.remove(id);
      toast.success("Store deleted");
      setForm(null);
      await reload();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={storekeeper ? "My stores" : "Store locations"}
        action={
          manage ? (
            <Button className="h-12 px-6 text-base" onClick={() => setForm(EMPTY)}>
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
          {storekeeper && <p className="text-sm text-muted-foreground">Ask your manager to give you a store.</p>}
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
              onDelete={canDelete && !canEdit && !p.is_default ? () => remove(p.id, p.name) : undefined}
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
                  className="h-12 text-base"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  autoFocus
                />
              </div>
            </form>
          )}
          <DialogFooter>
            {/* Deleting sits here, away from the store cards, so nobody taps it by
                mistake. The main store can't be deleted. */}
            {editing && canDelete && !editing.is_default && (
              <Button
                variant="ghost"
                className="h-12 text-base text-destructive hover:bg-destructive/10 sm:mr-auto"
                onClick={() => remove(editing.id, editing.name)}>
                <Trash2Icon />
                Delete
              </Button>
            )}
            <Button variant="outline" className="h-12 text-base" onClick={() => setForm(null)}>
              Cancel
            </Button>
            <Button type="submit" form="store-form" className="h-12 px-8 text-base" disabled={saving}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
