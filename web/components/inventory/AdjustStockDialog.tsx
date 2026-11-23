"use client";
import { MinusIcon, PackageIcon, PlusIcon, RefreshCwIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { StockItem } from "@/lib/inventory/stock";

export type AdjustState = {
  item: StockItem;
  mode: "set" | "delta";
  value: string;
  unit: "base" | "purchase";
};

const MODES = [
  { value: "set" as const, icon: RefreshCwIcon, title: "Set the exact amount", description: "Type how much you have now" },
  { value: "delta" as const, icon: PlusIcon, title: "Add or take away", description: "Add more, or take some away" },
];

/** "Change stock amount" for one item at one place. */
export function AdjustStockDialog({
  adjust,
  placeName,
  current,
  onChange,
  onClose,
  onSave,
}: {
  adjust: AdjustState | null;
  placeName: string | undefined;
  /** Amount at this place now, in small units. */
  current: number;
  onChange: (next: AdjustState) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const pieces = Math.max(1, Number(adjust?.item.pieces_per_unit || 1));
  const entered = Number(adjust?.value || 0) || 0;
  const base = adjust?.unit === "purchase" ? entered * pieces : entered;
  const baseUnit = adjust?.item.base_unit || "pieces";
  const purchaseUnit = adjust?.item.unit || "box";
  const patch = (p: Partial<AdjustState>) => adjust && onChange({ ...adjust, ...p });

  return (
    <Dialog open={adjust !== null} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Change stock amount</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="rounded-lg bg-muted/50 p-3 text-sm">
            <p>
              <span className="text-muted-foreground">Item:</span>{" "}
              <span className="font-semibold">{adjust?.item.name}</span>
            </p>
            <p className="mt-1 flex items-center gap-1.5">
              <PackageIcon className="size-4 text-muted-foreground" />
              <span className="text-muted-foreground">{placeName} —</span>{" "}
              <span className="font-semibold">
                {current} {baseUnit}
              </span>{" "}
              <span className="text-muted-foreground">in stock</span>
            </p>
          </div>

          <div className="space-y-2">
            <Label>What do you want to do?</Label>
            <div className="grid grid-cols-2 gap-3">
              {MODES.map((opt) => {
                const Icon = opt.icon;
                const active = adjust?.mode === opt.value;
                return (
                  <button
                    type="button"
                    key={opt.value}
                    onClick={() => patch({ mode: opt.value })}
                    className={`flex flex-col items-center gap-2 rounded-lg border-2 p-3 text-center transition-colors ${
                      active ? "border-primary bg-primary/10" : "border-muted bg-muted/30 hover:bg-muted/50"
                    }`}>
                    <Icon className="size-5" />
                    <div>
                      <div className="text-sm font-medium">{opt.title}</div>
                      <div className="text-xs text-muted-foreground">{opt.description}</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <Label>{adjust?.mode === "delta" ? "Amount to add or take away" : "New amount"}</Label>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                step="1"
                min={adjust?.mode === "delta" ? undefined : 0}
                value={adjust?.value ?? ""}
                placeholder={adjust?.mode === "delta" ? "e.g. 5 to add, -2 to take away" : ""}
                onChange={(e) => patch({ value: e.target.value })}
                autoFocus
              />
              <select
                value={adjust?.unit ?? "base"}
                onChange={(e) => patch({ unit: e.target.value as "base" | "purchase" })}
                className="h-10 rounded-field border border-input bg-card px-3.5 text-sm text-foreground outline-none focus-visible:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring disabled:opacity-50">
                <option value="base">{baseUnit}</option>
                <option value="purchase">{purchaseUnit}</option>
              </select>
            </div>

            {adjust?.mode === "delta" ? (
              <div className="flex gap-4 text-xs">
                <span className="flex items-center text-success">
                  <PlusIcon className="mr-1 size-3" />
                  a number adds
                </span>
                <span className="flex items-center text-destructive">
                  <MinusIcon className="mr-1 size-3" />
                  a minus (-) takes away
                </span>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                This replaces the current amount of {current} {baseUnit}.
              </p>
            )}

            {adjust?.unit === "purchase" && pieces > 1 && (
              <div className="rounded bg-muted/50 p-2 text-xs text-muted-foreground">
                We will save:{" "}
                <strong>
                  {base} {baseUnit}
                </strong>
                <br />
                (1 {purchaseUnit} = {pieces} {baseUnit})
              </div>
            )}

            {adjust?.mode === "delta" && base !== 0 && (
              <div className="rounded bg-muted/50 p-2 text-sm">
                New amount will be:{" "}
                <strong>
                  {current + base} {baseUnit}
                </strong>
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={onSave}>{adjust?.mode === "delta" ? "Save stock" : "Save amount"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
