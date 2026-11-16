/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import React from "react";
import { ShoppingBagIcon, TruckIcon } from "@/components/icons";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface TablePickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  allTables: any[];
  selectedTable: string;
  deliveryMethods: Array<{ id: string; display_name: string }>;
  selectedDeliveryMethodId: string;
  /** "takeaway", a table number, or "" plus a delivery id. */
  onPick: (pick: { table: string; deliveryId: string }) => void;
}

const TILE =
  "flex items-center justify-center rounded-2xl text-lg font-semibold transition-[background-color,transform] duration-100 outline-none select-none [touch-action:manipulation] active:scale-95 focus-visible:ring-4 focus-visible:ring-ring motion-reduce:active:scale-100";
const OFF = "bg-muted/70 text-foreground hover:bg-highlight";
const ON = "bg-primary text-primary-foreground shadow-glow";

/** Big number tiles: one tap picks the table and closes. */
export default function TablePickerDialog({
  open,
  onOpenChange,
  allTables,
  selectedTable,
  deliveryMethods,
  selectedDeliveryMethodId,
  onPick,
}: TablePickerDialogProps) {
  const pick = (table: string, deliveryId = "") => {
    onPick({ table, deliveryId });
    onOpenChange(false);
  };

  const takeawayOn = selectedTable === "takeaway" && !selectedDeliveryMethodId;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[88vh] w-[calc(100%-1.5rem)] max-w-lg flex-col gap-0 overflow-hidden p-0">
        <DialogTitle className="px-6 pt-6 pb-4 text-section">Pick a table</DialogTitle>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => pick("takeaway")}
              className={cn(TILE, "h-14 gap-2 px-5 text-base", takeawayOn ? ON : OFF)}>
              <ShoppingBagIcon className="size-5" />
              Takeaway
            </button>
            {deliveryMethods.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => pick("", m.id)}
                className={cn(TILE, "h-14 gap-2 px-5 text-base", selectedDeliveryMethodId === m.id ? ON : OFF)}>
                <TruckIcon className="size-5" />
                {m.display_name}
              </button>
            ))}
          </div>

          {allTables?.length > 0 ? (
            <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-5">
              {allTables.map((t) => {
                const value = String(t.number);
                const on = selectedTable === value && !selectedDeliveryMethodId;
                return (
                  <button key={value} type="button" onClick={() => pick(value)} className={cn(TILE, "aspect-square", on ? ON : OFF)}>
                    {value}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
