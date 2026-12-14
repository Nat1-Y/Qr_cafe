"use client";

import { t } from "@/lib/i18n";
import { useState } from "react";
import { CheckIcon, PlusIcon, XIcon } from "@/components/icons";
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
import { Menu } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { categoryTone, listedCategory, type MenuCategory, type MenuItem, type MenuSection } from "./menu-theme";

type Draft = {
  name: string;
  price: string;
  category: string;
  main_category: string;
  notes: string[];
};

const toDraft = (
  item: MenuItem | null,
  sections: MenuSection[],
  categories: MenuCategory[],
  category?: string,
): Draft => ({
  name: item?.name ?? "",
  price: item?.price != null ? String(Number(item.price)) : "",
  // Only a category from the Categories list can be picked.
  category: listedCategory(item ? item.category : category, categories) ?? "",
  main_category: item?.main_category ?? sections[0]?.slug ?? "",
  notes: item?.predefined_notes ?? [],
});

/** A big, tappable choice. */
function Choice({
  chosen,
  onClick,
  dot,
  children,
}: {
  chosen: boolean;
  onClick: () => void;
  dot?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={chosen}
      className={cn(
        "inline-flex h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold outline-none transition-colors",
        "focus-visible:ring-4 focus-visible:ring-ring",
        chosen
          ? "bg-primary text-primary-foreground shadow-glow"
          : "bg-muted/70 text-foreground hover:bg-primary/[0.08]",
      )}>
      {chosen ? <CheckIcon className="size-4" /> : dot && <span className={cn("size-2.5 rounded-full", dot)} />}
      {children}
    </button>
  );
}

/**
 * Add or change one menu item: name, price, category, the section that makes
 * it, and quick notes. Only what is needed; nothing else.
 */
