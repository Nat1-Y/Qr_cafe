"use client";

import { t } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { CheckIcon, Loader2Icon, WarehouseIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { StockLocations, Users } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import type { StockPlace } from "@/lib/inventory/stock";
import { placeTones } from "@/components/store/store-theme";

/** The branch's stores, loaded once. */
export function useStores(enabled = true) {
  const [stores, setStores] = useState<StockPlace[] | null>(null);
  useEffect(() => {
    if (!enabled || stores) return;
    StockLocations.list()
      .then(setStores)
      .catch((e) => {
        setStores([]);
        toast.error(friendlyError(e, "Couldn't load the stores."));
      });
  }, [enabled, stores]);
  return stores;
}

/** Big coloured buttons: tap the stores this storekeeper works in. */
export function StorePicker({
  stores,
  value,
  onChange,
}: {
  stores: StockPlace[] | null;
  value: string[];
  onChange: (ids: string[]) => void;
}) {
  const tones = useMemo(() => placeTones(stores ?? []), [stores]);

  if (stores === null) {
    return (
      <div className="flex items-center gap-2 py-3 text-sm text-muted-foreground">
        <Loader2Icon className="size-4 animate-spin" />
        Loading stores…
      </div>
    );
  }
  if (stores.length === 0) {
    return (
      <p className="rounded-2xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
        No stores yet. Add stores in Store → Store locations first.
      </p>
    );
  }

  const toggle = (id: string) =>
    onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {stores.map((s) => {
        const on = value.includes(s.id);
        const tone = tones[s.id];
        return (
          <button
            key={s.id}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(s.id)}
            className={cn(
              "flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-sm font-semibold outline-none",
              "transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-4 focus-visible:ring-ring",
              on ? cn(tone.bold, "text-white shadow-soft") : cn(tone.tile, tone.ink, "hover:brightness-95"),
            )}>
            <span
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-xl",
                on ? "bg-white/25" : "bg-white/70",
              )}>
              {on ? <CheckIcon className="size-4" /> : <WarehouseIcon className="size-4" />}
            </span>
            <span className="min-w-0 flex-1 truncate">{s.name}</span>
          </button>
        );
      })}
    </div>
  );
}

/** "Stores" button on a storekeeper's page: change the stores they work in. */
export function StorekeeperStoresAction({ userId, userName }: { userId: string; userName: string }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);
  const stores = useStores(open);

  useEffect(() => {
    if (!open) return;
    Users.get(userId)
      .then((u: { store_location_ids?: string[] }) => setPicked(u?.store_location_ids ?? []))
      .catch((e) => {
        setPicked([]);
        toast.error(friendlyError(e));
      });
  }, [open, userId]);

  async function save() {
    if (!picked) return;
    setSaving(true);
    try {
      await Users.setStores(userId, picked);
      toast.success("Stores saved");
      setOpen(false);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the stores. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => {
          setPicked(null);
          setOpen(true);
        }}>
        <WarehouseIcon />
        Stores
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Stores — {userName}", { userName })}</DialogTitle>
            <DialogDescription>Tap the stores this storekeeper works in. They see only these.</DialogDescription>
          </DialogHeader>
          {picked === null ? (
            <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
              <Loader2Icon className="size-5 animate-spin" />
            </div>
          ) : (
            <StorePicker stores={stores} value={picked} onChange={setPicked} />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving || picked === null}>
              {saving ? <Loader2Icon className="animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
