"use client";

import { useState } from "react";
import { t, tn } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Menu } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import type { MenuSection } from "@/lib/menu-sections";
import { SectionChoice } from "./section-tile";

/** Change a section's name. Its items stay in it. */
export function RenameSectionDialog({
  section,
  sections,
  onOpenChange,
  onSaved,
}: {
  section: MenuSection | null;
  sections: MenuSection[];
  onOpenChange: (v: boolean) => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(section?.name ?? "");
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!section?.id) return;
    const value = name.trim();
    if (!value) {
      toast.error("Write the name of the section.");
      return;
    }
    if (
      sections.some(
        (s) => s.id !== section.id && s.is_active !== false && s.name.trim().toLowerCase() === value.toLowerCase(),
      )
    ) {
      toast.error("You already have this section.");
      return;
    }
    setSaving(true);
    try {
      await Menu.updateDepartment(section.id, { name: value });
      toast.success("Section saved");
      onOpenChange(false);
      onSaved();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={!!section} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change section name</DialogTitle>
          <DialogDescription>The items in it stay in it.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}>
          <div className="space-y-2">
            <Label htmlFor="section-rename">Section name</Label>
            <Input
              id="section-rename"
              autoFocus
              className="h-14 text-lg"
              value={name}
              maxLength={100}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" className="h-13 px-7 text-base" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" className="h-13 px-9 text-base" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Delete a section. When it has items, the owner picks: move them to another
 * section, or delete them too. Old orders stay either way.
 */
export function DeleteSectionDialog({
  section,
  itemCount,
  sections,
  colors,
  onOpenChange,
  onDeleted,
}: {
  section: MenuSection | null;
  itemCount: number;
  sections: MenuSection[];
  colors: Record<string, string>;
  onOpenChange: (v: boolean) => void;
  onDeleted: () => void;
}) {
  const others = sections.filter((s) => s.id && s.slug !== section?.slug);
  const [choice, setChoice] = useState<"move" | "delete">(others.length > 0 ? "move" : "delete");
  const [moveTo, setMoveTo] = useState("");
  const [deleting, setDeleting] = useState(false);

  async function remove() {
    if (!section?.id) return;
    if (itemCount > 0 && choice === "move" && !moveTo) {
      toast.error("Tap the section the items go to.");
      return;
    }
    setDeleting(true);
    try {
      await Menu.removeDepartment(
        section.id,
        itemCount === 0 ? {} : choice === "move" ? { move_to: moveTo } : { items: "delete" },
      );
      toast.success(t("{name} deleted", { name: section.name }));
      onOpenChange(false);
      onDeleted();
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setDeleting(false);
    }
  }

  const pill = (on: boolean) =>
    cn(
      "h-13 flex-1 rounded-2xl px-4 text-base font-bold transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring",
      on ? "bg-primary text-primary-foreground shadow-md" : "bg-muted text-foreground",
    );

  return (
    <Dialog open={!!section} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Delete {name}?", { name: section?.name })}</DialogTitle>
          <DialogDescription>
            {itemCount > 0
              ? tn(
                  itemCount,
                  "It has {n} menu item. What should happen to it?",
                  "It has {n} menu items. What should happen to them?",
                )
              : "This section is empty. Old orders stay as they are."}
          </DialogDescription>
        </DialogHeader>

        {itemCount > 0 && (
          <div className="space-y-4">
            <div className="flex gap-2">
              {others.length > 0 && (
                <button type="button" className={pill(choice === "move")} onClick={() => setChoice("move")}>
                  Move to another section
                </button>
              )}
              <button type="button" className={pill(choice === "delete")} onClick={() => setChoice("delete")}>
                Delete them too
              </button>
            </div>
            {choice === "move" ? (
              <div className="grid grid-cols-2 gap-2.5">
                {others.map((s) => (
                  <SectionChoice
                    key={s.slug}
                    name={s.name}
                    color={colors[s.slug]}
                    chosen={moveTo === s.slug}
                    onClick={() => setMoveTo(s.slug)}
                  />
                ))}
              </div>
            ) : (
              <p className="rounded-2xl bg-destructive/10 p-4 text-base font-semibold text-destructive">
                {tn(
                  itemCount,
                  "{n} menu item leaves the menu, with its recipe and guest photo. Old orders stay.",
                  "{n} menu items leave the menu, with their recipes and guest photos. Old orders stay.",
                )}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" className="h-13 px-7 text-base" onClick={() => onOpenChange(false)}>
            Keep it
          </Button>
          <Button
            className="h-13 bg-destructive px-8 text-base text-white shadow-none hover:bg-destructive/90"
            disabled={deleting}
            onClick={remove}>
            {deleting ? "Deleting…" : "Delete section"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
