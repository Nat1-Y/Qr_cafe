/* eslint-disable @typescript-eslint/no-explicit-any */
"use client";

import React, { useState } from "react";
import { Loader2, MapPin, MessageSquareTextIcon, Minus, Plus, SendIcon, Trash2Icon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

// Item notes combine free text with quick-select preset chips. Presets are
// stored as comma-separated parts inside the same note string, so a chip is
// "active" when its value is already one of those parts.
const splitNoteParts = (note: string | undefined): string[] =>
  String(note || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);

const noteHasPart = (note: string | undefined, part: string): boolean =>
  splitNoteParts(note).some((p) => p.toLowerCase() === part.toLowerCase());

const togglePart = (note: string | undefined, part: string): string => {
  const parts = splitNoteParts(note);
  const exists = parts.some((p) => p.toLowerCase() === part.toLowerCase());
  const next = exists ? parts.filter((p) => p.toLowerCase() !== part.toLowerCase()) : [...parts, part];
  return next.join(", ");
};

interface WaiterCartSidebarProps {
  orderItems: any[];
  /** "Table 4", "Takeaway", a delivery name, or null. */
  tableLabel: string | null;
  onOpenTablePicker: () => void;
  creatingOrder: boolean;
  onUpdateQuantity: (id: any, change: number) => void;
  onRemoveFromOrder: (id: any) => void;
  onUpdateItemNote?: (id: any, note: string) => void;
  onSubmitOrder: () => Promise<void>;
  calculateTotal: () => string;
  formatCurrency: (val: any) => string;
  /** The business needs a table and none is picked. */
  tableRequirementUnmet?: boolean;
  /** Adding to an order that already exists: the button says so. */
  isAddMode?: boolean;
  notes?: string;
  onNotesChange?: (value: string) => void;
  isMobile?: boolean;
}

const STEP =
  "flex size-11 items-center justify-center rounded-full text-foreground transition-colors outline-none select-none [touch-action:manipulation] hover:bg-card active:bg-highlight focus-visible:ring-4 focus-visible:ring-ring";

function OrderLine({
  item,
  formatCurrency,
  onUpdateQuantity,
  onRemoveFromOrder,
  onUpdateItemNote,
}: {
  item: any;
  formatCurrency: (val: any) => string;
  onUpdateQuantity: (id: any, change: number) => void;
  onRemoveFromOrder: (id: any) => void;
  onUpdateItemNote?: (id: any, note: string) => void;
}) {
  const [noteOpen, setNoteOpen] = useState(Boolean(item.note));
  const presets: string[] = Array.isArray(item.predefined_notes) ? item.predefined_notes : [];
  const id = item.menu_item_id;

  return (
    <li className="animate-rise py-3.5 motion-reduce:animate-none">
      <div className="flex items-start justify-between gap-3">
        <p className="min-w-0 pt-0.5 text-[15px] leading-snug font-medium text-foreground [overflow-wrap:anywhere]">
          {item.menu_item_name}
        </p>
        <span className="shrink-0 pt-0.5 text-[15px] font-semibold text-foreground">
          {formatCurrency(Number(item.price) * Number(item.quantity))}
        </span>
      </div>

      <div className="mt-2 flex items-center gap-2">
        <div className="inline-flex items-center rounded-full bg-muted/70 p-0.5">
          <button
            type="button"
            className={cn(STEP, item.quantity === 1 && "text-destructive")}
            onClick={() => (item.quantity <= 1 ? onRemoveFromOrder(id) : onUpdateQuantity(id, -1))}
            aria-label={item.quantity <= 1 ? `Remove ${item.menu_item_name}` : "One less"}>
            {item.quantity <= 1 ? <Trash2Icon className="size-[18px]" /> : <Minus className="size-[18px]" />}
          </button>
          <span className="w-8 text-center text-base font-semibold text-foreground">{item.quantity}</span>
          <button type="button" className={STEP} onClick={() => onUpdateQuantity(id, 1)} aria-label="One more">
            <Plus className="size-[18px]" />
          </button>
        </div>

        {onUpdateItemNote ? (
          <button
            type="button"
            onClick={() => setNoteOpen((v) => !v)}
            aria-expanded={noteOpen}
            aria-label="Note for the kitchen"
            className={cn(
              "ml-auto flex size-11 items-center justify-center rounded-full transition-colors",
              item.note ? "bg-highlight text-highlight-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}>
            <MessageSquareTextIcon className="size-5" />
          </button>
        ) : null}
      </div>

      {item.note && !noteOpen ? <p className="mt-1.5 text-meta text-muted-foreground">{item.note}</p> : null}

      {onUpdateItemNote && noteOpen ? (
        <div className="mt-2.5 animate-rise space-y-2 motion-reduce:animate-none">
          {presets.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {presets.map((preset) => {
                const active = noteHasPart(item.note, preset);
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onUpdateItemNote(id, togglePart(item.note, preset))}
                    className={cn(
                      "h-10 rounded-full px-4 text-sm transition-colors",
                      active ? "bg-primary text-primary-foreground" : "bg-muted/70 text-foreground hover:bg-highlight",
                    )}>
                    {preset}
                  </button>
                );
              })}
            </div>
          ) : null}
          <input
            type="text"
            value={item.note || ""}
            onChange={(e) => onUpdateItemNote(id, e.target.value)}
            maxLength={200}
            placeholder="Note, for example: no sugar"
            className="h-11 w-full rounded-full bg-muted/60 px-4 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-4 focus-visible:ring-ring"
          />
        </div>
      ) : null}
    </li>
  );
}

