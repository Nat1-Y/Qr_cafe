"use client";

import { t } from "@/lib/i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { CheckIcon, MapPinIcon, PlusIcon, SearchIcon, Trash2Icon, XIcon } from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Inventory, Recipes, StockLocations, type RecipeStockSource } from "@/lib/resources";
import { qtyAt, type StockItem } from "@/lib/inventory/stock";
import { qtyText } from "@/components/store/store-theme";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";

type MenuItemRef = { id: string; name: string };

type Location = { id: string; name: string; is_active?: boolean; is_default?: boolean };

/** One ingredient line. Hidden fields (waste, optional, note) are kept as they were. */
type Line = {
  key: string;
  inventory_item_id: string;
  quantity: string;
  waste_factor: string;
  is_optional: boolean;
  notes: string | null;
};

/** An ingredient as the server sends it. */
type SavedIngredient = {
  inventory_item_id: string;
  quantity: number | string | null;
  waste_factor?: string | null;
  is_optional?: boolean | null;
  notes?: string | null;
};

let keyCounter = 0;
const newKey = () => `ing-${++keyCounter}`;

const REASON_TEXT: Record<NonNullable<RecipeStockSource>["reason"], string> = {
  section: "the location of this item's section",
  main: "your main location",
  picked: "you picked it",
};

/**
 * The recipe of one menu item: which store items one serving uses. Every time
 * the item is sold, these amounts are taken from the store location shown at
 * the top — the same location the server uses.
 */
