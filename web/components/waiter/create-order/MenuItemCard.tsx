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
  // Inventory-derived stock hint for this item, or undefined when the owner
  // toggle is off / the item has no recipe. Items stay orderable regardless.
  availability?: { status: "out" | "low" | "in_stock"; makeable: number };
}

/**
 * Touch-first menu tile: name, price and a round "+". One tap anywhere adds
 * one. When the item is in the order, the "+" turns blue and shows how many.
 */
const MenuItemCard: React.FC<MenuItemCardProps> = ({ item, quantity = 0, onAddToCart, availability }) => {
  const isOut = availability?.status === "out";
  const isLow = availability?.status === "low";
  const picked = quantity > 0;

  return (
    <button
      type="button"
      onClick={() => onAddToCart(item)}
      aria-label={`Add ${item.name}${picked ? `, ${quantity} in the order` : ""}`}
      className={cn(
        "group relative flex min-h-[112px] flex-col justify-between gap-3 rounded-[1.5rem] p-4 text-left shadow-soft transition-[background-color,transform] duration-150 outline-none select-none [touch-action:manipulation] active:scale-[0.97] focus-visible:ring-4 focus-visible:ring-ring motion-reduce:active:scale-100",
        picked ? "bg-highlight/60" : "bg-card/90 hover:bg-card",
      )}>
      <span
        className={cn(
          "line-clamp-2 pr-1 text-[15px] leading-snug font-medium [overflow-wrap:anywhere]",
          isOut ? "text-muted-foreground" : "text-foreground",
        )}>
        {item.name}
      </span>

      <span className="flex items-end justify-between gap-2">
        <span className="min-w-0">
          <span className="block text-[15px] font-semibold text-primary">{formatETB(item.price)}</span>
          {/* A hint only: out-of-stock items stay orderable. */}
          {isOut ? (
            <span className="mt-0.5 block text-meta font-medium text-destructive">Out of stock</span>
          ) : isLow ? (
            <span className="mt-0.5 block text-meta font-medium text-warning">{availability!.makeable} left</span>
          ) : null}
        </span>

        {picked ? (
          <span
            key={quantity}
            aria-hidden
            className="flex size-11 shrink-0 animate-pop items-center justify-center rounded-full bg-primary text-base font-semibold text-primary-foreground shadow-glow motion-reduce:animate-none">
            {quantity}
          </span>
        ) : (
          <span
            aria-hidden
            className="flex size-11 shrink-0 items-center justify-center rounded-full bg-highlight text-highlight-foreground transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
            <PlusIcon className="size-5" />
          </span>
        )}
      </span>
    </button>
  );
};

export default MenuItemCard;
