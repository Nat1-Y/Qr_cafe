"use client";

import { tn } from "@/lib/i18n";
import { useState } from "react";
import { XIcon } from "@/components/icons";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Menu } from "@/lib/resources";
import { CategoryPicture } from "./menu-item-card";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { categoryTone, type MenuCategory, type MenuSection } from "./menu-theme";

/** Categories (how the menu is grouped) and sections (where orders print). */
export function GroupsDialog({
  open,
  onOpenChange,
  categories,
  sections,
  countByCategory,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  categories: MenuCategory[];
  sections: MenuSection[];
  countByCategory: Record<string, number>;
  onChanged: () => void;
}) {
  const [catName, setCatName] = useState("");
  const [sectionName, setSectionName] = useState("");
  const [deleting, setDeleting] = useState<string | null>(null);

  async function addCategory() {
    const name = catName.trim();
    if (!name) return;
    if (categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      toast.error("You already have this category.");
      return;
    }
    try {
      await Menu.createCategory({ name });
      setCatName("");
      toast.success("Category added");
      onChanged();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  async function removeCategory(c: MenuCategory) {
    if (deleting !== c.id) {
      setDeleting(c.id);
      return;
    }
    try {
      await Menu.removeCategory(c.id);
      setDeleting(null);
      toast.success("Category deleted");
      onChanged();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  async function addSection() {
    const name = sectionName.trim();
    if (!name) return;
    try {
      await Menu.createDepartment({ name });
      setSectionName("");
      toast.success("Section added");
      onChanged();
    } catch (e) {
      toast.error(friendlyError(e));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) setDeleting(null);
        onOpenChange(v);
      }}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Categories &amp; sections</DialogTitle>
          <DialogDescription>Categories group the menu. Sections decide where an order prints.</DialogDescription>
        </DialogHeader>

        <section className="space-y-3">
          <h3 className="font-semibold text-foreground">Categories</h3>
          <AddRow
            value={catName}
            onChange={setCatName}
            onAdd={addCategory}
            placeholder="New category, example: Juice"
          />
          {categories.length === 0 ? (
            <p className="text-sm text-muted-foreground">No categories yet.</p>
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2">
              {categories.map((c) => {
                const tone = categoryTone(c.name);
                const count = countByCategory[c.name] ?? 0;
                const asking = deleting === c.id;
                return (
                  <li key={c.id} className={cn("flex items-center gap-3 rounded-2xl py-2 pr-2 pl-2.5", tone.tile)}>
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/70">
                      <CategoryPicture name={c.name} className={cn("size-5", tone.ink)} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-semibold text-foreground">{c.name}</span>
                      <span className={cn("text-xs", tone.ink)}>
                        {tn(count, "{n} item", "{n} items")}
                      </span>
                    </span>
                    <button
                      type="button"
                      onClick={() => removeCategory(c)}
                      aria-label={asking ? `Tap again to delete ${c.name}` : `Delete ${c.name}`}
                      className={cn(
                        "inline-flex h-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold outline-none focus-visible:ring-4 focus-visible:ring-ring",
                        asking
                          ? "bg-destructive px-3 text-white"
                          : "w-9 text-muted-foreground hover:bg-white/70 hover:text-destructive",
                      )}>
                      {asking ? "Delete?" : <XIcon className="size-4" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-xs text-muted-foreground">Deleting a category does not delete its items.</p>
        </section>

        <section className="space-y-3 pt-2">
          <h3 className="font-semibold text-foreground">Sections</h3>
          <AddRow
            value={sectionName}
            onChange={setSectionName}
            onAdd={addSection}
            placeholder="New section, example: Kitchen"
          />
          {sections.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {sections.map((s) => (
                <span key={s.id} className="inline-flex h-10 items-center rounded-full bg-muted/70 px-4 text-sm font-semibold">
                  {s.name}
                </span>
              ))}
            </div>
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}

function AddRow({
  value,
  onChange,
  onAdd,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  onAdd: () => void;
  placeholder: string;
}) {
  return (
    <div className="flex gap-2">
      <Input
        className="h-11"
        value={value}
        maxLength={100}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onAdd();
          }
        }}
      />
      <Button type="button" className="h-11" onClick={onAdd} disabled={!value.trim()}>
        Add
      </Button>
    </div>
  );
}