export function RecipeDialog({
  menuItem,
  open,
  onOpenChange,
  onSaved,
}: {
  menuItem: MenuItemRef | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSaved?: () => void;
}) {
  // The page gives this dialog a new key for each menu item, so every opening
  // starts fresh: loading, nothing typed yet.
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [recipeId, setRecipeId] = useState<string | null>(null);
  const [wasOff, setWasOff] = useState(false);
  const [storeItems, setStoreItems] = useState<StockItem[]>([]);
  const [locations, setLocations] = useState<Location[]>([]);
  const [source, setSource] = useState<RecipeStockSource>(null);

  /** null = automatic (section, else main location). */
  const [pickedLocation, setPickedLocation] = useState<string | null>(null);
  const [autoStrategy, setAutoStrategy] = useState("by_menu_category");
  const [savedStrategy, setSavedStrategy] = useState<string | null>(null);
  const [showPlaces, setShowPlaces] = useState(false);

  const [lines, setLines] = useState<Line[]>([]);
  const [servings, setServings] = useState("1");
  const [search, setSearch] = useState("");
  const amountRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [focusKey, setFocusKey] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !menuItem) return;
    Promise.all([
      Recipes.detailForMenuItem(menuItem.id),
      Inventory.list().catch(() => []),
      StockLocations.list().catch(() => []),
    ])
      .then(([{ recipe, stockSource }, inv, locs]) => {
        setStoreItems(inv as StockItem[]);
        setLocations((locs as Location[]).filter((l) => l.is_active !== false));
        setSource(stockSource);
        if (recipe) {
          setRecipeId(recipe.id);
          setWasOff(recipe.is_active === false);
          setServings(String(recipe.yield_quantity ?? 1));
          const fixed = recipe.deduct_strategy === "fixed_location" && recipe.deduct_from_location_id;
          setPickedLocation(fixed ? String(recipe.deduct_from_location_id) : null);
          setAutoStrategy(fixed ? "by_menu_category" : recipe.deduct_strategy || "by_menu_category");
          setSavedStrategy(recipe.deduct_strategy ?? null);
          setLines(
            ((recipe.ingredients ?? []) as SavedIngredient[]).map((ing) => ({
              key: newKey(),
              inventory_item_id: String(ing.inventory_item_id),
              quantity: String(ing.quantity ?? ""),
              waste_factor: String(ing.waste_factor ?? "1.000"),
              is_optional: Boolean(ing.is_optional),
              notes: ing.notes ?? null,
            })),
          );
        } else {
          setRecipeId(null);
          setWasOff(false);
          setServings("1");
          setPickedLocation(null);
          setAutoStrategy("by_menu_category");
          setSavedStrategy(null);
          setLines([]);
        }
      })
      .catch((e) => toast.error(friendlyError(e)))
      .finally(() => setLoading(false));
  }, [open, menuItem]);

  // Put the cursor in the amount box of a line that was just added.
  useEffect(() => {
    if (focusKey) amountRefs.current[focusKey]?.focus();
  }, [focusKey]);

  const itemById = useMemo(() => new Map(storeItems.map((i) => [String(i.id), i])), [storeItems]);
  const locationById = useMemo(() => new Map(locations.map((l) => [String(l.id), l])), [locations]);

  // The location stock comes from, as it will be after saving.
  const sourceNow = useMemo(() => {
    if (pickedLocation) {
      const loc = locationById.get(pickedLocation);
      return loc ? { id: loc.id, name: loc.name, why: REASON_TEXT.picked } : null;
    }
    // Automatic: the server's answer holds unless it was a picked location.
    if (source && savedStrategy !== "fixed_location") {
      return { id: source.location_id, name: source.location_name, why: REASON_TEXT[source.reason] };
    }
    return null;
  }, [pickedLocation, locationById, source, savedStrategy]);

  const matches = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    const used = new Set(lines.map((l) => l.inventory_item_id));
    return storeItems
      .filter((i) => !used.has(String(i.id)) && i.name.toLowerCase().includes(term))
      .slice(0, 8);
  }, [search, storeItems, lines]);

  function addLine(item: StockItem) {
    const key = newKey();
    setLines((prev) => [
      ...prev,
      { key, inventory_item_id: String(item.id), quantity: "", waste_factor: "1.000", is_optional: false, notes: null },
    ]);
    setSearch("");
    setFocusKey(key);
  }

  const setAmount = (key: string, value: string) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, quantity: value.replace(/\D/g, "") } : l)));

  const removeLine = (key: string) => setLines((prev) => prev.filter((l) => l.key !== key));

  async function save() {
    if (!menuItem) return;
    if (lines.length === 0) {
      toast.error(recipeId ? "Add at least one store item, or delete the recipe." : "Add at least one store item.");
      return;
    }
    const missing = lines.find((l) => !(Number(l.quantity) >= 1));
    if (missing) {
      const name = itemById.get(missing.inventory_item_id)?.name ?? "an item";
      toast.error(`Write how much ${name} one serving uses.`);
      amountRefs.current[missing.key]?.focus();
      return;
    }
    setSaving(true);
    try {
      await Recipes.saveForMenuItem(menuItem.id, {
        name: menuItem.name,
        yield_quantity: Math.max(1, parseInt(servings, 10) || 1),
        deduct_strategy: pickedLocation ? "fixed_location" : autoStrategy,
        deduct_from_location_id: pickedLocation,
        is_active: true,
        ingredients: lines.map((l, idx) => ({
          inventory_item_id: l.inventory_item_id,
          quantity: Number(l.quantity),
          waste_factor: l.waste_factor,
          is_optional: l.is_optional,
          notes: l.notes,
          display_order: idx,
        })),
      });
      toast.success("Recipe saved");
      onOpenChange(false);
      onSaved?.();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  async function deleteRecipe() {
    if (!recipeId) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    try {
      await Recipes.remove(recipeId);
      toast.success("Recipe deleted");
      onOpenChange(false);
      onSaved?.();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("Recipe · {name}", { name: menuItem?.name })}</DialogTitle>
          <DialogDescription>
            What one serving uses from the store. Each time it is sold, this is taken from the store.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="space-y-3 py-2" aria-hidden>
            <div className="h-16 animate-pulse rounded-2xl bg-muted" />
            <div className="h-12 animate-pulse rounded-2xl bg-muted" />
            <div className="h-12 animate-pulse rounded-2xl bg-muted" />
          </div>
        ) : (
          <div className="space-y-6">
            {/* Where the stock comes from */}
            <section className="rounded-2xl bg-[#e4f1fe] p-4">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/70 text-[#0b72d0]">
                  <MapPinIcon className="size-5" />
                </span>
                <div className="min-w-0 flex-1">
                  {sourceNow ? (
                    <>
                      <p className="text-sm text-[#16304d]/75">Taken from</p>
                      <p className="text-lg leading-tight font-semibold text-[#16304d]">{sourceNow.name}</p>
                      <p className="text-xs text-[#16304d]/70">{t("Because {why}.", { why: sourceNow.why })}</p>
                    </>
                  ) : locations.length === 0 ? (
                    <p className="text-sm font-medium text-[#16304d]">
                      You have no store location yet. Add one in the Store first.
                    </p>
                  ) : (
                    <>
                      <p className="text-sm text-[#16304d]/75">Taken from</p>
                      <p className="font-semibold text-[#16304d]">This item&apos;s section location, or the main location</p>
                    </>
                  )}
                </div>
                {locations.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-[#0b72d0]"
                    onClick={() => setShowPlaces((v) => !v)}>
                    {showPlaces ? "Done" : "Change"}
                  </Button>
                )}
              </div>
              {showPlaces && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <PlaceChoice chosen={pickedLocation === null} onClick={() => setPickedLocation(null)}>
                    Automatic
                  </PlaceChoice>
                  {locations.map((l) => (
                    <PlaceChoice
                      key={l.id}
                      chosen={pickedLocation === String(l.id)}
                      onClick={() => setPickedLocation(String(l.id))}>
                      {l.name}
                    </PlaceChoice>
                  ))}
                </div>
              )}
            </section>

            {wasOff && (
              <p className="rounded-2xl bg-[#fdf5d9] px-4 py-3 text-sm text-[#9a6c00]">
                This recipe was turned off. Saving turns it on again.
              </p>
            )}

            {/* What one serving uses */}
            <section className="space-y-3">
              <Label>One serving uses</Label>
              {lines.length === 0 && (
                <p className="rounded-2xl bg-muted/50 px-4 py-5 text-center text-sm text-muted-foreground">
                  Nothing yet. Search for a store item below and tap it.
                </p>
              )}
              <ul className="space-y-2">
                {lines.map((line) => {
                  const item = itemById.get(line.inventory_item_id);
                  const unit = item?.base_unit || "piece";
                  const left = item && sourceNow ? qtyAt(item, sourceNow.id) : null;
                  return (
                    <li key={line.key} className="flex items-center gap-3 rounded-2xl bg-muted/45 py-2.5 pr-2 pl-4">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-foreground">
                          {item?.name ?? "Item not in the store any more"}
                        </p>
                        {left != null && (
                          <p className={cn("text-xs", left > 0 ? "text-muted-foreground" : "text-destructive")}>{t("{name} has {qtyText} {unit}", { name: sourceNow?.name, qtyText: qtyText(left), unit })}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Input
                          ref={(el) => {
                            amountRefs.current[line.key] = el;
                          }}
                          aria-label={t("Amount of {value}", { value: item?.name ?? "item" })}
                          inputMode="numeric"
                          className="h-11 w-24 text-right text-[17px] tabular-nums"
                          placeholder="0"
                          value={line.quantity}
                          onChange={(e) => setAmount(line.key, e.target.value)}
                        />
                        <span className="w-12 text-sm font-medium text-muted-foreground">{unit}</span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={t("Remove {value}", { value: item?.name ?? "item" })}
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => removeLine(line.key)}>
                        <XIcon />
                      </Button>
                    </li>
                  );
                })}
              </ul>

              {/* Add a store item */}
              <div className="relative">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  className="h-12 rounded-full pl-11"
                  placeholder={storeItems.length ? "Add a store item: type its name" : "Your store has no items yet"}
                  disabled={!storeItems.length}
                  value={search}
                  autoComplete="off"
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && matches[0]) {
                      e.preventDefault();
                      addLine(matches[0]);
                    }
                  }}
                />
              </div>
              {search.trim() && (
                <ul className="overflow-hidden rounded-2xl bg-card shadow-soft">
                  {matches.length === 0 ? (
                    <li className="px-4 py-3 text-sm text-muted-foreground">No store item with that name.</li>
                  ) : (
                    matches.map((m) => (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={() => addLine(m)}
                          className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none hover:bg-primary/[0.06] focus-visible:bg-primary/[0.08]">
                          <PlusIcon className="size-4 text-primary" />
                          <span className="flex-1 font-medium">{m.name}</span>
                          <span className="text-xs text-muted-foreground">{m.base_unit}</span>
                        </button>
                      </li>
                    ))
                  )}
                </ul>
              )}
            </section>

            <div className="flex items-center gap-3">
              <Label htmlFor="recipe-servings" className="flex-1 text-sm font-normal text-muted-foreground">
                These amounts make how many servings?
              </Label>
              <Input
                id="recipe-servings"
                inputMode="numeric"
                className="h-11 w-20 text-center tabular-nums"
                value={servings}
                onChange={(e) => setServings(e.target.value.replace(/\D/g, ""))}
              />
            </div>
          </div>
        )}

        <DialogFooter className="sm:justify-between">
          {recipeId ? (
            <Button
              type="button"
              variant="ghost"
              size="lg"
              className="text-destructive hover:bg-destructive/10"
              disabled={saving || loading}
              onClick={deleteRecipe}>
              <Trash2Icon />
              {confirmDelete ? "Tap again to delete" : "Delete recipe"}
            </Button>
          ) : (
            <span />
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row">
            <Button type="button" variant="outline" size="lg" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="button" size="lg" onClick={save} disabled={saving || loading}>
              {saving ? "Saving…" : "Save recipe"}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function PlaceChoice({
  chosen,
  onClick,
  children,
}: {
  chosen: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={chosen}
      className={cn(
        "inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-sm font-semibold outline-none transition-colors",
        "focus-visible:ring-4 focus-visible:ring-ring",
        chosen ? "bg-[#0b72d0] text-white" : "bg-white/80 text-[#16304d] hover:bg-white",
      )}>
      {chosen && <CheckIcon className="size-4" />}
      {children}
    </button>
  );
}
