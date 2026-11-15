"use client";

import { memo } from "react";
import { FlameIcon, MinusIcon, PlusIcon, StarIcon, Trash2Icon } from "@/components/icons";
import { cn } from "@/lib/utils";
import { formatETB } from "@/lib/format";
import { useI18n } from "@/lib/customer/i18n";
import { dishIcon, dishTint } from "@/lib/customer/menu-look";
import type { MenuItem } from "@/lib/customer/types";
import { ItemImage } from "./bits";

/**
 * One dish or drink as a light picture tile, two to a row: the photo on its
 * own (no box around it), then name and price. A small round "+" sits on the
 * photo's corner; once added it becomes a "− n +" pill. Tapping the photo or
 * name opens the details (description, "Anything special?").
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
    <li className="relative flex flex-col">
      <button
        type="button"
        onClick={() => onOpen(item)}
        aria-label={t("moreAbout", { name: item.name })}
        className="group block w-full rounded-3xl text-left outline-none focus-visible:ring-4 focus-visible:ring-ring">
        <span className="relative block">
          <ItemImage
            src={item.image_url}
            name={item.name}
            drink={drink}
            icon={dishIcon(item, groupName, drink)}
            tint={dishTint(item.id)}
            sizes="(max-width: 512px) 50vw, 256px"
            priority={priority}
            className={cn(
              "aspect-[4/3] w-full rounded-3xl shadow-soft transition-[box-shadow] duration-200 motion-reduce:transition-none",
              chosen && "ring-2 ring-primary/55 ring-offset-[3px] ring-offset-white",
              out && "opacity-60 grayscale",
            )}
          />
          {!out && (item.recommended || item.popular) ? (
            <span className="absolute top-2 left-2 inline-flex h-6 items-center gap-1 rounded-full bg-card/90 pr-2 pl-1.5 text-xs font-medium text-primary shadow-sm backdrop-blur">
              {item.recommended ? <StarIcon className="size-3.5 fill-current" aria-hidden /> : <FlameIcon className="size-3.5" aria-hidden />}
              {item.recommended ? t("recommended") : t("popular")}
            </span>
          ) : null}
          {out ? (
            <span className="absolute top-2 left-2 rounded-full bg-card/90 px-2.5 py-0.5 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur">
              {t("soldOut")}
            </span>
          ) : null}
        </span>
        <span className="mt-3 line-clamp-2 px-1 text-[0.9375rem] leading-snug font-medium text-foreground [overflow-wrap:anywhere]">
          {item.name}
        </span>
        <span className="mt-1 flex items-center gap-2 px-1 text-sm">
          {showPrice && item.price != null ? <span className="font-semibold text-primary tabular-nums">{formatETB(item.price)}</span> : null}
          {!out && low ? <span className="text-xs font-medium text-warning">{t("fewLeft")}</span> : null}
        </span>
      </button>

      {/* The add control floats on the photo's corner, over a box the photo's size. */}
      {canOrder && !out ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 aspect-[4/3]">
          <div className="pointer-events-auto absolute right-2 bottom-2">
            {chosen ? (
              <div
                role="group"
                aria-label={`${t("quantity")} ${item.name}`}
                className="flex items-center rounded-full bg-card/95 p-0.5 shadow-soft backdrop-blur motion-safe:animate-in motion-safe:zoom-in-90 motion-safe:duration-200">
                <button
                  type="button"
                  onClick={() => onLess(item)}
                  aria-label={inOrder <= 1 ? t("removeItem", { name: item.name }) : t("decrease")}
                  className={cn(
                    "flex size-11 items-center justify-center rounded-full transition-colors outline-none focus-visible:ring-4 focus-visible:ring-ring",
                    inOrder <= 1 ? "text-destructive hover:bg-destructive-soft" : "text-foreground hover:bg-secondary",
                  )}>
                  {inOrder <= 1 ? <Trash2Icon className="size-4" aria-hidden /> : <MinusIcon className="size-4" strokeWidth={2.5} aria-hidden />}
                </button>
                <output aria-live="polite" className="min-w-6 text-center text-[0.9375rem] font-semibold text-foreground tabular-nums">
                  {inOrder}
                </output>
                <button
                  type="button"
                  onClick={() => onAdd(item)}
                  disabled={inOrder >= 50}
                  aria-label={t("increase")}
                  className="flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors outline-none hover:bg-primary-hover focus-visible:ring-4 focus-visible:ring-ring disabled:opacity-40">
                  <PlusIcon className="size-4" strokeWidth={2.5} aria-hidden />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onAdd(item)}
                aria-label={t("addItem", { name: item.name })}
                className="flex size-11 items-center justify-center rounded-full bg-card/95 text-primary shadow-soft backdrop-blur transition-[background-color,color,transform] outline-none hover:bg-primary hover:text-primary-foreground focus-visible:ring-4 focus-visible:ring-ring active:scale-90 motion-reduce:transition-none motion-reduce:active:scale-100">
                <PlusIcon className="size-5" strokeWidth={2.5} aria-hidden />
              </button>
            )}
          </div>
        </div>
      ) : null}
    </li>
  );
});
