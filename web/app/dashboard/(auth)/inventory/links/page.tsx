"use client";

import { t } from "@/lib/i18n";
import { useEffect, useMemo, useState } from "react";
import { ArrowRightIcon, PlusIcon, Trash2Icon } from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DataTable, type Column } from "@/components/data-table";
import { PageHeader } from "@/components/page-header";
import { Inventory } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { toneFor } from "@/components/store/store-theme";

type ItemLink = {
  id: string;
  source_item_id: string;
  source_item_name?: string | null;
  target_item_id: string;
  target_item_name?: string | null;
  conversion_factor: number;
};

type Item = { id: string; name: string; base_unit?: string | null };

const selectClass =
  "h-10 w-full rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50";

/** One pack: what it is and what is inside. */
function PackCard({
  l,
  pack,
  inside,
  insideUnit,
  onRemove,
}: {
  l: ItemLink;
  pack: string;
  inside: string;
  insideUnit?: string | null;
  onRemove: () => void;
}) {
  const n = Math.max(1, Number(l.conversion_factor) || 1);
  const packTone = toneFor(l.source_item_id);
  const insideTone = toneFor(l.target_item_id);
  return (
    <article aria-label={pack} className="flex flex-col overflow-hidden rounded-card bg-card shadow-soft">
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex items-center gap-3">
          <span
            className={cn(
              "grid size-11 shrink-0 place-items-center rounded-2xl text-lg font-semibold text-white uppercase",
              packTone.bold,
            )}>
            {pack.trim().charAt(0) || "?"}
          </span>
          <div className="min-w-0">
            <p className={cn("text-xs font-medium", packTone.ink)}>1 pack</p>
            <h3 className="leading-tight font-semibold break-words text-foreground">{pack}</h3>
          </div>
        </div>
        <div className={cn("flex items-center gap-3 rounded-2xl p-3", insideTone.tile)}>
          <ArrowRightIcon className={cn("size-4 shrink-0", insideTone.ink)} />
          <p className="text-2xl leading-none font-semibold text-foreground tabular-nums">{n}</p>
          <div className="min-w-0">
            <p className={cn("text-xs font-medium", insideTone.ink)}>{insideUnit ?? "inside"}</p>
            <p className="leading-tight font-semibold break-words text-foreground">{inside}</p>
          </div>
        </div>
      </div>
      <footer className="flex justify-end bg-muted/40 px-3 py-2">
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Remove"
          title="Remove"
          className="text-destructive hover:bg-destructive/10"
          onClick={onRemove}>
          <Trash2Icon />
        </Button>
      </footer>
    </article>
  );
}

export default function PackContentsPage() {
  const [links, setLinks] = useState<ItemLink[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [sourceId, setSourceId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [factor, setFactor] = useState("1");

  // The page starts as "loading"; later reloads keep the cards on screen.
  async function reload() {
    try {
      const [l, i] = await Promise.all([Inventory.links(), Inventory.list()]);
      setLinks(l);
      setItems(i);
    } catch (e: any) {
      toast.error(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    reload();
  }, []);

  const linkedSourceIds = useMemo(() => new Set(links.map((l) => l.source_item_id)), [links]);
  const targetIds = useMemo(() => new Set(links.map((l) => l.target_item_id)), [links]);

  // Keep the topology a one-level star (mirrors the backend validation):
  // a source may link to exactly one target and may not itself be a target;
  // a target may receive many sources but may not be a source.
  const sourceOptions = items.filter((i) => !linkedSourceIds.has(i.id) && !targetIds.has(i.id));
  const targetOptions = items.filter((i) => i.id !== sourceId && !linkedSourceIds.has(i.id));

  const sourceItem = items.find((i) => i.id === sourceId);
  const targetItem = items.find((i) => i.id === targetId);
  const factorNum = Math.max(1, Math.round(Number(factor) || 1));

  async function submit() {
    if (!sourceId || !targetId) {
      toast.error("Pick both items.");
      return;
    }
    try {
      await Inventory.createLink({
        source_item_id: sourceId,
        target_item_id: targetId,
        conversion_factor: factorNum,
      });
      toast.success("Pack contents saved");
      setOpen(false);
      setSourceId("");
      setTargetId("");
      setFactor("1");
      await reload();
    } catch (e: any) {
      toast.error(friendlyError(e));
    }
  }

  async function remove(link: ItemLink) {
    try {
      await Inventory.removeLink(link.id);
      toast.success("Pack contents removed");
      await reload();
    } catch (e: any) {
      toast.error(friendlyError(e));
    }
  }

  const itemById = (id: string) => items.find((i) => i.id === id);
  const itemName = (id: string, fallback?: string | null) => fallback ?? itemById(id)?.name ?? "—";

  // Only used for search; the packs are drawn as cards.
  const columns: Column<ItemLink>[] = [
    { key: "source", label: "Pack", searchValue: (l) => itemName(l.source_item_id, l.source_item_name) },
    { key: "target", label: "Item inside", searchValue: (l) => itemName(l.target_item_id, l.target_item_name) },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Pack contents"
        description="When you move a pack, the other location gets the items inside it."
        action={
          <Button onClick={() => setOpen(true)}>
            <PlusIcon />
            Add pack contents
          </Button>
        }
      />

      <DataTable<ItemLink>
        columns={columns}
        rows={links}
        loading={loading}
        searchKeys={["source", "target"]}
        searchPlaceholder="Search packs"
        pageSize={24}
        emptyMessage="No packs yet. Every item moves as it is."
        renderCard={(l) => (
          <PackCard
            l={l}
            pack={itemName(l.source_item_id, l.source_item_name)}
            inside={itemName(l.target_item_id, l.target_item_name)}
            insideUnit={itemById(l.target_item_id)?.base_unit}
            onRemove={() => remove(l)}
          />
        )}
      />

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add pack contents</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="pack-source">Pack</Label>
              <select id="pack-source" className={selectClass} value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                <option value="">Pick the pack</option>
                {sourceOptions.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pack-target">Item inside</Label>
              <select id="pack-target" className={selectClass} value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                <option value="">Pick the item inside</option>
                {targetOptions.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="pack-factor">
                {sourceItem && targetItem
                  ? t("How many inside one pack ({inside} per {pack})", { inside: targetItem.base_unit ?? t("unit"), pack: sourceItem.base_unit ?? t("unit") })
                  : t("How many inside one pack")}
              </Label>
              <Input
                id="pack-factor"
                type="number"
                min={1}
                step={1}
                value={factor}
                onChange={(e) => setFactor(e.target.value)}
              />
            </div>
            {sourceItem && targetItem && (
              <div className="rounded-2xl bg-muted/50 p-3 text-xs text-muted-foreground">
                Moving 1 {sourceItem.base_unit ?? "unit"} of <strong>{sourceItem.name}</strong> adds{" "}
                <strong>
                  {factorNum} {targetItem.base_unit ?? "unit"}
                </strong>{" "}
                of <strong>{targetItem.name}</strong> at the other location.
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button onClick={submit}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
