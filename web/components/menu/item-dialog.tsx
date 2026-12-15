"use client";

import { t } from "@/lib/i18n";
import { useState } from "react";
import { ChefHatIcon, ChevronDownIcon, PlusIcon, Trash2Icon, XIcon } from "@/components/icons";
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
import { departmentTheme } from "@/lib/ordering/department-colors";
import { groupForSection, sectionKeyOf, type GuestGroup, type MenuSection } from "@/lib/menu-sections";
import type { MenuItem, RecipeInfo } from "./menu-theme";
import { SectionChoice } from "./section-tile";
import { SectionDialog } from "./section-dialog";

/**
 * Add or change one menu item. Three things only: name, price, section. The
 * form wears the colour of the picked section. Notes, recipe and delete sit
 * under "More", out of the way.
 */
export function ItemDialog({
  open,
  onOpenChange,
  item,
  defaultSection,
  sections,
  allSections,
  colors,
  items,
  groups,
  recipe,
  onSaved,
  onSectionAdded,
  onRecipe,
  onDelete,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  /** null = a new item. */
  item: MenuItem | null;
  /** For a new item: the section open on the page. */
  defaultSection?: string;
  /** Sections that can be picked. */
  sections: MenuSection[];
  /** Every section, also the ones turned off. */
  allSections: MenuSection[];
  colors: Record<string, string>;
  /** The whole menu and the guest groups: they decide where guests find the item. */
  items: MenuItem[];
  groups: GuestGroup[];
  recipe?: RecipeInfo;
  onSaved: (saved: { id: string; name: string }, isNew: boolean) => void;
  onSectionAdded: () => void;
  onRecipe: () => void;
  onDelete: () => void;
}) {
  // The page gives this dialog a new key each time it opens, so the form
  // always starts from the item (and later list reloads never wipe typing).
  const firstSection = item ? sectionKeyOf(item, allSections) : defaultSection;
  const [name, setName] = useState(item?.name ?? "");
  const [price, setPrice] = useState(item?.price != null && item.price !== "" ? String(Number(item.price)) : "");
  const [section, setSection] = useState<string | undefined>(firstSection);
  const [notes, setNotes] = useState<string[]>(item?.predefined_notes ?? []);
  const [noteInput, setNoteInput] = useState("");
  const [more, setMore] = useState(false);
  const [addingSection, setAddingSection] = useState(false);
  // A section made from this form, until the page's list has it too.
  const [made, setMade] = useState<MenuSection | null>(null);
  const [saving, setSaving] = useState(false);

  const choices = made && !sections.some((s) => s.slug === made.slug) ? [...sections, made] : sections;
  const picked = choices.find((s) => s.slug === section);
  const color = picked ? colors[picked.slug] : undefined;

  function addNote() {
    const value = noteInput.trim().slice(0, 100);
    if (!value) return;
    if (!notes.some((n) => n.toLowerCase() === value.toLowerCase())) setNotes([...notes, value]);
    setNoteInput("");
  }

  async function save() {
    const cleanName = name.trim();
    if (!cleanName) {
      toast.error("Write the name of the item.");
      return;
    }
    const cleanPrice = price.trim() === "" ? null : Number(price);
    if (cleanPrice != null && (!Number.isFinite(cleanPrice) || cleanPrice < 0)) {
      toast.error("The price must be a number, like 60.");
      return;
    }
    // An old item without a section can still get a new name or price.
    if (!picked && !item) {
      toast.error("Tap the section it belongs to.");
      return;
    }
    const moved = !!picked && (!item || picked.slug !== firstSection);
    const body = {
      name: cleanName,
      price: cleanPrice,
      predefined_notes: notes,
      // The section, and with it the guest group, is sent only when it changes.
      ...(moved
        ? {
            main_category: picked.slug,
            ...groupForSection(
              picked,
              item?.category,
              items.filter((it) => it.id !== item?.id),
              [...allSections, ...(made ? [made] : [])],
              groups,
            ),
          }
        : {}),
      // Hiding an item from guests is done on the Guest menu page.
      ...(item ? {} : { type: "cafe", is_available: true }),
    };
    setSaving(true);
    try {
      const res: { data?: { menuItem?: { id?: string } } } = item
        ? await Menu.update(item.id, body)
        : await Menu.create(body);
      const saved = res?.data?.menuItem ?? {};
      toast.success(item ? "Saved" : t("{name} added", { name: cleanName }));
      onSaved({ id: String(saved.id ?? item?.id ?? ""), name: cleanName }, !item);
      onOpenChange(false);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  const hasRecipe = !!recipe && recipe.ingredients > 0 && recipe.active;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent
          className="sm:max-w-xl"
          style={color ? (departmentTheme(color) as React.CSSProperties) : undefined}
          // Changing an item: don't jump into the name with all of it selected,
          // where one wrong key wipes it (and the phone's keyboard pops up).
          onOpenAutoFocus={(e) => {
            if (!item) return;
            e.preventDefault();
            (e.currentTarget as HTMLElement).focus();
          }}>
          <DialogHeader>
            <DialogTitle className="text-2xl">{item ? "Change item" : "Add an item"}</DialogTitle>
            <DialogDescription className="text-[15px]">
              {item ? "Change what you need, then tap Save." : "Write the name and price, then tap the section."}
            </DialogDescription>
          </DialogHeader>

          <form
            className="space-y-6"
            onSubmit={(e) => {
              e.preventDefault();
              save();
            }}>
            <div className="grid gap-5 sm:grid-cols-[1fr_11rem] sm:gap-4">
              <div className="space-y-2">
                <Label htmlFor="item-name" className="text-base">
                  Name
                </Label>
                <Input
                  id="item-name"
                  autoFocus={!item}
                  className="h-14 text-lg"
                  placeholder="Example: Macchiato"
                  value={name}
                  maxLength={200}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="item-price" className="text-base">
                  Price (ETB)
                </Label>
                <Input
                  id="item-price"
                  className="h-14 text-xl font-semibold tabular-nums"
                  inputMode="decimal"
                  placeholder="0"
                  value={price}
                  onChange={(e) => setPrice(e.target.value.replace(/[^\d.]/g, ""))}
                />
              </div>
            </div>

            <div className="space-y-2.5" role="group" aria-label={t("Section")}>
              <p className="text-base font-medium">Section</p>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {choices.map((s) => (
                  <SectionChoice
                    key={s.slug}
                    name={s.name}
                    color={colors[s.slug] ?? "var(--primary)"}
                    chosen={section === s.slug}
                    onClick={() => setSection(s.slug)}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => setAddingSection(true)}
                  className="flex min-h-16 items-center gap-2.5 rounded-2xl bg-muted/70 px-3.5 py-3 text-left text-[15px] leading-tight font-semibold text-foreground outline-none transition-colors hover:bg-primary/[0.08] focus-visible:ring-4 focus-visible:ring-ring">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-card text-primary">
                    <PlusIcon className="size-5" />
                  </span>
                  New section
                </button>
              </div>
            </div>

            <div className="rounded-2xl bg-muted/45">
              <button
                type="button"
                aria-expanded={more}
                onClick={() => setMore(!more)}
                className="flex h-14 w-full items-center justify-between rounded-2xl px-4 text-base font-semibold outline-none focus-visible:ring-4 focus-visible:ring-ring">
                More
                <ChevronDownIcon className={cn("size-5 transition-transform motion-reduce:transition-none", more && "rotate-180")} />
              </button>
              {more && (
                <div className="space-y-5 px-4 pb-4">
                  <div className="space-y-2.5">
                    <Label htmlFor="item-note">Quick notes (optional)</Label>
                    <div className="flex gap-2">
                      <Input
                        id="item-note"
                        className="h-12"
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
                      <Button type="button" variant="outline" className="h-12" onClick={addNote}>
                        Add
                      </Button>
                    </div>
                    {notes.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {notes.map((note) => (
                          <span
                            key={note}
                            className="inline-flex h-10 items-center gap-1 rounded-full bg-card pr-1.5 pl-4 text-sm font-medium">
                            {note}
                            <button
                              type="button"
                              onClick={() => setNotes(notes.filter((n) => n !== note))}
                              className="grid size-7 place-items-center rounded-full text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              aria-label={t("Remove {note}", { note })}>
                              <XIcon className="size-4" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <p className="text-xs text-muted-foreground">Waiters can tap these when they order this item.</p>
                  </div>

                  {item && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Button type="button" variant="outline" className="h-auto min-h-14 justify-start gap-3 rounded-2xl px-4 py-2 text-base" onClick={onRecipe}>
                        <ChefHatIcon className="size-6" />
                        <span className="text-left">
                          <span className="block">Recipe</span>
                          <span className="block text-xs font-medium text-muted-foreground">
                            {hasRecipe ? "Uses store items" : "No recipe"}
                          </span>
                        </span>
                      </Button>
                      <Button type="button" variant="destructive" className="h-auto min-h-14 justify-start gap-3 rounded-2xl px-4 py-2 text-base" onClick={onDelete}>
                        <Trash2Icon className="size-6" />
                        Delete
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <DialogFooter className="flex-row">
              <Button type="button" variant="outline" className="h-14 px-7 text-base" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button type="submit" className="h-14 flex-1 px-10 text-lg sm:flex-none" disabled={saving}>
                {saving ? "Saving…" : item ? "Save" : "Add to menu"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Beside the form, not inside it, so its Save never saves the item. */}
      <SectionDialog
        open={addingSection}
        onOpenChange={setAddingSection}
        sections={allSections}
        onAdded={(s) => {
          setMade(s);
          setSection(s.slug);
          onSectionAdded();
        }}
      />
    </>
  );
}
