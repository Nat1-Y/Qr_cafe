import { t } from "@/lib/i18n";
/* eslint-disable @typescript-eslint/no-explicit-any */
import React from "react";
import { PlusIcon } from "@/components/icons";

import { formatETB } from "@/lib/format";
import { cn } from "@/lib/utils";
import { departmentTile } from "@/lib/ordering/department-colors";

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
  /** Owner turned menu colours off: a plain white tile with dark text. */
  plain?: boolean;
}

/** The plain tile: white, no colour, the same size and taps as the bold one. */
const PlainMenuItemCard: React.FC<Omit<MenuItemCardProps, "color" | "plain">> = ({
  item,
  quantity = 0,
  onAddToCart,
  availability,
}) => {
  const isOut = availability?.status === "out";
  const isLow = availability?.status === "low";
  const picked = quantity > 0;

  return (
    <button
      type="button"
      onClick={() => onAddToCart(item)}
      aria-label={`Add ${item.name}${picked ? `, ${quantity} in the order` : ""}`}
      className={cn(
        "group relative flex min-h-[124px] flex-col justify-between gap-3 rounded-[1.5rem] p-4 text-left text-foreground shadow-soft transition-[background-color,box-shadow,transform] duration-200 outline-none select-none [touch-action:manipulation] hover:-translate-y-0.5 active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100",
        picked ? "bg-highlight" : "bg-card",
        isOut && "opacity-60",
      )}>
      <span className="text-base leading-snug font-semibold break-words">{item.name}</span>

      <span className="flex items-end justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-[17px] font-bold tracking-tight text-primary">{formatETB(item.price)}</span>
          {isOut ? (
            <span className="mt-1 inline-block rounded-full bg-destructive-soft px-2 py-0.5 text-meta font-bold text-destructive">
              Out of stock
            </span>
          ) : isLow ? (
            <span className="mt-1 inline-block rounded-full bg-highlight px-2 py-0.5 text-meta font-bold text-warning">{t("{makeable} left", { makeable: availability!.makeable })}</span>
          ) : null}
        </span>

        {picked ? (
          <span
            key={quantity}
            aria-hidden
            className="flex size-11 shrink-0 animate-pop items-center justify-center rounded-full bg-primary text-lg font-extrabold text-primary-foreground motion-reduce:animate-none">
            {quantity}
          </span>
        ) : (
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-highlight text-highlight-foreground transition-transform duration-200 group-hover:scale-110 motion-reduce:group-hover:scale-100">
            <PlusIcon className="size-5" />
          </span>
        )}
      </span>
    </button>
  );
};

/**
 * Touch-first menu tile, bold like the department chips: solid department
 * colour with white text. The full item name always shows (no cut-off). One
 * tap anywhere adds one. When the item is in the order the tile turns a
 * deeper shade with a white ring inside and the "+" shows how many.
 */
const MenuItemCard: React.FC<MenuItemCardProps> = ({ item, quantity = 0, onAddToCart, color, availability, plain }) => {
  if (plain) {
    return <PlainMenuItemCard item={item} quantity={quantity} onAddToCart={onAddToCart} availability={availability} />;
  }
  const isOut = availability?.status === "out";
  const isLow = availability?.status === "low";
  const picked = quantity > 0;
  const c = color || "var(--primary)";

  const style = departmentTile(c, picked) as React.CSSProperties;

  return (
    <button
      type="button"
      onClick={() => onAddToCart(item)}
      aria-label={`Add ${item.name}${picked ? `, ${quantity} in the order` : ""}`}
      style={style}
      className={cn(
        "group relative isolate flex min-h-[124px] flex-col justify-between gap-3 overflow-hidden rounded-[1.5rem] p-4 text-left text-white transition-[box-shadow,transform,filter] duration-200 outline-none select-none [touch-action:manipulation] hover:-translate-y-0.5 hover:brightness-105 active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-ring motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100",
        isOut && "saturate-[0.3]",
      )}>
      {/* A soft light in the top corner, for a little shine. */}
      <span
        aria-hidden
        className="pointer-events-none absolute -top-12 -right-12 -z-10 size-32 rounded-full bg-white/20 blur-2xl"
      />

      {/* The whole name, on as many lines as it needs. */}
      <span className="text-base leading-snug font-bold break-words [text-shadow:0_1px_2px_rgb(0_0_0/18%)]">
        {item.name}
      </span>

      <span className="flex items-end justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-[17px] font-extrabold tracking-tight [text-shadow:0_1px_2px_rgb(0_0_0/18%)]">
            {formatETB(item.price)}
          </span>
          {/* A hint only: out-of-stock items stay orderable. */}
          {isOut ? (
            <span className="mt-1 inline-block rounded-full bg-white px-2 py-0.5 text-meta font-bold text-destructive">
              Out of stock
            </span>
          ) : isLow ? (
            <span className="mt-1 inline-block rounded-full bg-white px-2 py-0.5 text-meta font-bold text-warning">{t("{makeable} left", { makeable: availability!.makeable })}</span>
          ) : null}
        </span>

        {picked ? (
          <span
            key={quantity}
            aria-hidden
            className="flex size-11 shrink-0 animate-pop items-center justify-center rounded-full bg-white text-lg font-extrabold shadow-md motion-reduce:animate-none"
            style={{ color: "color-mix(in oklab, var(--c) 85%, black)" }}>
            {quantity}
          </span>
        ) : (
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-white/95 shadow-md transition-transform duration-200 group-hover:scale-110 motion-reduce:group-hover:scale-100"
            style={{ color: "var(--c)" }}>
            <PlusIcon className="size-5" />
          </span>
        )}
      </span>
    </button>
  );
};

export default MenuItemCard;