export const WaiterCartSidebar: React.FC<WaiterCartSidebarProps> = ({
  orderItems,
  tableLabel,
  onOpenTablePicker,
  creatingOrder,
  onUpdateQuantity,
  onRemoveFromOrder,
  onUpdateItemNote,
  onSubmitOrder,
  calculateTotal,
  formatCurrency,
  tableRequirementUnmet = false,
  isAddMode = false,
  notes = "",
  onNotesChange,
  isMobile = false,
}) => {
  const [orderNoteOpen, setOrderNoteOpen] = useState(Boolean(notes));
  const totalItems = orderItems.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col overflow-hidden",
        !isMobile && "rounded-[1.75rem] bg-card/90 shadow-soft",
      )}>
      {/* Where the order goes + how many */}
      <div className={cn("flex shrink-0 items-center justify-between gap-3 px-5 pt-5 pb-3", isMobile && "pr-14")}>
        {isAddMode ? (
          <p className="text-section text-foreground">Add to the order</p>
        ) : (
          <button
            type="button"
            onClick={onOpenTablePicker}
            className={cn(
              "inline-flex h-11 min-w-0 items-center gap-2 rounded-full px-4 text-base font-semibold transition-colors",
              tableLabel
                ? "bg-muted/70 text-foreground hover:bg-highlight"
                : "bg-highlight text-highlight-foreground hover:bg-primary hover:text-primary-foreground",
            )}>
            <MapPin className="size-5 shrink-0" />
            <span className="truncate">{tableLabel ?? "Pick a table"}</span>
          </button>
        )}
        {totalItems > 0 ? (
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
            {totalItems}
          </span>
        ) : null}
      </div>

      {/* Lines */}
      <div className="min-h-0 flex-1 overflow-y-auto px-5">
        {orderItems.length === 0 ? (
          <div className="flex h-full min-h-48 flex-col items-center justify-center gap-3 py-10 text-center">
            <span className="breath flex size-14 items-center justify-center rounded-full bg-highlight text-highlight-foreground">
              <Plus className="size-6" />
            </span>
            <p className="text-base text-muted-foreground">Tap + on the menu</p>
          </div>
        ) : (
          <ul className="divide-y divide-border/70">
            {orderItems.map((item) => (
              <OrderLine
                key={item.menu_item_id}
                item={item}
                formatCurrency={formatCurrency}
                onUpdateQuantity={onUpdateQuantity}
                onRemoveFromOrder={onRemoveFromOrder}
                onUpdateItemNote={onUpdateItemNote}
              />
            ))}
          </ul>
        )}
      </div>

      {/* Total + send */}
      {orderItems.length > 0 ? (
        <div className="shrink-0 space-y-3 px-5 pt-3 pb-5" style={isMobile ? { paddingBottom: "max(20px, env(safe-area-inset-bottom))" } : undefined}>
          {onNotesChange ? (
            orderNoteOpen ? (
              <textarea
                value={notes}
                onChange={(e) => onNotesChange(e.target.value)}
                rows={2}
                maxLength={300}
                autoFocus={!notes}
                placeholder="Note for the whole order"
                className="min-h-[64px] w-full resize-none rounded-2xl bg-muted/60 px-4 py-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-4 focus-visible:ring-ring"
              />
            ) : (
              <button
                type="button"
                onClick={() => setOrderNoteOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-full px-3 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
                <MessageSquareTextIcon className="size-4" />
                Note for the whole order
              </button>
            )
          ) : null}

          <div className="flex items-baseline justify-between px-1">
            <span className="text-base text-muted-foreground">Total</span>
            <span className="text-kpi text-foreground">{formatCurrency(calculateTotal())}</span>
          </div>

          {tableRequirementUnmet ? (
            <Button size="charge" className="w-full rounded-full" onClick={onOpenTablePicker}>
              <MapPin />
              Pick a table first
            </Button>
          ) : (
            <Button
              size="charge"
              disabled={creatingOrder}
              className="h-14 w-full rounded-full text-[17px] shadow-glow"
              onClick={onSubmitOrder}>
              {creatingOrder ? (
                <>
                  <Loader2 className="animate-spin" />
                  Sending…
                </>
              ) : (
                <>
                  <SendIcon />
                  {isAddMode ? "Add to order" : "Send"}
                </>
              )}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
};

export default WaiterCartSidebar;
