"use client";

import { t } from "@/lib/i18n";
import { useEffect, useState } from "react";
import { toast } from "@/lib/i18n/toast";

import {
  CheckIcon,
  CoffeeIcon,
  HistoryIcon,
  ListIcon,
  Loader2Icon,
  ShoppingCartIcon,
  TruckIcon,
  WarehouseIcon,
} from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Users } from "@/lib/resources";
import { friendlyError } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { STOREKEEPER_PAGE_KEYS, type StorekeeperPage } from "@/lib/shared/role-rules";

// The five pages a storekeeper can have. The owner turns on only the ones this
// person needs: for example only "Items sold", or only "Purchase request".
const PAGES: { key: StorekeeperPage; label: string; icon: typeof WarehouseIcon }[] = [
  { key: "stores", label: "My stores", icon: WarehouseIcon },
  { key: "sold", label: "Items sold", icon: CoffeeIcon },
  { key: "items", label: "Item request", icon: TruckIcon },
  { key: "purchase", label: "Purchase request", icon: ShoppingCartIcon },
  { key: "history", label: "History & report", icon: HistoryIcon },
];

export const ALL_STOREKEEPER_PAGES: StorekeeperPage[] = [...STOREKEEPER_PAGE_KEYS];

/** Big buttons: tap the pages this storekeeper gets. */
export function StorekeeperPagePicker({
  value,
  onChange,
}: {
  value: StorekeeperPage[];
  onChange: (pages: StorekeeperPage[]) => void;
}) {
  const toggle = (k: StorekeeperPage) =>
    onChange(
      value.includes(k)
        ? value.filter((x) => x !== k)
        : STOREKEEPER_PAGE_KEYS.filter((x) => x === k || value.includes(x)),
    );

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {PAGES.map((p) => {
        const on = value.includes(p.key);
        const Icon = p.icon;
        return (
          <button
            key={p.key}
            type="button"
            aria-pressed={on}
            onClick={() => toggle(p.key)}
            className={cn(
              "flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-sm font-semibold outline-none",
              "transition-[background-color,color,box-shadow] duration-200 focus-visible:ring-4 focus-visible:ring-ring",
              on ? "bg-primary text-primary-foreground shadow-soft" : "bg-muted text-foreground hover:bg-muted/70",
            )}>
            <span
              className={cn(
                "grid size-8 shrink-0 place-items-center rounded-xl",
                on ? "bg-white/25" : "bg-white/70",
              )}>
              {on ? <CheckIcon className="size-4" /> : <Icon className="size-4" />}
            </span>
            <span className="min-w-0 flex-1 truncate">{p.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** "Pages" button on a storekeeper's row and page: change which pages they get. */
export function StorekeeperPagesAction({ userId, userName }: { userId: string; userName: string }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<StorekeeperPage[] | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    Users.get(userId)
      .then((u: { storekeeper_pages?: StorekeeperPage[] }) => setPicked(u?.storekeeper_pages ?? ALL_STOREKEEPER_PAGES))
      .catch((e) => {
        setPicked(ALL_STOREKEEPER_PAGES);
        toast.error(friendlyError(e));
      });
  }, [open, userId]);

  async function save() {
    if (!picked) return;
    if (picked.length === 0) return toast.error("Pick at least one page.");
    setSaving(true);
    try {
      await Users.setStorekeeperPages(userId, picked);
      toast.success("Pages saved");
      setOpen(false);
    } catch (e) {
      toast.error(friendlyError(e, "Couldn't save the pages. Please try again."));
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
          setOpen(true);
        }}>
        <ListIcon />
        Pages
      </Button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("Pages — {userName}", { userName })}</DialogTitle>
            <DialogDescription>Tap the pages this storekeeper gets. They see only these.</DialogDescription>
          </DialogHeader>
          {picked === null ? (
            <div className="flex items-center justify-center gap-2 py-10 text-muted-foreground">
              <Loader2Icon className="size-5 animate-spin" />
            </div>
          ) : (
            <StorekeeperPagePicker value={picked} onChange={setPicked} />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
              Cancel
            </Button>
            <Button onClick={save} disabled={saving || picked === null}>
              {saving ? <Loader2Icon className="animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
