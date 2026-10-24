"use client";

import { memo } from "react";
import { FlameIcon, PlusIcon, StarIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatETB } from "@/lib/format";
import { useI18n } from "@/lib/customer/i18n";
import { dishIcon, dishTint } from "@/lib/customer/menu-look";
import type { MenuItem } from "@/lib/customer/types";
import { ItemImage, QuantityControl } from "./bits";

/**
 * One dish or drink as a picture tile, two to a row, so about four fit on a
 * phone screen: photo, name, price and an "Add" button. Once added, the tile
 * shows how many are in the order and turns the button into − n +. Tapping
 * the photo or name opens the details (description, "Anything special?").
 */
export const MenuItemCard = memo(function MenuItemCard({
  item,
  drink,
  groupName,
  canOrder,
  showPrice,
  inOrder,
  priority = false,
  onOpen,
  onAdd,
  onLess,
}: {
  item: MenuItem;
  drink: boolean;
  /** The menu section it's in, to pick a fitting picture when there's no photo. */
  groupName: string;
  canOrder: boolean;
  showPrice: boolean;
  /** How many of this item are in the guest's order. */
  inOrder: number;
  /** Load the photo straight away (the first tiles on screen). */
  priority?: boolean;
  onOpen: (item: MenuItem) => void;
  onAdd: (item: MenuItem) => void;
  onLess: (item: MenuItem) => void;
}) {
  const { t } = useI18n();
  const out = item.availability === "out";
  const low = item.availability === "low";
  const chosen = inOrder > 0;

  return (
    <li
      className={cn(
        "flex flex-col rounded-2xl border bg-card p-1.5 shadow-sm transition-[border-color,box-shadow] duration-200 motion-reduce:transition-none",
        chosen ? "border-primary ring-1 ring-primary" : "border-border",
      )}>
      <button
        type="button"
        onClick={() => onOpen(item)}
        aria-label={t("moreAbout", { name: item.name })}
        className="block w-full rounded-xl text-left outline-none focus-visible:ring-4 focus-visible:ring-ring">
        <span className="relative block">
          <ItemImage
            src={item.image_url}
            name={item.name}
            drink={drink}
            icon={dishIcon(item, groupName, drink)}
            tint={dishTint(item.id)}
            sizes="(max-width: 512px) 50vw, 256px"
            priority={priority}
            className={cn("aspect-[4/3] w-full rounded-xl", out && "grayscale")}
          />
          {/* Once chosen, the count badge takes that corner's attention instead. */}
          {!out && (item.recommended || item.popular) && !chosen ? (
            <span className="absolute top-1.5 left-1.5 inline-flex h-6 items-center gap-1 rounded-full bg-card/90 pr-2 pl-1.5 text-xs font-medium text-primary shadow-sm backdrop-blur">
              {item.recommended ? <StarIcon className="size-3.5 fill-current" aria-hidden /> : <FlameIcon className="size-3.5" aria-hidden />}
              {item.recommended ? t("recommended") : t("popular")}
            </span>
          ) : null}
          {chosen ? (
            <span
              key={inOrder}
              aria-hidden
              className="absolute top-1.5 right-1.5 flex h-7 min-w-7 items-center justify-center rounded-full bg-primary px-1.5 text-sm font-semibold text-primary-foreground shadow-sm ring-2 ring-card tabular-nums motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:duration-200">
              {inOrder}
            </span>
          ) : null}
          {out ? (
            <span className="absolute inset-x-0 bottom-0 rounded-b-xl bg-foreground/75 py-1 text-center text-xs font-medium tracking-wide text-background uppercase">
              {t("soldOut")}
            </span>
          ) : null}
        </span>
        <span className="mt-2 line-clamp-2 px-1 text-[0.9375rem] leading-snug font-medium text-foreground [overflow-wrap:anywhere]">
          {item.name}
        </span>
        <span className="mt-0.5 flex items-center gap-2 px-1 text-sm">
          {showPrice && item.price != null ? <span className="font-semibold text-foreground tabular-nums">{formatETB(item.price)}</span> : null}
          {!out && low ? <span className="text-xs font-medium text-warning">{t("fewLeft")}</span> : null}
        </span>
      </button>

      {canOrder && !out ? (
        <div className="mt-auto px-0.5 pt-2.5 pb-0.5">
          {chosen ? (
            <QuantityControl
              size="md"
              value={inOrder}
              name={item.name}
              removable
              onChange={(n) => (n > inOrder ? onAdd(item) : onLess(item))}
            />
          ) : (
            <button
              type="button"
              onClick={() => onAdd(item)}
              aria-label={t("addItem", { name: item.name })}
              className="flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-highlight/70 text-[0.9375rem] font-semibold text-highlight-foreground transition-[background-color,color,transform] outline-none hover:bg-primary hover:text-primary-foreground focus-visible:ring-4 focus-visible:ring-ring active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100">
              <PlusIcon className="size-4" strokeWidth={2.5} aria-hidden />
              {t("add")}
            </button>
          )}
        </div>
      ) : null}
    </li>
  );
});