export function ItemDialog({
  open,
  onOpenChange,
  item,
  defaultCategory,
  categories,
  sections,
  onSaved,
  onCategoryAdded,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** null = a new item. */
  item: MenuItem | null;
  /** For a new item: the category picked on the page. */
  defaultCategory?: string;
  categories: MenuCategory[];
  sections: MenuSection[];
  onSaved: (saved: { id: string; name: string }, isNew: boolean) => void;
  onCategoryAdded: () => void;
}) {
  // The page gives this dialog a new key each time it opens, so the form
  // always starts from the item (and later list reloads never wipe typing).
  const [draft, setDraft] = useState<Draft>(() => toDraft(item, sections, categories, defaultCategory));
  const [noteInput, setNoteInput] = useState("");
  const [newCategory, setNewCategory] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  function addNote() {
    const value = noteInput.trim().slice(0, 100);
    if (!value) return;
    if (!draft.notes.some((n) => n.toLowerCase() === value.toLowerCase())) {
      set({ notes: [...draft.notes, value] });
    }
    setNoteInput("");
  }

  async function addCategory() {
    const name = (newCategory ?? "").trim();
    if (!name) return;
    const existing = categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (existing) {
      set({ category: existing.name });
      setNewCategory(null);
      return;
    }
    try {
      await Menu.createCategory({ name });
      set({ category: name });
      setNewCategory(null);
      onCategoryAdded();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  async function save() {
    const name = draft.name.trim();
    if (!name) {
      toast.error("Write the name of the item.");
      return;
    }
    const price = draft.price.trim() === "" ? null : Number(draft.price);
    if (price != null && (!Number.isFinite(price) || price < 0)) {
      toast.error("The price must be a number, like 60.");
      return;
    }
    const body = {
      name,
      price,
      category: draft.category.trim() || null,
      main_category: draft.main_category || null,
      type: item?.type || "cafe",
      // Hiding an item from guests is done on the Guest menu page.
      is_available: item ? item.is_available : true,
      predefined_notes: draft.notes,
    };
    setSaving(true);
    try {
      const res: { data?: { menuItem?: { id?: string } } } = item
        ? await Menu.update(item.id, body)
        : await Menu.create(body);
      const saved = res?.data?.menuItem ?? {};
      toast.success(item ? "Saved" : `${name} added`);
      onSaved({ id: String(saved.id ?? item?.id ?? ""), name }, !item);
      onOpenChange(false);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  // Only the categories from the Categories list.
  const categoryNames = categories.map((c) => c.name);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{item ? "Change item" : "Add an item"}</DialogTitle>
          <DialogDescription>
            {item ? "Change what you need, then tap Save." : "Write the name and price, then pick a category."}
          </DialogDescription>
        </DialogHeader>

        <form
          className="space-y-6"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          <div className="grid gap-4 sm:grid-cols-[1fr_11rem]">
            <div className="space-y-2">
              <Label htmlFor="item-name">Name</Label>
              <Input
                id="item-name"
                autoFocus={!item}
                className="h-12 text-[17px]"
                placeholder="Example: Macchiato"
                value={draft.name}
                maxLength={200}
                onChange={(e) => set({ name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="item-price">Price (ETB)</Label>
              <Input
                id="item-price"
                className="h-12 text-[17px] tabular-nums"
                inputMode="decimal"
                placeholder="0"
                value={draft.price}
                onChange={(e) => set({ price: e.target.value.replace(/[^\d.]/g, "") })}
              />
            </div>
          </div>

          <div className="space-y-2.5">
            <Label>Category</Label>
            <div className="flex flex-wrap gap-2">
              {categoryNames.map((name) => (
                <Choice
                  key={name}
                  chosen={draft.category === name}
                  dot={categoryTone(name).dot}
                  onClick={() => set({ category: draft.category === name ? "" : name })}>
                  {name}
                </Choice>
              ))}
              {newCategory === null ? (
                <button
                  type="button"
                  onClick={() => setNewCategory("")}
                  className="inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold text-primary outline-none hover:bg-primary/[0.07] focus-visible:ring-4 focus-visible:ring-ring">
                  <PlusIcon className="size-4" />
                  New category
                </button>
              ) : (
                <div className="flex w-full gap-2 sm:w-auto">
                  <Input
                    autoFocus
                    className="h-11 sm:w-52"
                    placeholder="Example: Juice"
                    value={newCategory}
                    maxLength={100}
                    onChange={(e) => setNewCategory(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addCategory();
                      }
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        setNewCategory(null);
                      }
                    }}
                  />
                  <Button type="button" className="h-11" onClick={addCategory}>
                    Add
                  </Button>
                </div>
              )}
            </div>
          </div>

          {sections.length > 0 && (
            <div className="space-y-2.5">
              <Label>Made at (where the order prints)</Label>
              <div className="flex flex-wrap gap-2">
                {sections.map((s) => (
                  <Choice key={s.slug} chosen={draft.main_category === s.slug} onClick={() => set({ main_category: s.slug })}>
                    {s.name}
                  </Choice>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-2.5">
            <Label htmlFor="item-note">Quick notes (optional)</Label>
            <div className="flex gap-2">
              <Input
                id="item-note"
                className="h-11"
                value={noteInput}
                maxLength={100}
                placeholder="Example: No sugar"
                onChange={(e) => setNoteInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addNote();
                  }
                }}
              />
              <Button type="button" variant="outline" className="h-11" onClick={addNote}>
                Add
              </Button>
            </div>
            {draft.notes.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {draft.notes.map((note) => (
                  <span
                    key={note}
                    className="inline-flex h-9 items-center gap-1 rounded-full bg-muted/70 pr-1.5 pl-3.5 text-sm font-medium">
                    {note}
                    <button
                      type="button"
                      onClick={() => set({ notes: draft.notes.filter((n) => n !== note) })}
                      className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      aria-label={t("Remove {note}", { note })}>
                      <XIcon className="size-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <p className="text-xs text-muted-foreground">Waiters can tap these when they order this item.</p>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" size="lg" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" size="lg" disabled={saving}>
              {saving ? "Saving…" : item ? "Save" : "Add item"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
