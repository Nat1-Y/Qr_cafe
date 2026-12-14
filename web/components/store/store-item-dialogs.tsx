"use client";

import { useMemo, useRef, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { CheckIcon, ChevronDownIcon, Loader2Icon, PlusIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UnitSelect } from "@/components/inventory/UnitSelect";
import { Inventory } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import type { Tone } from "@/components/layout/sidebar/nav-data";
import type { StockItem, StockPlace } from "@/lib/inventory/stock";
import { qtyText, toneFor } from "./store-theme";

const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/** A whole number of 0 or more, or null. */
function wholeNumber(text: string): number | null {
  if (text.trim() === "") return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

// ── New item: name, unit, how many, low stock alert ─────────────────────

/**
 * The four-box "New item" form of a store. Type a name, or pick one this
 * store already has: then its unit fills in by itself and only "How many" and
 * "Low stock alert" are left.
 */
export function NewItemDialog({
  open,
  onOpenChange,
  place,
  tone,
  storeItems,
  allItems,
  onSaved,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  place: StockPlace;
  tone: Tone;
  /** Items this store already has (the dropdown list). */
  storeItems: StockItem[];
  /** Every item this person can see, so a known name is not made twice. */
  allItems: StockItem[];
  onSaved: () => Promise<void> | void;
}) {
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("piece");
  const [qty, setQty] = useState("");
  const [min, setMin] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const qtyRef = useRef<HTMLInputElement>(null);

  // The item a name already belongs to (this store first, then any store).
  const knownFor = (text: string) =>
    text.trim()
      ? (storeItems.find((i) => sameName(i.name, text)) ?? allItems.find((i) => sameName(i.name, text)) ?? null)
      : null;
  const known = useMemo(() => knownFor(name), [name, storeItems, allItems]); // eslint-disable-line react-hooks/exhaustive-deps

  /** New name typed or picked: a known item brings its own warning level. */
  function changeName(text: string) {
    const before = knownFor(name);
    const after = knownFor(text);
    setName(text);
    if (after && after.id !== before?.id && Number(after.min_quantity) > 0) setMin(String(after.min_quantity));
  }

  const matches = useMemo(() => {
    const q = name.trim().toLowerCase();
    const list = [...storeItems].sort((a, b) => a.name.localeCompare(b.name));
    return q && !known ? list.filter((i) => i.name.toLowerCase().includes(q)) : list;
  }, [name, storeItems, known]);

  function pick(item: StockItem) {
    changeName(item.name);
    setListOpen(false);
    // Unit is filled in: go straight to "How many".
    setTimeout(() => qtyRef.current?.focus(), 0);
  }

  // A known item keeps its own unit.
  const shownUnit = known ? known.base_unit || known.unit : unit;

  async function save() {
    const cleanName = name.trim().replace(/\s+/g, " ");
    if (!cleanName) return toast.error("Enter the item name.");
    if (!shownUnit.trim()) return toast.error("Pick a unit.");
    const howMany = wholeNumber(qty);
    if (howMany === null) return toast.error("Enter how many, as a whole number.");
    if (known && howMany === 0 && storeItems.some((i) => i.id === known.id) && min.trim() === "")
      return toast.error("Enter how many to add.");
    const warn = min.trim() === "" ? undefined : wholeNumber(min);
    if (warn === null) return toast.error("Low stock alert must be a whole number.");

    setSaving(true);
    try {
      const res = await Inventory.storeAdd({
        location_id: place.id,
        name: cleanName,
        unit: shownUnit.trim(),
        quantity: howMany,
        ...(warn !== undefined ? { min_quantity: warn } : {}),
        ...(known ? { item_id: known.id } : {}),
      });
      toast.success(
        res.created
          ? `${cleanName} added to ${place.name}`
          : `Added ${howMany} ${shownUnit} of ${known?.name ?? cleanName}`,
      );
      onOpenChange(false);
      await onSaved();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New item</DialogTitle>
          <DialogDescription>
            Into <span className={cn("font-semibold", tone.ink)}>{place.name}</span>
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          {/* 1 · Name: type it, or pick from this store's list */}
          <div className="space-y-2">
            <Label htmlFor="new-item-name">Name</Label>
            <div className="relative">
              <div className="flex gap-2">
                <Input
                  id="new-item-name"
                  autoFocus
                  autoComplete="off"
                  placeholder="Type a name or pick one"
                  value={name}
                  onChange={(e) => {
                    changeName(e.target.value);
                    setListOpen(true);
                  }}
                  onBlur={() => setTimeout(() => setListOpen(false), 150)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && listOpen) {
                      e.stopPropagation();
                      setListOpen(false);
                    }
                  }}
                />
                <Button
                  type="button"
                  variant="outline"
                  aria-label="Show this store's items"
                  aria-expanded={listOpen}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setListOpen((o) => !o)}>
                  <ChevronDownIcon className={cn("transition-transform", listOpen && "rotate-180")} />
                </Button>
              </div>

              {listOpen && matches.length > 0 && (
                <ul
                  role="listbox"
                  aria-label={`Items in ${place.name}`}
                  className="absolute inset-x-0 top-full z-20 mt-2 max-h-60 overflow-y-auto rounded-2xl bg-card p-1.5 shadow-soft ring-1 ring-black/5">
                  {matches.map((item) => {
                    const t = toneFor(item.id);
                    const chosen = known?.id === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={chosen}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => pick(item)}
                          className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted">
                          <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg text-xs font-semibold text-white uppercase", t.bold)}>
                            {item.name.trim().charAt(0) || "?"}
                          </span>
                          <span className="min-w-0 flex-1 truncate font-medium text-foreground">{item.name}</span>
                          <span className="shrink-0 text-xs text-muted-foreground">{item.base_unit || item.unit}</span>
                          {chosen && <CheckIcon className="size-4 shrink-0 text-primary" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            {known ? (
              <p className={cn("text-xs font-medium", tone.ink)}>
                Known item. What you enter is added to it.
              </p>
            ) : (
              name.trim() !== "" && <p className="text-xs text-muted-foreground">A new item.</p>
            )}
          </div>

          {/* 2 · Unit: filled in by itself for a known item */}
          <div className="space-y-2">
            <Label>Unit</Label>
            {known ? (
              <div className={cn("flex h-10 items-center rounded-field px-3.5 text-sm font-semibold", tone.tile, tone.ink)}>
                {shownUnit}
              </div>
            ) : (
              <UnitSelect value={unit} onChange={setUnit} />
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            {/* 3 · How many */}
            <div className="space-y-2">
              <Label htmlFor="new-item-qty">How many</Label>
              <Input
                id="new-item-qty"
                ref={qtyRef}
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                placeholder="0"
                value={qty}
                onChange={(e) => setQty(e.target.value)}
              />
            </div>
            {/* 4 · Low stock alert */}
            <div className="space-y-2">
              <Label htmlFor="new-item-min">Low stock alert</Label>
              <Input
                id="new-item-min"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                placeholder="Warn below…"
                value={min}
                onChange={(e) => setMin(e.target.value)}
              />
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className={cn("text-white", tone.bold)}>
              {saving ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Add more of one item ─────────────────────────────────────────────────

export function AddMoreDialog({
  item,
  place,
  tone,
  current,
  onClose,
  onSaved,
}: {
  item: StockItem | null;
  place: StockPlace;
  tone: Tone;
  /** Amount in this store now. */
  current: number;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  // The page gives this dialog a new key for each item, so it starts empty.
  const [qty, setQty] = useState("");
  const [saving, setSaving] = useState(false);

  const unit = item ? item.base_unit || item.unit : "";
  const n = wholeNumber(qty);

  async function save() {
    if (!item) return;
    if (!n) return toast.error("Enter how many to add, as a whole number.");
    setSaving(true);
    try {
      await Inventory.storeAdd({ location_id: place.id, item_id: item.id, name: item.name, unit, quantity: n });
      toast.success(`Added ${n} ${unit} of ${item.name}`);
      onClose();
      await onSaved();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={item !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Add {item?.name}</DialogTitle>
          <DialogDescription>
            {place.name} has {qtyText(current)} {unit} now.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          <div className="space-y-2">
            <Label htmlFor="add-more-qty">How many to add ({unit})</Label>
            <Input
              id="add-more-qty"
              autoFocus
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              placeholder="0"
              className="h-14 text-center text-2xl font-semibold"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
            {!!n && (
              <p className={cn("rounded-2xl px-4 py-2 text-center text-sm font-medium", tone.tile, tone.ink)}>
                New amount: {qtyText(current + n)} {unit}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className={cn("text-white", tone.bold)}>
              {saving ? <Loader2Icon className="animate-spin" /> : <PlusIcon />}
              Add
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Edit an item (managers only) ─────────────────────────────────────────

export function EditItemDialog({
  item,
  onClose,
  onSaved,
}: {
  item: StockItem | null;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  // The page gives this dialog a new key for each item, so it starts filled in.
  const [name, setName] = useState(item?.name ?? "");
  const [unit, setUnit] = useState(item ? item.base_unit || item.unit : "");
  const [min, setMin] = useState(item && Number(item.min_quantity) > 0 ? String(item.min_quantity) : "");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!item) return;
    if (!name.trim()) return toast.error("Enter the item name.");
    if (!unit.trim()) return toast.error("Pick a unit.");
    const warn = min.trim() === "" ? 0 : wholeNumber(min);
    if (warn === null) return toast.error("Low stock alert must be a whole number.");
    // A simple item has one unit; a pack item (box of 12 pieces) keeps its big unit.
    const simple = !item.unit || item.unit === item.base_unit;
    setSaving(true);
    try {
      await Inventory.update(item.id, {
        name: name.trim(),
        base_unit: unit.trim(),
        ...(simple ? { unit: unit.trim() } : {}),
        min_quantity: warn,
      });
      toast.success("Item saved");
      onClose();
      await onSaved();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={item !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit item</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          <div className="space-y-2">
            <Label htmlFor="edit-item-name">Name</Label>
            <Input id="edit-item-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label>Unit</Label>
            {item && <UnitSelect key={item.id} value={unit} onChange={setUnit} />}
          </div>
          <div className="space-y-2">
            <Label htmlFor="edit-item-min">Low stock alert</Label>
            <Input
              id="edit-item-min"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              placeholder="Warn below…"
              value={min}
              onChange={(e) => setMin(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
