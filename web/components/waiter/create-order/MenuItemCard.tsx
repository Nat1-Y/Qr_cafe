/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { PlusIcon } from "@/components/icons";

import { formatETB } from "@/lib/format";
import { cn } from "@/lib/utils";

interface MenuItemCardProps {
  item: any;
  /** How many of this item are already in the order (0 = none). */
  quantity?: number;
  onAddToCart: (item: any) => void;
  /** The item's department colour. Falls back to the screen's main colour. */
  color?: string;
  // Inventory-derived stock hint for this item, or undefined when the owner
  // toggle is off / the item has no recipe. Items stay orderable regardless.
  availability?: { status: "out" | "low" | "in_stock"; makeable: number };
}

/**
 * Touch-first menu tile in its department's colour: a soft wash of the
 * colour, the price in a deeper shade and a solid round "+". One tap
 * anywhere adds one. When the item is in the order the wash gets stronger,
 * a ring of the colour goes round it and the "+" shows how many.
 */
const MenuItemCard: React.FC<MenuItemCardProps> = ({ item, quantity = 0, onAddToCart, color, availability }) => {
  const isOut = availability?.status === "out";
  const isLow = availability?.status === "low";
  const picked = quantity > 0;
  const c = color || "var(--primary)";

  const style = {
    "--c": c,
    // Pale at the bottom, a little stronger at the top; stronger still once picked.
    backgroundImage: picked
      ? "linear-gradient(160deg, color-mix(in oklab, var(--c) 26%, white) 0%, color-mix(in oklab, var(--c) 12%, white) 100%)"
      : "linear-gradient(160deg, color-mix(in oklab, var(--c) 18%, white) 0%, color-mix(in oklab, var(--c) 6%, white) 100%)",
    boxShadow: picked
      ? "0 0 0 2.5px var(--c), 0 14px 30px -16px color-mix(in srgb, var(--c) 60%, transparent)"
      : "0 1px 2px color-mix(in srgb, var(--c) 8%, transparent), 0 12px 28px -18px color-mix(in srgb, var(--c) 45%, transparent)",
  } as React.CSSProperties;

  return (
    <button
      type="button"
      onClick={() => onAddToCart(item)}
      aria-label={`Add ${item.name}${picked ? `, ${quantity} in the order` : ""}`}
      style={style}
      className={cn(
        "group relative isolate flex min-h-[118px] flex-col justify-between gap-3 overflow-hidden rounded-[1.5rem] p-4 text-left transition-[box-shadow,transform,filter] duration-200 outline-none select-none [touch-action:manipulation] hover:-translate-y-0.5 active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100",
        isOut && "saturate-[0.35]",
      )}>
      {/* A soft glow of the colour in the top corner. */}
      <span
        aria-hidden
        className="pointer-events-none absolute -top-10 -right-10 -z-10 size-28 rounded-full opacity-70 blur-xl transition-opacity duration-200 group-hover:opacity-100"
        style={{ background: "color-mix(in oklab, var(--c) 30%, white)" }}
      />

      <span
        className="line-clamp-2 pr-1 text-[15px] leading-snug font-semibold [overflow-wrap:anywhere]"
        style={{ color: isOut ? "var(--muted-foreground)" : "color-mix(in oklab, var(--c) 35%, #10233a)" }}>
        {item.name}
      </span>

      <span className="flex items-end justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-base font-bold" style={{ color: "color-mix(in oklab, var(--c) 82%, black)" }}>
            {formatETB(item.price)}
          </span>
          {/* A hint only: out-of-stock items stay orderable. */}
          {isOut ? (
            <span className="mt-1 inline-block rounded-full bg-destructive-soft px-2 py-0.5 text-meta font-semibold text-destructive">
              Out of stock
            </span>
          ) : isLow ? (
            <span className="mt-1 inline-block rounded-full bg-warning-soft px-2 py-0.5 text-meta font-semibold text-warning">
              {availability!.makeable} left
            </span>
          ) : null}
        </span>

        {picked ? (
          <span
            key={quantity}
            aria-hidden
            className="flex size-11 shrink-0 animate-pop items-center justify-center rounded-full text-base font-bold text-white ring-4 ring-white/70 motion-reduce:animate-none"
            style={{
              background: "var(--c)",
              boxShadow: "0 10px 22px -10px color-mix(in srgb, var(--c) 75%, transparent)",
            }}>
            {quantity}
          </span>
        ) : (
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-full text-white transition-transform duration-200 group-hover:scale-110 motion-reduce:group-hover:scale-100"
            style={{
              background: "var(--c)",
              boxShadow: "0 8px 18px -10px color-mix(in srgb, var(--c) 70%, transparent)",
            }}>
            <PlusIcon className="size-5" />
          </span>
        )}
      </span>
    </button>
  );
};

export default MenuItemCard;
