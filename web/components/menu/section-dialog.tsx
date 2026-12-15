"use client";

import { useState } from "react";
import { toast } from "@/lib/i18n/toast";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Menu } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import type { MenuSection } from "@/lib/menu-sections";

/** Add a section: only its name. It goes after the sections already there. */
export function SectionDialog({
  open,
  onOpenChange,
  sections,
  onAdded,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  sections: MenuSection[];
  onAdded: (section: MenuSection) => void;
}) {
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);

  async function add() {
    const value = name.trim();
    if (!value) {
      toast.error("Write the name of the section.");
      return;
    }
    if (sections.some((s) => s.is_active !== false && s.name.trim().toLowerCase() === value.toLowerCase())) {
      toast.error("You already have this section.");
      return;
    }
    setSaving(true);
    try {
      const last = Math.max(-1, ...sections.map((s) => s.display_order ?? 0));
      const res = await Menu.createDepartment({ name: value, display_order: last + 1 });
      toast.success("Section added");
      setName("");
      onOpenChange(false);
      const added: MenuSection | undefined = res?.data?.mainCategories?.[0];
      if (added) onAdded(added);
    } catch (e) {
      toast.error(friendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New section</DialogTitle>
          <DialogDescription>A section is the place that makes the order, like the kitchen or a bar.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}>
          <div className="space-y-2">
            <Label htmlFor="section-name">Section name</Label>
            <Input
              id="section-name"
              autoFocus
              className="h-14 text-lg"
              placeholder="Example: Kitchen"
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
