"use client";

import { useEffect, useState } from "react";

import { Layers, Loader2 } from "@/components/icons";
import { SectionPicker, useMenuSections, type SectionValue } from "@/components/staff/section-picker";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { friendlyError } from "@/lib/errors";
import { t } from "@/lib/i18n";
import { toast } from "@/lib/i18n/toast";
import { Users } from "@/lib/resources";

/**
 * "Sections" button on a cashier: change which menu sections they take payment
 * for. They see and confirm only those. Saved as a list of section slugs;
 * an empty list means all sections.
 */
export function CashierDepartmentsAction({ userId, userName }: { userId: string; userName: string }) {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [picked, setPicked] = useState<SectionValue>(null);
  const [saving, setSaving] = useState(false);
  const sections = useMenuSections(open);

  useEffect(() => {
    if (!open) return;
    let here = true;
    Users.get(userId)
      .then((u: { cashier_departments?: string[] }) => {
        if (!here) return;
        setPicked(u?.cashier_departments ?? []);
        setLoaded(true);
      })
      .catch((e) => {
        if (here) toast.error(friendlyError(e, "Couldn't load sections. Please try again."));
      });
    return () => {
      here = false;
    };
  }, [open, userId]);

  async function save() {
    if (picked === null) return;
    setSaving(true);
    try {
      await Users.setCashierDepartments(userId, picked);
      toast.success("Sections saved");
      setOpen(false);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the sections. Please try again."));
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
          setLoaded(false);
          setOpen(true);
        }}>
        <Layers />
        Sections
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Sections — {userName}", { userName })}</DialogTitle>
            <DialogDescription>
              Tap the sections this cashier takes payment for. They see only these.
            </DialogDescription>
          </DialogHeader>
          <SectionPicker sections={loaded ? sections : null} value={picked} onChange={setPicked} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving || !loaded || picked === null}>
              {saving ? <Loader2 className="animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
