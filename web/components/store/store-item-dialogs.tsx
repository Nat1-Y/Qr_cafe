"use client";

import { useMemo, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";

import { CheckIcon, ChevronDownIcon, Loader2Icon, MinusIcon, PlusIcon, Trash2Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { UnitSelect } from "@/components/inventory/UnitSelect";
import { Inventory } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import type { Tone } from "@/components/layout/sidebar/nav-data";
import { bottleSize, inBottles, type StockItem, type StockPlace } from "@/lib/inventory/stock";
import { amountText, toneFor } from "./store-theme";

const sameName = (a: string, b: string) => a.trim().replace(/\s+/g, " ").toLowerCase() === b.trim().replace(/\s+/g, " ").toLowerCase();

/** A whole number of 0 or more, or null. */
function wholeNumber(text: string): number | null {
  if (text.trim() === "") return null;
  const n = Number(text);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

/** A number with big − and + buttons, so nobody has to type. */
function AmountField({
  id,
  label,
  value,
  onChange,
  tone,
  autoFocus,
  inputRef,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  tone: Tone;
  autoFocus?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const now = Math.floor(Number(value) || 0);
  const step = (by: number) => onChange(String(Math.max(0, now + by)));
  const button = cn(
    "grid size-14 shrink-0 place-items-center rounded-2xl outline-none transition-[filter] hover:brightness-95",
    "focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-40",
    tone.tile,
    tone.ink,
  );
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-3">
        <button type="button" aria-label="One less" className={button} disabled={now <= 0} onClick={() => step(-1)}>
          <MinusIcon className="size-6" />
        </button>
        <Input
          id={id}
          ref={inputRef}
          autoFocus={autoFocus}
          type="number"
          inputMode="numeric"
          min={0}
          step={1}
          placeholder="0"
          className="h-14 min-w-0 flex-1 text-center text-2xl font-semibold"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button type="button" aria-label="One more" className={button} onClick={() => step(1)}>
          <PlusIcon className="size-6" />
        </button>
      </div>
    </div>
  );
}

/**
 * How much of an item, always handed on in its small unit. A drink kept by the
 * shot gets two boxes, Bottles and Shots, like the paper bar book.
 */
function StockAmountField({
  id,
  label,
  item,
  value,
  onChange,
  ...rest
}: {
  id: string;
  label: string;
  item: StockItem | null;
  value: string;
  onChange: (value: string) => void;
  tone: Tone;
  autoFocus?: boolean;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const per = bottleSize(item);
  const start = value.trim() === "" ? null : inBottles(Number(value), per);
  const [bottles, setBottles] = useState(start ? String(start.bottles) : "");
  const [loose, setLoose] = useState(start ? String(start.loose) : "");
  if (!per || !item) return <AmountField id={id} label={label} value={value} onChange={onChange} {...rest} />;

  function change(b: string, l: string) {
    setBottles(b);
    setLoose(l);
    if (b.trim() === "" && l.trim() === "") return onChange("");
    const full = b.trim() === "" ? 0 : wholeNumber(b);
    const extra = l.trim() === "" ? 0 : wholeNumber(l);
    // A wrong number in a box is passed on as wrong, so Save says so.
    onChange(full === null || extra === null ? "wrong" : String(full * per + extra));
  }
  const { tone, autoFocus, inputRef } = rest;
  return (
    <fieldset className="space-y-4">
      <legend className="sr-only">{label}</legend>
      <AmountField
        id={id}
        label={t("Bottles")}
        value={bottles}
        onChange={(b) => change(b, loose)}
        tone={tone}
        autoFocus={autoFocus}
        inputRef={inputRef}
      />
      <AmountField
        id={`${id}-loose`}
        label={item.base_unit === "shot" ? t("Shots") : item.base_unit}
        value={loose}
        onChange={(l) => change(bottles, l)}
        tone={tone}
      />
    </fieldset>
  );
}

/** "Low stock alert", with the unit for drinks kept by the shot. */
const alertLabel = (item: StockItem | null) =>
  bottleSize(item) && item?.base_unit === "shot" ? t("Low stock alert (shots)") : t("Low stock alert");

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
          : `Added ${known ? amountText(howMany, known) : `${howMany} ${shownUnit}`} of ${known?.name ?? cleanName}`,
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
                  className="h-12 text-base"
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
                  className="h-12"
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
                          className="flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-base outline-none hover:bg-muted focus-visible:bg-muted">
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
            {known && (
              <p className={cn("text-sm font-medium", tone.ink)}>Known item. What you enter is added to it.</p>
            )}
          </div>

          {/* 2 · Unit: filled in by itself for a known item */}
          <div className="space-y-2">
            <Label>Unit</Label>
            {known ? (
              <div className={cn("flex h-12 items-center rounded-field px-3.5 text-base font-semibold", tone.tile, tone.ink)}>
                {shownUnit}
              </div>
            ) : (
              <UnitSelect value={unit} onChange={setUnit} className="h-12 text-base" />
            )}
          </div>

          {/* 3 · How many */}
          <StockAmountField
            key={known?.id ?? "new"}
            id="new-item-qty"
            label="How many"
            item={known}
            value={qty}
            onChange={setQty}
            tone={tone}
            inputRef={qtyRef}
          />

          {/* 4 · Low stock alert */}
          <div className="space-y-2">
            <Label htmlFor="new-item-min">{alertLabel(known)}</Label>
            <Input
              id="new-item-min"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              placeholder="Warn below…"
              className="h-12 text-base"
              value={min}
              onChange={(e) => setMin(e.target.value)}
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" className="h-12 text-base" onClick={() => onOpenChange(false)} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className={cn("h-12 px-8 text-base text-white", tone.bold)}>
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
      toast.success(`Added ${amountText(n, item)} of ${item.name}`);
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
          <DialogTitle>{t("Add {name}", { name: item?.name ?? "" })}</DialogTitle>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          <StockAmountField
            id="add-more-qty"
            label="How many to add"
            item={item}
            value={qty}
            onChange={setQty}
            tone={tone}
            autoFocus
          />
          {/* What is there now, and what it becomes. */}
          <p className={cn("rounded-2xl px-4 py-3 text-center text-xl font-semibold tabular-nums", tone.tile, tone.ink)}>
            {item && amountText(current, item)}
            {item && !!n && ` → ${amountText(current + n, item)}`}
          </p>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-12 text-base" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className={cn("h-12 px-8 text-base text-white", tone.bold)}>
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

/** Everything a manager changes about an item, in one form. */
export function EditItemDialog({
  item,
  place,
  tone,
  current,
  onClose,
  onSaved,
  onDelete,
}: {
  item: StockItem | null;
  place: StockPlace;
  tone: Tone;
  /** Amount in this store now. */
  current: number;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
  onDelete?: () => void;
}) {
  // The page gives this dialog a new key for each item, so it starts filled in.
  const [name, setName] = useState(item?.name ?? "");
  const [unit, setUnit] = useState(item ? item.base_unit || item.unit : "");
  const [startQty] = useState(String(current));
  const [qty, setQty] = useState(startQty);
  const [min, setMin] = useState(item && Number(item.min_quantity) > 0 ? String(item.min_quantity) : "");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!item) return;
    if (!name.trim()) return toast.error("Enter the item name.");
    if (!unit.trim()) return toast.error("Pick a unit.");
    // The amount is sent only when it was changed here, so fixing a name
    // never undoes a sale that happened while this form was open.
    const amount = qty === startQty ? undefined : wholeNumber(qty);
    if (amount === null) return toast.error("Enter how many, as a whole number.");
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
      if (amount !== undefined) await Inventory.setQuantity(item.id, { location_id: place.id, quantity: amount });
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
            <Input
              id="edit-item-name"
              className="h-12 text-base"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-2">
            <Label>Unit</Label>
            {item && <UnitSelect key={item.id} value={unit} onChange={setUnit} className="h-12 text-base" />}
          </div>
          <StockAmountField id="edit-item-qty" label="How many now" item={item} value={qty} onChange={setQty} tone={tone} />
          <div className="space-y-2">
            <Label htmlFor="edit-item-min">{alertLabel(item)}</Label>
            <Input
              id="edit-item-min"
              type="number"
              inputMode="numeric"
              min={0}
              step={1}
              placeholder="Warn below…"
              className="h-12 text-base"
              value={min}
              onChange={(e) => setMin(e.target.value)}
            />
          </div>
          <DialogFooter>
            {onDelete && (
              <Button
                type="button"
                variant="ghost"
                className="h-12 text-base text-destructive hover:bg-destructive/10 sm:mr-auto"
                onClick={onDelete}
                disabled={saving}>
                <Trash2Icon />
                Delete
              </Button>
            )}
            <Button type="button" variant="outline" className="h-12 text-base" onClick={onClose} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving} className={cn("h-12 px-8 text-base text-white", tone.bold)}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
